import { existsSync, rmSync } from 'node:fs'
import { getDb } from '../db/database'
import { thumbPath } from '../paths'
import { getOcrJob } from './ocrJobs'
import type {
  DocType,
  DocumentDetails,
  DocumentMetadata,
  DocumentQuery,
  DocumentRecord,
  IndexStatus,
  ReadingProgress,
  SortKey
} from '../../../shared/types'
import { METADATA_FIELDS, METADATA_MAX, languageKey, type LibraryFacets } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

interface DocRow {
  id: number
  folder_id: number | null
  folder_name: string | null
  path: string
  rel_dir: string
  name: string
  title: string | null
  author: string | null
  language: string | null
  publisher: string | null
  year: string | null
  type: DocType
  size: number
  created_at: number | null
  modified_at: number
  added_at: number
  last_opened_at: number | null
  completed_at: number | null
  page_count: number | null
  favorite: number
  missing: number
  index_status: IndexStatus
  index_error: string | null
  ocr_text: number
  thumb: number | null
  progress: number | null
  tag_ids: string | null
}

export const DOC_SELECT = `
  SELECT d.id, d.folder_id, f.name AS folder_name, d.path, d.rel_dir, d.name, COALESCE(d.user_title, d.title) AS title,
         COALESCE(d.user_author, d.author) AS author, COALESCE(d.user_language, d.language) AS language,
         COALESCE(d.user_publisher, d.publisher) AS publisher, COALESCE(d.user_year, d.year) AS year,
         d.type, d.size, d.created_at, d.modified_at, d.added_at, d.last_opened_at, d.completed_at, d.page_count, d.favorite, d.missing,
         d.index_status, d.index_error, d.thumb, rp.percent AS progress,
         EXISTS (SELECT 1 FROM doc_pages op WHERE op.doc_id = d.id AND op.source = 'ocr') AS ocr_text,
         (SELECT group_concat(dt.tag_id) FROM document_tags dt WHERE dt.document_id = d.id) AS tag_ids
  FROM documents d
  LEFT JOIN folders f ON f.id = d.folder_id
  LEFT JOIN reading_progress rp ON rp.document_id = d.id`

export function mapDoc(r: DocRow): DocumentRecord {
  return {
    id: r.id,
    folderId: r.folder_id,
    folderName: r.folder_name,
    path: r.path,
    relDir: r.rel_dir,
    name: r.name,
    title: r.title,
    author: r.author,
    language: r.language,
    publisher: r.publisher,
    year: r.year,
    type: r.type,
    size: r.size,
    createdAt: r.created_at,
    modifiedAt: r.modified_at,
    addedAt: r.added_at,
    lastOpenedAt: r.last_opened_at,
    completedAt: r.completed_at,
    pageCount: r.page_count,
    favorite: r.favorite === 1,
    missing: r.missing === 1,
    indexStatus: r.index_status,
    // Stored in English by the indexer; known messages are shown in the interface language.
    indexError: r.index_error ? tx(r.index_error) : null,
    ocrText: r.ocr_text === 1,
    thumb: r.thumb,
    progress: r.progress,
    tagIds: r.tag_ids ? r.tag_ids.split(',').map(Number) : []
  }
}

/** Escapes LIKE wildcards; use with ESCAPE '\\'. */
export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (c) => '\\' + c)
}

/** Effective values (the user's edit, else the file's), as SQL expressions. */
export const AUTHOR = 'COALESCE(d.user_author, d.author)'
/** The year as a number: the first four characters of the year field ("1862", "1862-05-01"). */
export const YEAR = 'CAST(NULLIF(substr(COALESCE(d.user_year, d.year), 1, 4), \'\') AS INTEGER)'
/** Same as languageKey(): primary subtag, lowercased. */
export const LANG_KEY = `lower(CASE WHEN instr(replace(replace(COALESCE(d.user_language, d.language), '_', '-'), ' ', '-'), '-') > 0
  THEN substr(COALESCE(d.user_language, d.language), 1, instr(replace(replace(COALESCE(d.user_language, d.language), '_', '-'), ' ', '-'), '-') - 1)
  ELSE COALESCE(d.user_language, d.language) END)`

