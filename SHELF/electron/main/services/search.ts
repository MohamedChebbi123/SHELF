// Local full-text search over SQLite FTS5, combined with filename matching.
import { getDb } from '../db/database'
import { getDocuments, likeEscape } from './documents'
import type { DocumentRecord, SearchHit, SearchQuery, SearchResponse } from '../../../shared/types'
import type Database from 'better-sqlite3'
import { allowedTypos, editDistance, normalizeWord, sameWordForm, stemPrefix, stripElision } from './wordForms'

interface Term {
  text: string
  phrase: boolean
}

export function parseTerms(q: string): Term[] {
  const terms: Term[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(q)) && terms.length < 12) {
    const raw = (m[1] ?? m[2]).trim()
    // Keep letters, digits and inner punctuation useful for code-ish terms; drop FTS syntax characters.
    const cleaned = raw.replace(/["*^():{}[\]]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!cleaned) continue
    if (!m[1] && /^(AND|OR|NOT|NEAR)$/i.test(cleaned)) continue
    // "l'école" searches for "école": the article is not part of the word (the index splits at the apostrophe).
    terms.push({ text: m[1] ? cleaned : stripElision(cleaned), phrase: Boolean(m[1]) })
  }
  return terms
}

const ARABIC_WORD = /^[ء-ي٠-٩ٱ-ۓ]+$/
/** Clitics Arabic writes attached to the word: the article and common prepositions/conjunctions. */
const ARABIC_PREFIXES = ['ال', 'وال', 'بال', 'لل', 'فال', 'كال', 'و', 'ب', 'ل', 'ف', 'ك']

/**
 * Arabic attaches the article and short prepositions to words ("مكتبة" → "المكتبة", "بالمكتبة"), and the
 * unicode61 tokenizer keeps them in one token. A single Arabic word therefore also matches its attached forms
 * (and suffixed forms, through prefix matching).
 */
export function arabicVariants(word: string): string[] {
  if (!ARABIC_WORD.test(word) || word.length < 2) return []
  const stem = word.startsWith('ال') && word.length > 3 ? word.slice(2) : word
  return [...new Set([stem, ...ARABIC_PREFIXES.map((p) => p + stem)])]
}

/**
 * The FTS expression for one term. `forms` are other forms of the word found in the index (plural, feminine…,
 * see wordVariants); they are matched exactly, next to the word itself.
 */
export function ftsTerm(t: Term, prefix: boolean, forms: string[] = []): string {
  const q = (s: string): string => `"${s.replace(/"/g, '""')}"`
  const variants = t.phrase ? [] : arabicVariants(t.text)
  if (variants.length) return `(${variants.map((v) => `${q(v)}*`).join(' OR ')})`
  const quoted = q(t.text)
  const self = prefix && !t.phrase && t.text.length >= 2 ? `${quoted}*` : quoted
  return forms.length ? `(${[self, ...forms.map(q)].join(' OR ')})` : self
}

/* ---------- Word forms and spelling suggestions, from the words the index contains ---------- */

const vocabReady = new WeakSet<Database.Database>()

/** The index's own word list (fts5vocab), created per connection in the temp schema: nothing is stored. */
function vocab(db: Database.Database): Database.Database {
  if (!vocabReady.has(db)) {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.fts_vocab USING fts5vocab(main, 'fts_pages', 'row')")
    vocabReady.add(db)
  }
  return db
}

/** A plain single word the index stores as one token (letters and digits only, any script). */
const singleWord = (t: Term): string | null => {
  if (t.phrase) return null
  const w = normalizeWord(t.text)
  return /^[\p{L}\p{N}]+$/u.test(w) ? w : null
}

/** Words starting with `prefix`, most frequent first (bounded). */
function wordsStartingWith(db: Database.Database, prefix: string, max: number): { term: string; doc: number }[] {
  // Every word starting with "abc" sorts between "abc" and the prefix with its last character incremented.
  const end = prefix.slice(0, -1) + String.fromCodePoint(prefix.codePointAt(prefix.length - 1)! + 1)
  return vocab(db)
    .prepare('SELECT term, doc FROM temp.fts_vocab WHERE term >= ? AND term < ? LIMIT ?')
    .all(prefix, end, max) as { term: string; doc: number }[]
}

/**
 * Other forms of a query word that occur in the library: plurals and feminine forms in English and French
 * ("cheval" → "chevaux", "city" → "cities", "grand" → "grandes"). Empty for phrases and words without forms.
 */
export function wordVariants(db: Database.Database, t: Term): string[] {
  const w = singleWord(t)
  if (!w || w.length < 4 || !/^[a-z]+$/.test(w)) return []
  const prefix = stemPrefix(w)
  if (prefix.length < 3) return []
  return wordsStartingWith(db, prefix, 5000)
    .filter((r) => r.term !== w && sameWordForm(w, r.term))
    .sort((a, b) => b.doc - a.doc)
    .slice(0, 24)
    .map((r) => r.term)
}

/**
 * A word from the library close in spelling to `t` ("chevak" → "cheval"), for terms the index does not contain.
 * Only words with the same first letter are considered. Null when the word exists or nothing is close enough.
 */
export function spellingSuggestion(db: Database.Database, t: Term, prefix: boolean): string | null {
  const w = singleWord(t)
  const max = w ? allowedTypos(w) : 0
  if (!w || !max) return null
  const near = wordsStartingWith(db, w, 1)
  if (near.length && (prefix || near[0].term === w)) return null // the word (or, typed so far, a longer one) exists
  let best: { term: string; dist: number; doc: number } | null = null
  for (const r of wordsStartingWith(db, String.fromCodePoint(w.codePointAt(0)!), 200_000)) {
    const dist = editDistance(w, r.term, max)
    if (dist > max) continue
    if (!best || dist < best.dist || (dist === best.dist && r.doc > best.doc)) best = { term: r.term, dist, doc: r.doc }
  }
  return best?.term ?? null
}

interface PageHit {
  doc_id: number
  page: number
  snip: string
  score: number
  source: string
}

export function search(query: SearchQuery): SearchResponse {
  const t0 = performance.now()
  const terms = parseTerms(query.q)
  if (!terms.length) return { hits: [], tookMs: 0 }
  const limit = Math.min(query.limit ?? 80, 300)
  const db = getDb()

  // 1. Filename / title matches (every word must appear).
  // Titles and authors include the user's own edits (user_* columns), which take precedence over the file's values.
  const nameWhere = terms
    .map(
      () =>
        "(d.name LIKE ? ESCAPE '\\' OR COALESCE(d.user_title, d.title) LIKE ? ESCAPE '\\' OR COALESCE(d.user_author, d.author) LIKE ? ESCAPE '\\')"
    )
    .join(' AND ')
  const nameParams = terms.flatMap((t) => Array(3).fill(`%${likeEscape(t.text)}%`) as string[])
  const nameIds = (
    db.prepare(`SELECT d.id FROM documents d WHERE ${nameWhere} ORDER BY length(d.name) LIMIT 300`).all(...nameParams) as {
      id: number
    }[]
  ).map((r) => r.id)

  // 2. Content matches — all terms on the same page, best page per document.
  const byDoc = new Map<number, { page: number; snip: string; score: number; count: number; ocr: boolean }>()
  const collect = (rows: PageHit[]): void => {
    for (const r of rows) {
      const cur = byDoc.get(r.doc_id)
      if (!cur) byDoc.set(r.doc_id, { page: r.page, snip: r.snip, score: r.score, count: 1, ocr: r.source === 'ocr' })
      else cur.count++
    }
  }
  const pageQuery = db.prepare(
    `SELECT p.doc_id, p.page, snippet(fts_pages, 0, char(2), char(3), '…', 14) AS snip, bm25(fts_pages) AS score, p.source
     FROM fts_pages JOIN doc_pages p ON p.id = fts_pages.rowid
     WHERE fts_pages MATCH ? ORDER BY score LIMIT 3000`
  )
  let error: string | undefined
  let exprs: string[] = []
  try {
    exprs = terms.map((t, i) => ftsTerm(t, i === terms.length - 1, wordVariants(db, t)))
    collect(pageQuery.all(exprs.join(' AND ')) as PageHit[]) // explicit AND: FTS5 refuses "(a OR b) c"

    // 3. Terms spread across different pages of the same document.
    if (terms.length > 1 && byDoc.size < limit) {
      const termDocs = db.prepare(
        `SELECT DISTINCT p.doc_id FROM fts_pages JOIN doc_pages p ON p.id = fts_pages.rowid WHERE fts_pages MATCH ? LIMIT 20000`
      )
      let docSet: number[] = []
      for (const i of terms.keys()) {
        const found = (termDocs.all(exprs[i]) as { doc_id: number }[]).map((r) => r.doc_id)
        if (i === 0) docSet = found
        else {
          const lookup = new Set<number>(found)
          docSet = docSet.filter((x) => lookup.has(x))
        }
        if (!docSet.length) break
      }
      const firstTerm = db.prepare(
        `SELECT p.doc_id, p.page, snippet(fts_pages, 0, char(2), char(3), '…', 14) AS snip, bm25(fts_pages) + 5 AS score, p.source
         FROM fts_pages JOIN doc_pages p ON p.id = fts_pages.rowid
         WHERE fts_pages MATCH ? AND p.doc_id = ? ORDER BY score LIMIT 1`
      )
      for (const id of docSet) {
        if (byDoc.has(id)) continue
        const row = firstTerm.get(exprs[0], id) as PageHit | undefined
        if (row) byDoc.set(id, { page: row.page, snip: row.snip, score: row.score, count: 1, ocr: row.source === 'ocr' })
        if (byDoc.size > limit * 3) break
      }
    }
  } catch (e) {
    error = 'Search expression could not be processed.'
    console.warn('[shelf] fts error', e)
  }

  // 4. Merge, hydrate and filter.
  const ids = [...new Set([...nameIds, ...byDoc.keys()])]
  const docs = new Map(getDocuments(ids).map((d) => [d.id, d]))
  const pass = (d: DocumentRecord): boolean => {
    if (query.types?.length && !query.types.includes(d.type)) return false
    if (query.folderId === 0 && d.folderId !== null) return false
    if (query.folderId && d.folderId !== query.folderId) return false
    if (query.tagIds?.length && !query.tagIds.every((t) => d.tagIds.includes(t))) return false
    return true
  }
  const nameSet = new Set(nameIds)
  const hits: SearchHit[] = []
  for (const id of ids) {
    const d = docs.get(id)
    if (!d || !pass(d)) continue
    const c = byDoc.get(id)
    hits.push({
      document: d,
      nameMatch: nameSet.has(id),
      snippet: c?.snip ?? null,
      page: c && (d.type === 'pdf' || d.type === 'epub') ? c.page : null,
      matchCount: c?.count ?? 0,
      ocr: c?.ocr ?? false
    })
  }
  hits.sort((a, b) => {
    if (a.nameMatch !== b.nameMatch) return a.nameMatch ? -1 : 1
    const sa = byDoc.get(a.document.id)?.score ?? 0
    const sb = byDoc.get(b.document.id)?.score ?? 0
    if (sa !== sb) return sa - sb // bm25: lower is better
    return a.document.name.localeCompare(b.document.name)
  })
  // 5. Nothing found: suggest the query with misspelled words replaced by close words from the library.
  let suggestion: string | undefined
  if (!hits.length && !error) {
    let changed = false
    const words = terms.map((t, i) => {
      const s = spellingSuggestion(db, t, i === terms.length - 1)
      if (s) changed = true
      return s ?? (t.phrase ? `"${t.text}"` : t.text)
    })
    if (changed) suggestion = words.join(' ')
  }
  return { hits: hits.slice(0, limit), tookMs: Math.round(performance.now() - t0), error, suggestion }
}
