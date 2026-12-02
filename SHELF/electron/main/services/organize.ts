import { getDb } from '../db/database'
import { t as tx } from '../../../shared/i18n'
import type { Bookmark, Collection, Tag } from '../../../shared/types'

function uniqueError(e: unknown, what: string): never {
  if (e instanceof Error && /UNIQUE constraint/.test(e.message)) throw new Error(what === 'tag' ? tx('A tag with that name already exists.') : tx('A collection with that name already exists.'))
  throw e
}

/* ---------- Tags ---------- */

export function listTags(): Tag[] {
  return getDb()
    .prepare(
      `SELECT t.id, t.name, t.color, COUNT(dt.document_id) AS count FROM tags t
       LEFT JOIN document_tags dt ON dt.tag_id = t.id GROUP BY t.id ORDER BY t.name COLLATE NOCASE`
    )
    .all() as Tag[]
}

export function createTag(name: string, color: string | null): Tag {
  try {
    const r = getDb().prepare('INSERT INTO tags (name, color) VALUES (?, ?)').run(name.trim(), color)
    return { id: Number(r.lastInsertRowid), name: name.trim(), color, count: 0 }
  } catch (e) {
    uniqueError(e, 'tag')
  }
}

export function updateTag(id: number, patch: { name?: string; color?: string | null }): void {
  try {
    if (patch.name !== undefined) getDb().prepare('UPDATE tags SET name = ? WHERE id = ?').run(patch.name.trim(), id)
    if (patch.color !== undefined) getDb().prepare('UPDATE tags SET color = ? WHERE id = ?').run(patch.color, id)
  } catch (e) {
    uniqueError(e, 'tag')
  }
}

export function deleteTag(id: number): void {
  getDb().prepare('DELETE FROM tags WHERE id = ?').run(id)
}

export function assignTag(docIds: number[], tagId: number, value: boolean): void {
  const db = getDb()
  const stmt = value
    ? db.prepare('INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)')
    : db.prepare('DELETE FROM document_tags WHERE document_id = ? AND tag_id = ?')
  db.transaction(() => docIds.forEach((d) => stmt.run(d, tagId)))()
}

/* ---------- Collections ---------- */

export function listCollections(): Collection[] {
  return getDb()
    .prepare(
      `SELECT c.id, c.name, c.created_at AS createdAt, COUNT(cd.document_id) AS count FROM collections c
       LEFT JOIN collection_documents cd ON cd.collection_id = c.id GROUP BY c.id ORDER BY c.name COLLATE NOCASE`
    )
    .all() as Collection[]
}

export function createCollection(name: string): Collection {
  try {
    const now = Date.now()
    const r = getDb().prepare('INSERT INTO collections (name, created_at) VALUES (?, ?)').run(name.trim(), now)
    return { id: Number(r.lastInsertRowid), name: name.trim(), createdAt: now, count: 0 }
  } catch (e) {
    uniqueError(e, 'collection')
  }
}

export function renameCollection(id: number, name: string): void {
  try {
    getDb().prepare('UPDATE collections SET name = ? WHERE id = ?').run(name.trim(), id)
  } catch (e) {
    uniqueError(e, 'collection')
  }
}

export function deleteCollection(id: number): void {
  getDb().prepare('DELETE FROM collections WHERE id = ?').run(id)
}

export function addToCollection(id: number, docIds: number[]): void {
  const db = getDb()
  const stmt = db.prepare('INSERT OR IGNORE INTO collection_documents (collection_id, document_id, added_at) VALUES (?, ?, ?)')
  const now = Date.now()
  db.transaction(() => docIds.forEach((d) => stmt.run(id, d, now)))()
}

export function removeFromCollection(id: number, docIds: number[]): void {
  const db = getDb()
  const stmt = db.prepare('DELETE FROM collection_documents WHERE collection_id = ? AND document_id = ?')
  db.transaction(() => docIds.forEach((d) => stmt.run(id, d)))()
}

/** Collections that contain *all* of the given documents. */
export function collectionsOfDocs(docIds: number[]): number[] {
  if (docIds.length === 0) return []
  const rows = getDb()
    .prepare(
      `SELECT collection_id FROM collection_documents WHERE document_id IN (${docIds.map(() => '?').join(',')})
       GROUP BY collection_id HAVING COUNT(*) = ?`
    )
    .all(...docIds, docIds.length) as { collection_id: number }[]
  return rows.map((r) => r.collection_id)
}

/* ---------- Bookmarks ---------- */

interface BookmarkRow {
  id: number
  document_id: number
  page: number | null
  position: number | null
  location: string | null
  label: string
  created_at: number
}
const mapBookmark = (r: BookmarkRow): Bookmark => ({
  id: r.id,
  documentId: r.document_id,
  page: r.page,
  position: r.position,
  location: r.location,
  label: r.label,
  createdAt: r.created_at
})

export function listBookmarks(docId: number): Bookmark[] {
  return (
    getDb()
      .prepare('SELECT * FROM bookmarks WHERE document_id = ? ORDER BY COALESCE(page, 0), COALESCE(position, 0), created_at')
      .all(docId) as BookmarkRow[]
  ).map(mapBookmark)
}

export function addBookmark(b: { documentId: number; page: number | null; position: number | null; location?: string | null; label: string }): Bookmark {
  const now = Date.now()
  const location = b.location ?? null
  const r = getDb()
    .prepare('INSERT INTO bookmarks (document_id, page, position, location, label, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(b.documentId, b.page, b.position, location, b.label.trim(), now)
  return { id: Number(r.lastInsertRowid), documentId: b.documentId, page: b.page, position: b.position, location, label: b.label.trim(), createdAt: now }
}

export function renameBookmark(id: number, label: string): void {
  getDb().prepare('UPDATE bookmarks SET label = ? WHERE id = ?').run(label.trim(), id)
}

export function removeBookmark(id: number): void {
  getDb().prepare('DELETE FROM bookmarks WHERE id = ?').run(id)
}