const ORDER: Record<SortKey, string> = {
  'name-asc': 'fold(d.name) ASC, d.name ASC',
  'name-desc': 'fold(d.name) DESC, d.name DESC',
  added: 'd.added_at DESC, fold(d.name) ASC, d.name ASC',
  opened: 'd.last_opened_at IS NULL, d.last_opened_at DESC, fold(d.name) ASC, d.name ASC',
  modified: 'd.modified_at DESC',
  size: 'd.size DESC',
  author: `${AUTHOR} IS NULL, fold(${AUTHOR}) ASC, fold(d.name) ASC, d.name ASC`,
  year: `${YEAR} IS NULL, ${YEAR} DESC, fold(d.name) ASC, d.name ASC`
}

export function queryDocuments(q: DocumentQuery): DocumentRecord[] {
  const where = ['d.id NOT IN (SELECT document_id FROM hidden_duplicates)']
  const params: unknown[] = []
  let order = ORDER[q.sort] ?? ORDER.added

  switch (q.nav) {
    case 'recent':
      where.push('d.last_opened_at IS NOT NULL')
      order = 'd.last_opened_at DESC'
      break
    case 'favorites':
      where.push('d.favorite = 1')
      break
    case 'reading':
      where.push('rp.percent > 0.005 AND rp.percent < 0.985 AND d.missing = 0')
      order = 'rp.updated_at DESC'
      break
    case 'missing':
      where.push('d.missing = 1')
      break
  }
  if (q.types && q.types.length) {
    where.push(`d.type IN (${q.types.map(() => '?').join(',')})`)
    params.push(...q.types)
  }
  if (q.folderId === 0) {
    where.push('d.folder_id IS NULL')
  } else if (q.folderId) {
    where.push('d.folder_id = ?')
    params.push(q.folderId)
    if (q.dirExact) {
      where.push('d.rel_dir = ?')
      params.push(q.dir ?? '')
    } else if (q.dir) {
      where.push("(d.rel_dir = ? OR d.rel_dir LIKE ? ESCAPE '\\')")
      params.push(q.dir, likeEscape(q.dir) + '/%')
    }
  }
  if (q.favoritesOnly) where.push('d.favorite = 1')
  if (q.author) {
    where.push(`fold(${AUTHOR}) = fold(?)`)
    params.push(q.author)
  }
  if (q.language) {
    where.push(`${LANG_KEY} = ?`)
    params.push(languageKey(q.language))
  }
  if (q.yearFrom != null) {
    where.push(`${YEAR} >= ?`)
    params.push(q.yearFrom)
  }
  if (q.yearTo != null) {
    where.push(`${YEAR} <= ?`)
    params.push(q.yearTo)
  }
  // Same rule as isSearchable() in the renderer: indexed with text, or text recognized by OCR.
  if (q.unsearchableOnly)
    where.push(
      "NOT (d.index_status = 'indexed' OR EXISTS (SELECT 1 FROM doc_pages op WHERE op.doc_id = d.id AND op.source = 'ocr'))"
    )
  if (q.tagIds && q.tagIds.length) {
    for (const t of q.tagIds) {
      where.push('EXISTS (SELECT 1 FROM document_tags x WHERE x.document_id = d.id AND x.tag_id = ?)')
      params.push(t)
    }
  }
  if (q.collectionId) {
    where.push('EXISTS (SELECT 1 FROM collection_documents c WHERE c.document_id = d.id AND c.collection_id = ?)')
    params.push(q.collectionId)
  }
  if (q.text && q.text.trim()) {
    for (const word of q.text.trim().split(/\s+/).slice(0, 8)) {
      where.push(
        "(d.name LIKE ? ESCAPE '\\' OR COALESCE(d.user_title, d.title) LIKE ? ESCAPE '\\' OR COALESCE(d.user_author, d.author) LIKE ? ESCAPE '\\')"
      )
      const w = `%${likeEscape(word)}%`
      params.push(w, w, w)
    }
  }
  const sql = `${DOC_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`
  return (getDb().prepare(sql).all(...params) as DocRow[]).map(mapDoc)
}

