// "Remove from library" must stick: a removed file inside a library folder is not re-added by the next scan.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { removeDocuments } from '../electron/main/services/documents'
import { addFiles, addFolder, LibraryScanner, listExcluded, listFolders, removeFolder, replaceScanner, unexclude } from '../electron/main/services/library'
import { setSettings } from '../electron/main/services/settings'
import { fakeWorkers } from './support/fake-indexer'

let userData: string
let lib: string
let folderId: number
let scanner: LibraryScanner

const one = (sql: string, ...p: unknown[]): unknown => getDb().prepare(sql).pluck().get(...p)
const paths = (): string[] => (getDb().prepare('SELECT name FROM documents ORDER BY name').pluck().all() as string[])
const idOf = (name: string): number => one('SELECT id FROM documents WHERE name = ?', name) as number

async function scan(id = folderId): Promise<void> {
  scanner.enqueueScan(id)
  await scanner.whenIdle()
}

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-exclusions-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
  setSettings({ autoRefresh: false }) // no folder watchers in tests
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

beforeEach(() => {
  getDb().exec('DELETE FROM documents; DELETE FROM folders;')
  lib = mkdtempSync(join(userData, 'lib-'))
  mkdirSync(join(lib, 'sub'))
  writeFileSync(join(lib, 'a.txt'), 'alpha')
  writeFileSync(join(lib, 'b.txt'), 'bravo')
  writeFileSync(join(lib, 'sub', 'c.md'), '# charlie')
  folderId = Number(getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(lib, 'lib', Date.now()).lastInsertRowid)
  scanner = new LibraryScanner({ workers: 2, createWorker: fakeWorkers().create, idleStopMs: 10 })
  replaceScanner(scanner)
})

test('a removed document is not added back by the next scan', async () => {
  await scan()
  assert.deepEqual(paths(), ['a.txt', 'b.txt', 'c.md'])
  removeDocuments([idOf('a.txt'), idOf('c.md')])
  await scan()
  assert.deepEqual(paths(), ['b.txt'])
})

test('the folder lists its removed files, and restoring them brings them back', async () => {
  await scan()
  const a = join(lib, 'a.txt')
  removeDocuments([idOf('a.txt'), idOf('c.md')])
  assert.equal(listFolders()[0].excludedCount, 2)
  const listed = listExcluded(folderId)
  assert.deepEqual(listed.map((x) => x.relPath).sort(), ['a.txt', 'sub/c.md'])
  assert.ok(listed.every((x) => x.exists))
  // Only the exclusion records of that folder are touched.
  assert.equal(unexclude(folderId, [a]), 1)
  await scanner.whenIdle()
  assert.deepEqual(paths(), ['a.txt', 'b.txt'])
  assert.equal(unexclude(folderId, null), 1)
  await scanner.whenIdle()
  assert.deepEqual(paths(), ['a.txt', 'b.txt', 'c.md'])
  assert.equal(listFolders()[0].excludedCount, 0)
  assert.equal(unexclude(folderId, null), 0)
})

test('adding a removed file explicitly (drop, Open with, Add files) clears its exclusion', async () => {
  await scan()
  removeDocuments([idOf('a.txt')])
  const [doc] = addFiles([join(lib, 'a.txt')])
  await scanner.whenIdle()
  assert.equal(doc.folderId, folderId)
  assert.equal(one('SELECT COUNT(*) FROM excluded_paths'), 0)
  await scan()
  assert.deepEqual(paths(), ['a.txt', 'b.txt', 'c.md'])
})

test('a standalone file needs no exclusion; removing a folder drops its exclusions', async () => {
  await scan()
  const outside = mkdtempSync(join(userData, 'loose-'))
  writeFileSync(join(outside, 'x.txt'), 'x')
  const [loose] = addFiles([join(outside, 'x.txt')])
  await scanner.whenIdle()
  removeDocuments([loose.id, idOf('b.txt')])
  assert.deepEqual(getDb().prepare('SELECT path FROM excluded_paths').pluck().all(), [join(lib, 'b.txt')])
  removeFolder(folderId)
  assert.equal(one('SELECT COUNT(*) FROM excluded_paths'), 0)
})

test('a parent folder added later keeps the removed files of the folder it absorbs', async () => {
  await scan()
  removeDocuments([idOf('a.txt')])
  // Add the parent of the library folder: the old folder becomes part of it.
  const parent = join(lib, '..')
  const merged = addFolder(parent)
  await scanner.whenIdle()
  assert.equal(one('SELECT folder_id FROM excluded_paths'), merged.id)
  assert.equal(one('SELECT COUNT(*) FROM documents WHERE path = ?', join(lib, 'a.txt')), 0)
  assert.equal(one('SELECT COUNT(*) FROM documents WHERE path = ?', join(lib, 'b.txt')), 1)
  removeFolder(merged.id)
})

test('exclusions are part of a backup (the database snapshot)', async () => {
  await scan()
  removeDocuments([idOf('b.txt')])
  const snapshot = join(userData, 'snapshot.db')
  getDb().exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`)
  const { default: Database } = await import('better-sqlite3')
  const copy = new Database(snapshot, { readonly: true })
  assert.deepEqual(copy.prepare('SELECT path, folder_id FROM excluded_paths').all(), [{ path: join(lib, 'b.txt'), folder_id: folderId }])
  copy.close()
})
