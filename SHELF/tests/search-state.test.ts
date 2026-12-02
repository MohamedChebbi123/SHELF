// Which documents search can find: the thumbnail badge (searchState) and the "Not searchable" filter must agree.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { queryDocuments } from '../electron/main/services/documents'
import { searchState, type IndexStatus } from '../shared/types'

let userData: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-userdata-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

function addDoc(name: string, status: IndexStatus, pages: Array<'text' | 'ocr'> = []): number {
  const db = getDb()
  const id = Number(
    db
      .prepare("INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status) VALUES (?, '', ?, 'pdf', 1, 1, 1, ?)")
      .run(join(userData, name), name, status).lastInsertRowid
  )
  pages.forEach((source, i) =>
    db.prepare('INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, ?, ?, ?)').run(id, i + 1, `page ${i + 1}`, source)
  )
  return id
}

test('badge state and "Not searchable" filter agree for every index status', () => {
  addDoc('a-indexed.pdf', 'indexed', ['text'])
  addDoc('b-scanned.pdf', 'empty')
  addDoc('c-scanned-ocr.pdf', 'empty', ['ocr'])
  addDoc('d-pending.pdf', 'pending')
  addDoc('e-failed.pdf', 'failed')
  addDoc('f-skipped.pdf', 'skipped')

  const all = queryDocuments({ nav: 'all', sort: 'name-asc' })
  assert.deepEqual(
    all.map((d) => [d.name, d.ocrText, searchState(d)]),
    [
      ['a-indexed.pdf', false, 'searchable'],
      ['b-scanned.pdf', false, 'no-text'],
      ['c-scanned-ocr.pdf', true, 'searchable'],
      ['d-pending.pdf', false, 'pending'],
      ['e-failed.pdf', false, 'failed'],
      ['f-skipped.pdf', false, 'no-text']
    ]
  )

  const unsearchable = queryDocuments({ nav: 'all', sort: 'name-asc', unsearchableOnly: true }).map((d) => d.name)
  assert.deepEqual(
    unsearchable,
    all.filter((d) => searchState(d) !== 'searchable').map((d) => d.name)
  )
})
