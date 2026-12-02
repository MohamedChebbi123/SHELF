// Local full-text search over SQLite FTS5, combined with filename matching.
import { getDb } from '../db/database'
import { getDocuments, likeEscape } from './documents'
import type { DocumentRecord, SearchHit, SearchQuery, SearchResponse } from '../../../shared/types'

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
    terms.push({ text: cleaned, phrase: Boolean(m[1]) })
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

export function ftsTerm(t: Term, prefix: boolean): string {
  const q = (s: string): string => `"${s.replace(/"/g, '""')}"`
  const variants = t.phrase ? [] : arabicVariants(t.text)
  if (variants.length) return `(${variants.map((v) => `${q(v)}*`).join(' OR ')})`
  const quoted = q(t.text)
  return prefix && !t.phrase && t.text.length >= 2 ? `${quoted}*` : quoted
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
  try {
    const expr = terms.map((t, i) => ftsTerm(t, i === terms.length - 1)).join(' ')
    collect(pageQuery.all(expr) as PageHit[])

    // 3. Terms spread across different pages of the same document.
    if (terms.length > 1 && byDoc.size < limit) {
      const termDocs = db.prepare(
        `SELECT DISTINCT p.doc_id FROM fts_pages JOIN doc_pages p ON p.id = fts_pages.rowid WHERE fts_pages MATCH ? LIMIT 20000`
      )
      let docSet: number[] = []
      for (const [i, t] of terms.entries()) {
        const found = (termDocs.all(ftsTerm(t, i === terms.length - 1)) as { doc_id: number }[]).map((r) => r.doc_id)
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
        const row = firstTerm.get(ftsTerm(terms[0], terms.length === 1), id) as PageHit | undefined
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
  return { hits: hits.slice(0, limit), tookMs: Math.round(performance.now() - t0), error }
}
