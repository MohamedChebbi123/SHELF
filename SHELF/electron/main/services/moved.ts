// Recognizes documents that were moved or renamed outside Shelf.
//
// A scan sees a moved file as a new file at the new path, while the old entry (with its tags, notes, highlights,
// progress and search index) points to a path that no longer exists. After each scan, every file that just
// appeared is compared with documents whose file is gone: same type and size, and the same content fingerprint
// (or, for documents indexed before fingerprints existed, the same modification time — moving or renaming a file
// keeps it). When exactly one old entry matches, it takes over the new path and the new entry is dropped. When
// several could match, nothing is merged: guessing wrong would attach one document's notes to another.
import { existsSync } from 'node:fs'
import type Database from 'better-sqlite3'
import { fingerprintFile } from './fingerprint'

interface NewRow {
  id: number
  path: string
  type: string
  size: number
  modified_at: number
}

interface OldRow {
  id: number
  path: string
  missing: number
  modified_at: number
  fingerprint: string | null
}

export interface MovedDocument {
  /** The entry that keeps its data, now at the new path. */
  id: number
  from: string
  to: string
}

/**
 * Merges documents added since `since` (ms) into the old entries they were moved from.
 * `fingerprint` reads a file's fingerprint (injectable for tests).
 */
export function reconcileMoved(db: Database.Database, since: number, fingerprint = fingerprintFile): MovedDocument[] {
  const fresh = db
    .prepare(
      `SELECT id, path, type, size, modified_at FROM documents
       WHERE added_at >= ? AND index_status = 'pending' AND indexed_mtime IS NULL AND missing = 0 AND size > 0
         AND NOT EXISTS (SELECT 1 FROM excluded_paths e WHERE e.path = documents.path)`
    )
    .all(since) as NewRow[]
  if (!fresh.length) return []
  const candidatesOf = db.prepare(
    'SELECT id, path, missing, modified_at, fingerprint FROM documents WHERE type = ? AND size = ? AND added_at < ?'
  )
  const moved: MovedDocument[] = []
  const claimed = new Set<number>()
  for (const n of fresh) {
    // Only entries whose file is really gone (a scan of another folder may not have marked them yet).
    const gone = (candidatesOf.all(n.type, n.size, since) as OldRow[]).filter((c) => !claimed.has(c.id) && (c.missing === 1 || !existsSync(c.path)))
    if (!gone.length) continue
    const fp = gone.some((c) => c.fingerprint) ? fingerprint(n.path) : null
    const matches = gone.filter((c) => (c.fingerprint && fp ? c.fingerprint === fp : c.modified_at === n.modified_at))
    if (matches.length !== 1) continue
    const old = matches[0]
    claimed.add(old.id)
    db.transaction(() => {
      const row = db.prepare('SELECT folder_id, rel_dir, name, created_at FROM documents WHERE id = ?').get(n.id) as {
        folder_id: number | null
        rel_dir: string
        name: string
        created_at: number | null
      }
      // The new entry has no data of its own yet (it was found by this scan and never indexed): drop it first,
      // so the old entry can take its path (paths are unique).
      db.prepare('DELETE FROM documents WHERE id = ?').run(n.id)
      db.prepare(
        `UPDATE documents SET path = ?, folder_id = ?, rel_dir = ?, name = ?, created_at = COALESCE(?, created_at),
           modified_at = ?, missing = 0, fingerprint = COALESCE(fingerprint, ?) WHERE id = ?`
      ).run(n.path, row.folder_id, row.rel_dir, row.name, row.created_at, n.modified_at, fp, old.id)
      // Same content: the existing text index stays valid.
      db.prepare('UPDATE documents SET indexed_mtime = modified_at WHERE id = ? AND index_status IN (\'indexed\', \'empty\')').run(old.id)
      db.prepare('UPDATE ocr_layouts SET file_mtime = ? WHERE document_id = ?').run(n.modified_at, old.id)
      db.prepare('UPDATE ocr_jobs SET file_mtime = ? WHERE document_id = ?').run(n.modified_at, old.id)
    })()
    moved.push({ id: old.id, from: old.path, to: n.path })
  }
  return moved
}