/** Authors, languages and decades present in the library (documents still on disk), most frequent first. */
export function getFacets(): LibraryFacets {
  const db = getDb()
  const rows = <T,>(sql: string): T[] => db.prepare(sql).all() as T[]
  return {
    authors: rows<{ value: string; count: number }>(
      `SELECT ${AUTHOR} AS value, COUNT(*) AS count FROM documents d WHERE d.missing = 0 AND ${AUTHOR} IS NOT NULL
       GROUP BY fold(${AUTHOR}) ORDER BY count DESC, fold(value) LIMIT 200`
    ),
    languages: rows<{ value: string; count: number }>(
      `SELECT ${LANG_KEY} AS value, COUNT(*) AS count FROM documents d WHERE d.missing = 0 AND COALESCE(d.user_language, d.language) IS NOT NULL
       GROUP BY 1 HAVING value <> '' ORDER BY count DESC, value LIMIT 50`
    ),
    decades: rows<{ value: number; count: number }>(
      `SELECT (${YEAR} / 10) * 10 AS value, COUNT(*) AS count FROM documents d WHERE d.missing = 0 AND ${YEAR} BETWEEN 1000 AND 2199
       GROUP BY 1 ORDER BY value DESC`
    )
  }
}

export function getDocuments(ids: number[]): DocumentRecord[] {
  if (ids.length === 0) return []
  const out: DocumentRecord[] = []
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500)
    const rows = getDb()
      .prepare(`${DOC_SELECT} WHERE d.id IN (${chunk.map(() => '?').join(',')})`)
      .all(...chunk) as DocRow[]
    out.push(...rows.map(mapDoc))
  }
  return out
}

export function getDocument(id: number): DocumentRecord {
  const row = getDb().prepare(`${DOC_SELECT} WHERE d.id = ?`).get(id) as DocRow | undefined
  if (!row) throw new Error(tx('Document not found in the library.'))
  return mapDoc(row)
}

export function getProgress(id: number): ReadingProgress | null {
  const r = getDb()
    .prepare('SELECT document_id, page, scroll, percent, location, updated_at FROM reading_progress WHERE document_id = ?')
    .get(id) as
    | { document_id: number; page: number | null; scroll: number; percent: number; location: string | null; updated_at: number }
    | undefined
  if (!r) return null
  return { documentId: r.document_id, page: r.page, scroll: r.scroll, percent: r.percent, location: r.location, updatedAt: r.updated_at }
}

export function saveProgress(p: { documentId: number; page: number | null; scroll: number; percent: number; location?: string | null }): void {
  getDb()
    .prepare(
      `INSERT INTO reading_progress (document_id, page, scroll, percent, location, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(document_id) DO UPDATE SET page = excluded.page, scroll = excluded.scroll,
         percent = excluded.percent, location = excluded.location, updated_at = excluded.updated_at`
    )
    .run(p.documentId, p.page, p.scroll, p.percent, p.location ?? null, Date.now())
}

export function getDetails(id: number): DocumentDetails {
  const db = getDb()
  const document = getDocument(id)
  const tags = db
    .prepare(
      `SELECT t.id, t.name, t.color, 0 AS count FROM tags t JOIN document_tags dt ON dt.tag_id = t.id
       WHERE dt.document_id = ? ORDER BY fold(t.name)`
    )
    .all(id) as DocumentDetails['tags']
  const collections = db
    .prepare(
      `SELECT c.id, c.name, c.created_at AS createdAt, 0 AS count FROM collections c
       JOIN collection_documents cd ON cd.collection_id = c.id WHERE cd.document_id = ? ORDER BY fold(c.name)`
    )
    .all(id) as DocumentDetails['collections']
  const textLength = (db.prepare('SELECT text_length FROM documents WHERE id = ?').get(id) as { text_length: number }).text_length
  const pages = db
    .prepare('SELECT source, COUNT(*) AS n FROM doc_pages WHERE doc_id = ? GROUP BY source')
    .all(id) as { source: string; n: number }[]
  const meta = db
    .prepare(
      `SELECT title, author, publisher, year, language, description,
              user_title, user_author, user_publisher, user_year, user_language, user_description FROM documents WHERE id = ?`
    )
    .get(id) as Record<string, string | null>
  return {
    document,
    fileMetadata: Object.fromEntries(METADATA_FIELDS.map((f) => [f, meta[f]])) as unknown as DocumentMetadata,
    userMetadata: Object.fromEntries(METADATA_FIELDS.map((f) => [f, meta[`user_${f}`]])) as unknown as DocumentMetadata,
    tags,
    collections,
    progress: getProgress(id),
    textLength,
    textPages: pages.find((p) => p.source === 'text')?.n ?? 0,
    ocrPages: pages.find((p) => p.source === 'ocr')?.n ?? 0,
    ocr: getOcrJob(id)
  }
}

