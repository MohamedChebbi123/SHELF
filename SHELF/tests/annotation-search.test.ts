import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import Database from 'better-sqlite3'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { MIGRATIONS } from '../electron/main/db/migrations'
import { addHighlight, addNote, removeHighlight, removeNote, updateHighlight, updateNote } from '../electron/main/services/annotations'
import { search } from '../electron/main/services/search'

let root: string
before(() => {
  root = mkdtempSync(join(tmpdir(), 'shelf-annotation-search-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => root
  const old = new Database(join(root, 'shelf.db'))
  for (const migration of MIGRATIONS.slice(0, 10)) old.exec(migration)
  old.pragma('user_version = 10')
  old.exec(`
    INSERT INTO folders(id, path, name, added_at) VALUES (1, '/archive', 'Archive', 1);
    INSERT INTO documents(id, folder_id, path, name, type, added_at) VALUES
      (1, 1, '/archive/report.pdf', 'Report.pdf', 'pdf', 1),
      (2, NULL, '/memo.md', 'Memo.md', 'md', 1);
    INSERT INTO tags(id, name, color) VALUES (1, 'Research', '#000000');
    INSERT INTO document_tags(document_id, tag_id) VALUES (1, 1);
    INSERT INTO doc_pages(doc_id, page, content) VALUES (1, 1, 'A coastal report');
    INSERT INTO document_notes(id, document_id, body, created_at, updated_at)
      VALUES (1, 1, 'Résumé of the coastal observations', 1, 1);
    INSERT INTO highlights(id, document_id, page, location, text, color, note, created_at, updated_at)
      VALUES (1, 1, 1, '{}', 'coastal observation', 'yellow', 'Check the coastal source', 1, 1);
  `)
  old.close()
  openDatabase()
})
after(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

test('migration backfills annotations and All includes each matching source independently', () => {
  const result = search({ q: 'coastal', scope: 'all' })
  assert.deepEqual(result.hits.map((hit) => hit.document.id), [1])
  assert.deepEqual(result.annotations?.map((hit) => [hit.kind, hit.id]), [['note', 1], ['highlight', 1]])
  assert.match(result.annotations?.[1].snippet ?? '', /coastal/)
  assert.match(result.annotations?.[1].commentSnippet ?? '', /coastal/)
  assert.equal(search({ q: 'RESUME', scope: 'annotations' }).annotations?.[0].id, 1)
  assert.equal(search({ q: 'coastal' }).annotations, undefined)
  assert.equal(search({ q: 'coastal', scope: 'annotations', folderId: 0 }).annotations?.length, 0)
  assert.equal(search({ q: 'coastal', scope: 'annotations', folderId: 1, tagIds: [1], types: ['pdf'] }).annotations?.length, 2)
  assert.equal(search({ q: 'coastal', scope: 'annotations', tagIds: [1, 2] }).annotations?.length, 0)
})

test('edits, deletes and document removal update the annotation index', () => {
  const note = addNote(2, 'First glacier')
  const highlight = addHighlight({ documentId: 2, page: null, location: '{}', text: 'A valley', color: 'yellow', note: 'First glacier' })
  const query = (q: string) => search({ q, scope: 'annotations' }).annotations ?? []
  assert.equal(query('"First glacier"').length, 2)
  updateNote(note.id, 'Second glacier')
  updateHighlight(highlight.id, { note: 'Third glacier' })
  assert.equal(query('"First glacier"').length, 0)
  assert.equal(query('"Second glacier"')[0].id, note.id)
  assert.equal(query('"Third glacier"')[0].snippet, null)
  removeNote(note.id)
  removeHighlight(highlight.id)
  assert.equal(query('glacier').length, 0)
  addNote(2, 'Orphan test')
  getDb().prepare('DELETE FROM documents WHERE id = ?').run(2)
  assert.equal(query('Orphan').length, 0)
  assert.equal(getDb().prepare("SELECT count(*) FROM fts_document_notes WHERE fts_document_notes MATCH 'orphan'").pluck().get(), 0)
})
