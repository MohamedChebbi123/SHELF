// An empty folder view explains itself: what the folder holds besides documents (code, optional types), walked with
// the scan's rules, and never outside the library folder. Also the 0.11.1 default theme.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { folderOtherFiles } from '../electron/main/services/library'
import { getSettings, setSettings, settleDefaultTheme } from '../electron/main/services/settings'

let userData: string
let lib: string
let folderId: number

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

test('a new install follows the system theme; an existing library keeps the dark one', () => {
  settleDefaultTheme()
  assert.equal(getSettings().theme, 'system', 'empty database: a new install')
  settleDefaultTheme()
  assert.equal(getSettings().theme, 'system', 'later starts keep it')

  getDb().prepare("DELETE FROM settings WHERE key = 'settings'").run()
  folderId = Number(getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(lib, 'Lib', Date.now()).lastInsertRowid)
  settleDefaultTheme()
  assert.equal(getSettings().theme, 'dark', 'a library from before 0.11.1 that never chose a theme')

  setSettings({ theme: 'light' })
  settleDefaultTheme()
  assert.equal(getSettings().theme, 'light', 'a chosen theme is never changed')
})

test('a Java project: no documents, its file types are listed', async () => {
  const project = join(lib, 'Collections')
  mkdirSync(join(project, 'src', 'edu'), { recursive: true })
  mkdirSync(join(project, 'out', 'production'), { recursive: true })
  mkdirSync(join(project, '.idea'), { recursive: true })
  mkdirSync(join(project, 'node_modules', 'x'), { recursive: true })
  for (const n of ['A', 'B', 'C']) {
    writeFileSync(join(project, 'src', 'edu', `${n}.java`), 'class X {}')
    writeFileSync(join(project, 'out', 'production', `${n}.class`), 'x')
  }
  writeFileSync(join(project, 'src', 'Main.java'), 'class Main {}')
  writeFileSync(join(project, 'Collections.iml'), '<module/>')
  writeFileSync(join(project, '.gitignore'), 'out/')
  writeFileSync(join(project, '.idea', 'misc.xml'), '<x/>', 'utf8')
  writeFileSync(join(project, 'node_modules', 'x', 'index.js'), '')
  writeFileSync(join(project, 'photo.jpg'), 'x')
  writeFileSync(join(project, 'notes.pdf'), 'x')

  const r = await folderOtherFiles(folderId, 'Collections')
  assert.equal(r.other, 8, 'java, class and iml files; hidden files and folders and node_modules are skipped')
  assert.deepEqual(r.extensions, ['.java', '.class', '.iml'])
  assert.equal(r.optional, 1, 'the picture, skipped by folder scans by default')
  assert.equal(r.partial, false)

  setSettings({ scanOptionalTypes: ['image'] })
  assert.equal((await folderOtherFiles(folderId, 'Collections')).optional, 0, 'pictures are scanned once turned on')
  assert.equal((await folderOtherFiles(folderId, 'Collections/src')).other, 4, 'a subfolder')
})

test('an empty folder, and paths outside the library folder', async () => {
  mkdirSync(join(lib, 'Empty'))
  assert.deepEqual(await folderOtherFiles(folderId, 'Empty'), { other: 0, extensions: [], optional: 0, partial: false })
  await assert.rejects(folderOtherFiles(folderId, '..'), /This folder is not part of your library\./)
  await assert.rejects(folderOtherFiles(folderId, '../../Windows'), /not part of your library/)
})
