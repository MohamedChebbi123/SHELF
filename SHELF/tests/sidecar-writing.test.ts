// Writing ".shelf.json" tag files: atomic replacement, no needless rewrites, foreign files untouched, and changes
// batched (markDocsDirty) until flushSidecars() — which also runs on quit.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { flushSidecars, markDocsDirty, SIDECAR_NAME, writeSidecarDir } from '../electron/main/services/sidecar'

let userData: string
let dir: string
let folder: number
let doc: number

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-sidecar-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

function addFolder(path: string, sidecar: boolean): number {
  return Number(getDb().prepare('INSERT INTO folders (path, name, added_at, sidecar) VALUES (?, ?, ?, ?)').run(path, 'Lib', 1, sidecar ? 1 : 0).lastInsertRowid)
}
function addDoc(folderId: number, base: string, name: string): number {
  writeFileSync(join(base, name), 'x')
  return Number(
    getDb()
      .prepare("INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at) VALUES (?, ?, '', ?, 'pdf', 1, 1, 1)")
      .run(folderId, join(base, name), name).lastInsertRowid
  )
}
const setFavorite = (id: number, v: boolean): void => void getDb().prepare('UPDATE documents SET favorite = ? WHERE id = ?').run(v ? 1 : 0, id)
const sidecarOf = (d: string): { documents: Record<string, unknown> } => JSON.parse(readFileSync(join(d, SIDECAR_NAME), 'utf8'))

beforeEach(() => {
  flushSidecars() // nothing pending from an earlier test
  dir = mkdtempSync(join(userData, 'lib-'))
  folder = addFolder(dir, true)
  doc = addDoc(folder, dir, 'a.pdf')
})

test('the file is replaced atomically and no temporary file is left behind', () => {
  setFavorite(doc, true)
  assert.equal(writeSidecarDir(folder, ''), true)
  assert.deepEqual(sidecarOf(dir).documents, { 'a.pdf': { favorite: true } })
  assert.deepEqual(readdirSync(dir).sort(), [SIDECAR_NAME, 'a.pdf'])
})

test('a failed write leaves the previous file intact and cleans up', () => {
  setFavorite(doc, true)
  writeSidecarDir(folder, '')
  const previous = readFileSync(join(dir, SIDECAR_NAME), 'utf8')
  // Make the temporary file impossible to create: a directory already has its name.
  const tmp = join(dir, `${SIDECAR_NAME}.${process.pid}.tmp`)
  mkdirSync(tmp)
  getDb().prepare("INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (?, 'new note', 1, 1)").run(doc)
  assert.equal(writeSidecarDir(folder, ''), false)
  assert.equal(readFileSync(join(dir, SIDECAR_NAME), 'utf8'), previous, 'the old file is untouched')
  rmSync(tmp, { recursive: true })
  assert.equal(writeSidecarDir(folder, ''), true, 'the next write succeeds')
  assert.deepEqual(sidecarOf(dir).documents, { 'a.pdf': { favorite: true, notes: ['new note'] } })
})

test('an unchanged file is not rewritten', () => {
  setFavorite(doc, true)
  writeSidecarDir(folder, '')
  const file = join(dir, SIDECAR_NAME)
  utimesSync(file, new Date(1_000_000), new Date(1_000_000))
  writeSidecarDir(folder, '')
  assert.equal(statSync(file).mtimeMs, 1_000_000, 'the file was not touched')
})

test('changes are batched until flush, then written once per directory', async () => {
  setFavorite(doc, true)
  markDocsDirty([doc])
  markDocsDirty([doc])
  assert.ok(!existsSync(join(dir, SIDECAR_NAME)), 'nothing is written immediately')
  flushSidecars() // what quitting does, and what the 1.5 s timer does
  assert.deepEqual(sidecarOf(dir).documents, { 'a.pdf': { favorite: true } })
  // The timer path: written about 1.5 s after the last change, without an explicit flush.
  setFavorite(doc, false)
  getDb().prepare("INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (?, 'later', 1, 1)").run(doc)
  markDocsDirty([doc])
  await new Promise((r) => setTimeout(r, 1800))
  assert.deepEqual(sidecarOf(dir).documents, { 'a.pdf': { notes: ['later'] } })
})

test('folders without the option, and foreign ".shelf.json" files, are never written', () => {
  const plain = mkdtempSync(join(userData, 'plain-'))
  const off = addFolder(plain, false)
  const d1 = addDoc(off, plain, 'b.pdf')
  setFavorite(d1, true)
  markDocsDirty([d1])
  flushSidecars()
  assert.ok(!existsSync(join(plain, SIDECAR_NAME)))

  const foreign = '{"name":"another program"}'
  writeFileSync(join(dir, SIDECAR_NAME), foreign)
  setFavorite(doc, true)
  markDocsDirty([doc])
  flushSidecars()
  assert.equal(readFileSync(join(dir, SIDECAR_NAME), 'utf8'), foreign)
})