/** Cleans a metadata value: one line (the description keeps its paragraphs), trimmed, bounded. Null when blank. */
export function cleanMetadataValue(field: keyof DocumentMetadata, value: string | null | undefined): string | null {
  if (!value) return null
  const v =
    field === 'description'
      ? value
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim())
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      : value.replace(/\s+/g, ' ').trim()
  return v ? v.slice(0, METADATA_MAX[field]) : null
}

/**
 * Stores the user's own values for descriptive fields. Blank values clear the edit so the file's own value shows
 * again. Only Shelf's database changes; the document file is never written.
 */
export function setMetadata(id: number, patch: Partial<DocumentMetadata>): void {
  getDocument(id) // throws when the document does not exist
  setMetadataMany([id], patch)
}

/**
 * Applies the same edits to several documents. Only the fields present in `patch` change; a null or empty value
 * removes the edit, so each document shows its file's own value again. Returns the number of documents updated.
 */
export function setMetadataMany(ids: number[], patch: Partial<DocumentMetadata>): number {
  const sets: string[] = []
  const params: (string | null)[] = []
  for (const key of METADATA_FIELDS) {
    if (!(key in patch)) continue
    sets.push(`user_${key} = ?`)
    params.push(cleanMetadataValue(key, patch[key]))
  }
  if (!sets.length || !ids.length) return 0
  const db = getDb()
  const stmt = db.prepare(`UPDATE documents SET ${sets.join(', ')} WHERE id = ?`)
  return db.transaction(() => ids.reduce((n, id) => n + stmt.run(...params, id).changes, 0))()
}

export function setFavorite(ids: number[], value: boolean): void {
  const stmt = getDb().prepare('UPDATE documents SET favorite = ? WHERE id = ?')
  getDb().transaction(() => ids.forEach((id) => stmt.run(value ? 1 : 0, id)))()
}

export function markOpened(id: number): void {
  getDb().prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(Date.now(), id)
}

/**
 * Forgets documents. A file inside a library folder is also excluded from that folder, so the next scan does not
 * add it back (Settings → Library can restore it); a standalone file needs no exclusion.
 */
export function removeDocuments(ids: number[]): void {
  const db = getDb()
  const row = db.prepare('SELECT path, folder_id FROM documents WHERE id = ?')
  const exclude = db.prepare('INSERT OR REPLACE INTO excluded_paths (path, folder_id, excluded_at) VALUES (?, ?, ?)')
  const del = db.prepare('DELETE FROM documents WHERE id = ?')
  const now = Date.now()
  db.transaction(() =>
    ids.forEach((id) => {
      const r = row.get(id) as { path: string; folder_id: number | null } | undefined
      if (r?.folder_id != null) exclude.run(r.path, r.folder_id, now)
      del.run(id)
    })
  )()
  ids.forEach(removeThumb)
}

export function removeThumb(id: number): void {
  const p = thumbPath(id)
  if (existsSync(p)) rmSync(p, { force: true })
}

export function markMissing(id: number, missing: boolean): void {
  getDb().prepare('UPDATE documents SET missing = ? WHERE id = ?').run(missing ? 1 : 0, id)
}

export function clearRecent(): void {
  getDb().prepare('UPDATE documents SET last_opened_at = NULL').run()
}

export function clearAllProgress(): void {
  getDb().prepare('DELETE FROM reading_progress').run()
}
