// The ".shelf.json" tag file, against a real temporary database and folder.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { app } from 'electron'
import { closeDatabase, dbPath, getDb, openDatabase } from '../electron/main/db/database'
import { MIGRATIONS } from '../electron/main/db/migrations'
import { SIDECAR_NAME, importSidecars, parseSidecar, setFolderSidecar, writeSidecarDir } from '../electron/main/services/sidecar'

let userData: string
let lib: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-userdata-'))
  lib = mkdtempSync(join(tmpdir(), 'shelf-lib-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
  rmSync(lib, { recursive: true, force: true })
})

function addFolder(path: string): number {
  return Number(getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(path, 'Lib', Date.now()).lastInsertRowid)
}

function addDoc(folderId: number, relDir: string, name: string, base = lib): number {
  return Number(
    getDb()
      .prepare(
        "INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at, index_status) VALUES (?, ?, ?, ?, 'pdf', 1, 1, 1, 'indexed')"
      )
      .run(folderId, join(base, relDir, name), relDir, name).lastInsertRowid
  )
}

const tagsOf = (id: number): string[] =>
  getDb()
    .prepare('SELECT t.name FROM tags t JOIN document_tags dt ON dt.tag_id = t.id WHERE dt.document_id = ? ORDER BY t.name')
    .pluck()
    .all(id) as string[]

test('parseSidecar keeps valid entries only', () => {
  const parsed = parseSidecar(
    JSON.stringify({
      format: 'shelf-sidecar',
      version: 1,
      documents: {
        'a.pdf': { tags: ['Exam', 'exam ', 'Exam', 42, ''], favorite: true, title: '  Title  ', notes: ['n1', ''] },
        '../evil.pdf': { tags: ['x'] },
        'sub\\b.pdf': { tags: ['x'] },
        'empty.pdf': { tags: [], favorite: 'yes' }
      }
    })
  )
  assert.deepEqual(Object.keys(parsed), ['a.pdf'])
  assert.deepEqual(parsed['a.pdf'], { tags: ['Exam', 'exam'], favorite: true, title: 'Title', notes: ['n1'] })
  assert.deepEqual(parseSidecar(JSON.stringify({ format: 'other', documents: { 'a.pdf': { tags: ['x'] } } })), null)
  assert.equal(parseSidecar('{"name":"other tool"}'), null)
  assert.equal(parseSidecar('[]'), null)
})

test('tag file: written from the database, imported only into documents without Shelf data', () => {
  mkdirSync(join(lib, 'sub'), { recursive: true })
  for (const f of ['a.pdf', 'b.pdf', 'sub/c.pdf', 'other.pdf']) writeFileSync(join(lib, f), 'x')
  const folder = addFolder(lib)
  const a = addDoc(folder, '', 'a.pdf')
  const b = addDoc(folder, '', 'b.pdf')
  const c = addDoc(folder, 'sub', 'c.pdf')

  // An existing tag file from another computer, including a file Shelf does not know yet.
  writeFileSync(
    join(lib, SIDECAR_NAME),
    JSON.stringify({
      format: 'shelf-sidecar',
      version: 1,
      documents: {
        'A.PDF': { tags: ['From file'], favorite: true, author: 'Ada', year: '1843', description: 'Notes on\nthe engine' },
        'b.pdf': { tags: ['Ignored'] },
        'other.pdf': { tags: ['Keep me'] }
      }
    })
  )
  // b already has Shelf data: the database wins.
  getDb().prepare("INSERT INTO tags (name, color) VALUES ('Mine', NULL)").run()
  getDb().prepare("INSERT INTO document_tags (document_id, tag_id) SELECT ?, id FROM tags WHERE name = 'Mine'").run(b)

  const res = setFolderSidecar(folder, true)
  assert.equal(res.imported, 1)
  assert.equal(res.failed, 0)
  assert.deepEqual(tagsOf(a), ['From file'])
  assert.deepEqual(tagsOf(b), ['Mine'])
  assert.equal(getDb().prepare('SELECT favorite FROM documents WHERE id = ?').pluck().get(a), 1)
  assert.equal(getDb().prepare('SELECT user_author FROM documents WHERE id = ?').pluck().get(a), 'Ada')
  assert.deepEqual(getDb().prepare('SELECT user_year, user_description FROM documents WHERE id = ?').get(a), {
    user_year: '1843',
    user_description: 'Notes on\nthe engine'
  })

  const root = JSON.parse(readFileSync(join(lib, SIDECAR_NAME), 'utf8'))
  assert.equal(root.format, 'shelf-sidecar')
  assert.deepEqual(root.documents['a.pdf'], { tags: ['From file'], favorite: true, author: 'Ada', year: '1843', description: 'Notes on\nthe engine' })
  assert.deepEqual(root.documents['b.pdf'], { tags: ['Mine'] })
  assert.deepEqual(root.documents['other.pdf'], { tags: ['Keep me'] }, 'entries for files Shelf does not know are kept')
  assert.ok(!existsSync(join(lib, 'sub', SIDECAR_NAME)), 'no empty tag file is created')

  // Importing again changes nothing (a has data now).
  assert.equal(importSidecars(folder), 0)

  // A change is written to the directory's file.
  getDb().prepare("INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (?, 'Read ch. 2', 1, 1)").run(c)
  assert.equal(writeSidecarDir(folder, 'sub'), true)
  assert.deepEqual(JSON.parse(readFileSync(join(lib, 'sub', SIDECAR_NAME), 'utf8')).documents, { 'c.pdf': { notes: ['Read ch. 2'] } })

  // Clearing the data removes Shelf's own file again.
  getDb().prepare('DELETE FROM document_notes WHERE document_id = ?').run(c)
  writeSidecarDir(folder, 'sub')
  assert.ok(!existsSync(join(lib, 'sub', SIDECAR_NAME)))
})

test('tag file: a ".shelf.json" written by another program is never rewritten or deleted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-foreign-'))
  try {
    writeFileSync(join(dir, 'a.pdf'), 'x')
    writeFileSync(join(dir, 'b.pdf'), 'x')
    const foreign = '{"name":"other tool","settings":{"x":1}}'
    writeFileSync(join(dir, SIDECAR_NAME), foreign)
    const folder = addFolder(dir)
    const a = addDoc(folder, '', 'a.pdf', dir)
    addDoc(folder, '', 'b.pdf', dir)
    // Some Shelf data to write, and none: the foreign file must stay byte-identical in both cases.
    getDb().prepare("INSERT INTO tags (name, color) VALUES ('Foreign test', NULL)").run()
    getDb().prepare("INSERT INTO document_tags (document_id, tag_id) SELECT ?, id FROM tags WHERE name = 'Foreign test'").run(a)
    const res = setFolderSidecar(folder, true)
    assert.equal(res.imported, 0)
    assert.ok(res.failed > 0, 'a directory whose tag file cannot be written is reported')
    assert.equal(readFileSync(join(dir, SIDECAR_NAME), 'utf8'), foreign)
    getDb().prepare('DELETE FROM document_tags WHERE document_id = ?').run(a)
    assert.equal(writeSidecarDir(folder, ''), false)
    assert.equal(readFileSync(join(dir, SIDECAR_NAME), 'utf8'), foreign)
    // Unparseable content is treated the same way.
    writeFileSync(join(dir, SIDECAR_NAME), '{ not json')
    assert.equal(writeSidecarDir(folder, ''), false)
    assert.equal(readFileSync(join(dir, SIDECAR_NAME), 'utf8'), '{ not json')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
