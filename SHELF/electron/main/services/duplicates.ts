import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import type { DuplicateFile } from '../../../shared/types'
import { getDb } from '../db/database'

async function hashFile(path: string, size: number): Promise<string | null> {
  const file = await open(path, 'r').catch(() => null)
  if (!file) return null
  try {
    const before = await file.stat()
    if (!before.isFile() || before.size !== size) return null
    const hash = createHash('sha256')
    for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk)
    const after = await file.stat()
    return before.size === after.size && before.mtimeMs === after.mtimeMs ? hash.digest('hex') : null
  } catch {
    return null
  } finally {
    await file.close()
  }
}

export async function findDuplicates(): Promise<DuplicateFile[][]> {
  const candidates = getDb().prepare(`
    SELECT id, path, size FROM documents
    WHERE missing = 0 AND id NOT IN (SELECT document_id FROM hidden_duplicates)
      AND size IN (SELECT size FROM documents WHERE missing = 0 GROUP BY size HAVING count(*) > 1)
    ORDER BY path
  `).all() as Array<DuplicateFile & { size: number }>
  const groups = new Map<string, DuplicateFile[]>()
  for (const { id, path, size } of candidates) {
    const hash = await hashFile(path, size)
    if (!hash) continue
    const group = groups.get(hash) ?? []
    group.push({ id, path })
    groups.set(hash, group)
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

export function listHiddenDuplicates(): DuplicateFile[] {
  return getDb().prepare(`
    SELECT d.id, d.path FROM hidden_duplicates h JOIN documents d ON d.id = h.document_id ORDER BY d.path
  `).all() as DuplicateFile[]
}

export function setDuplicatesHidden(ids: number[], hidden: boolean): void {
  const db = getDb()
  const change = db.prepare(hidden
    ? 'INSERT OR IGNORE INTO hidden_duplicates SELECT id FROM documents WHERE id = ?'
    : 'DELETE FROM hidden_duplicates WHERE document_id = ?')
  db.transaction(() => { for (const id of ids) change.run(id) })()
}
