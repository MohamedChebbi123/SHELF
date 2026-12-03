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
import { METADATA_FIELDS, METADATA_MAX } from '../../../shared/types'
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
         COALESCE(d.user_publisher, d.publisher) AS publisher,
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

const ORDER: Record<SortKey, string> = {
  'name-asc': 'd.name COLLATE NOCASE ASC',
  'name-desc': 'd.name COLLATE NOCASE DESC',
  added: 'd.added_at DESC, d.name COLLATE NOCASE ASC',
  opened: 'd.last_opened_at IS NULL, d.last_opened_at DESC, d.name COLLATE NOCASE ASC',
  modified: 'd.modified_at DESC',
  size: 'd.size DESC'
}

export function queryDocuments(q: DocumentQuery): DocumentRecord[] {
  const where: string[] = []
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
       WHERE dt.document_id = ? ORDER BY t.name COLLATE NOCASE`
    )
    .all(id) as DocumentDetails['tags']
  const collections = db
    .prepare(
      `SELECT c.id, c.name, c.created_at AS createdAt, 0 AS count FROM collections c
       JOIN collection_documents cd ON cd.collection_id = c.id WHERE cd.document_id = ? ORDER BY c.name COLLATE NOCASE`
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
  const sets: string[] = []
  const params: (string | null)[] = []
  for (const key of METADATA_FIELDS) {
    if (!(key in patch)) continue
    sets.push(`user_${key} = ?`)
    params.push(cleanMetadataValue(key, patch[key]))
  }
  if (!sets.length) return
  getDb().prepare(`UPDATE documents SET ${sets.join(', ')} WHERE id = ?`).run(...params, id)
}

export function setFavorite(ids: number[], value: boolean): void {
  const stmt = getDb().prepare('UPDATE documents SET favorite = ? WHERE id = ?')
  getDb().transaction(() => ids.forEach((id) => stmt.run(value ? 1 : 0, id)))()
}

export function markOpened(id: number): void {
  getDb().prepare('UPDATE documents SET last_opened_at = ? WHERE id = ?').run(Date.now(), id)
}

export function removeDocuments(ids: number[]): void {
  const stmt = getDb().prepare('DELETE FROM documents WHERE id = ?')
  getDb().transaction(() => ids.forEach((id) => stmt.run(id)))()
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
