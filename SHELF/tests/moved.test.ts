// Documents moved or renamed outside Shelf keep their data: the old entry follows the file, and nothing is merged
// when the match is uncertain.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrate } from '../electron/main/db/database'
import { reconcileMoved } from '../electron/main/services/moved'
import { fingerprintBuffer, fingerprintFile } from '../electron/main/services/fingerprint'

const T0 = 1_000_000
const SCAN = 2_000_000

function setup(): { db: Database.Database; dir: string; done: () => void } {
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  const dir = mkdtempSync(join(tmpdir(), 'shelf-moved-'))
  return { db, dir, done: () => rmSync(dir, { recursive: true, force: true }) }
}

/** An entry from an earlier scan (indexed, with a tag), whose file may since have disappeared. */
function oldDoc(db: Database.Database, path: string, o: { size: number; mtime: number; fp?: string | null; missing?: boolean }): number {
  const id = Number(
    db
      .prepare(
        `INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status, indexed_mtime, missing, fingerprint)
         VALUES (?, '', ?, 'pdf', ?, ?, ?, 'indexed', ?, ?, ?)`
      )
      .run(path, path.split(/[\\/]/).pop(), o.size, o.mtime, T0, o.mtime, o.missing === false ? 0 : 1, o.fp ?? null).lastInsertRowid
  )
  db.prepare("INSERT OR IGNORE INTO tags (name) VALUES ('Exam')").run()
  db.prepare("INSERT INTO document_tags (document_id, tag_id) SELECT ?, id FROM tags WHERE name = 'Exam'").run(id)
  return id
}

/** A file found by the current scan. */
function newDoc(db: Database.Database, path: string, size: number, mtime: number): number {
  return Number(
    db
      .prepare("INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status) VALUES (?, '', ?, 'pdf', ?, ?, ?, 'pending')")
      .run(path, path.split(/[\\/]/).pop(), size, mtime, SCAN + 10).lastInsertRowid
  )
}

const ids = (db: Database.Database): number[] => db.prepare('SELECT id FROM documents ORDER BY id').pluck().all() as number[]

test('a renamed file keeps its entry, tags and index (matched by modification time)', () => {
  const { db, dir, done } = setup()
  const oldId = oldDoc(db, join(dir, 'old name.pdf'), { size: 500, mtime: 42 })
  const to = join(dir, 'new name.pdf')
  writeFileSync(to, 'x'.repeat(500))
  newDoc(db, to, 500, 42)
  const moved = reconcileMoved(db, SCAN, () => null)
  assert.deepEqual(moved.map((m) => m.id), [oldId])
  assert.deepEqual(ids(db), [oldId], 'the duplicate entry is gone')
  const row = db.prepare('SELECT path, name, missing, index_status, indexed_mtime FROM documents WHERE id = ?').get(oldId)
  assert.deepEqual(row, { path: to, name: 'new name.pdf', missing: 0, index_status: 'indexed', indexed_mtime: 42 })
  assert.equal(db.prepare('SELECT COUNT(*) FROM document_tags WHERE document_id = ?').pluck().get(oldId), 1)
  done()
})

test('the fingerprint recognizes a moved file even when its date changed', () => {
  const { db, dir, done } = setup()
  const content = Buffer.from('%PDF-1.4 same content '.repeat(50))
  const to = join(dir, 'sub', 'moved.pdf')
  mkdirSync(join(dir, 'sub'))
  writeFileSync(to, content)
  assert.equal(fingerprintFile(to), fingerprintBuffer(content), 'file and buffer fingerprints agree')
  const oldId = oldDoc(db, join(dir, 'moved.pdf'), { size: content.length, mtime: 1, fp: fingerprintBuffer(content) })
  newDoc(db, to, content.length, 999)
  assert.deepEqual(reconcileMoved(db, SCAN).map((m) => m.id), [oldId])
  done()
})

test('nothing is merged when the match is uncertain or the old file still exists', () => {
  const { db, dir, done } = setup()
  // Different content with the same size: the fingerprint says no.
  oldDoc(db, join(dir, 'a.pdf'), { size: 300, mtime: 5, fp: fingerprintBuffer(Buffer.from('a'.repeat(300))) })
  const b = join(dir, 'b.pdf')
  writeFileSync(b, 'b'.repeat(300))
  newDoc(db, b, 300, 5)
  // Two old entries could match: ambiguous.
  oldDoc(db, join(dir, 'c1.pdf'), { size: 700, mtime: 7 })
  oldDoc(db, join(dir, 'c2.pdf'), { size: 700, mtime: 7 })
  newDoc(db, join(dir, 'c.pdf'), 700, 7)
  // A copy: the original is still there.
  const original = join(dir, 'original.pdf')
  writeFileSync(original, 'o'.repeat(900))
  oldDoc(db, original, { size: 900, mtime: 9, missing: false })
  newDoc(db, join(dir, 'copy.pdf'), 900, 9)
  const before = ids(db)
  assert.deepEqual(reconcileMoved(db, SCAN), [])
  assert.deepEqual(ids(db), before)
  done()
})

test('a file at a path the user removed from the library is never merged into an old entry', () => {
  const { db, dir, done } = setup()
  oldDoc(db, join(dir, 'old.pdf'), { size: 500, mtime: 42 })
  const to = join(dir, 'removed.pdf')
  writeFileSync(to, 'x'.repeat(500))
  const fresh = newDoc(db, to, 500, 42)
  db.prepare('INSERT INTO excluded_paths (path, folder_id, excluded_at) VALUES (?, NULL, 1)').run(to.toUpperCase())
  assert.deepEqual(reconcileMoved(db, SCAN, () => null), [])
  assert.ok(ids(db).includes(fresh))
  done()
})
