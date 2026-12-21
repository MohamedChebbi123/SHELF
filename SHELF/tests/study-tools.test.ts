import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { queryDocuments } from '../electron/main/services/documents'
import { findDuplicates, listHiddenDuplicates, setDuplicatesHidden } from '../electron/main/services/duplicates'
import { search } from '../electron/main/services/search'
import { deleteStudySession, getStudySessions, saveStudySession } from '../electron/main/services/settings'
import type { SessionState } from '../shared/types'

test('study layouts persist and hidden duplicates remain restorable', async () => {
  const root = mkdtempSync(join(tmpdir(), 'shelf-study-'))
  const original = app.getPath
  app.getPath = () => root
  try {
    openDatabase()
    const add = (name: string, content: string) => {
      const file = join(root, name)
      writeFileSync(file, content)
      return Number(getDb().prepare("INSERT INTO documents(path, name, type, size, added_at) VALUES (?, ?, 'txt', ?, 1)")
        .run(file, name, Buffer.byteLength(content)).lastInsertRowid)
    }
    const a = add('copy-a.txt', 'midterm notes')
    const b = add('copy-b.txt', 'midterm notes')
    const other = add('different.txt', 'midterm tests')
    const layout: SessionState = {
      tabs: [{ id: 'a', docId: a, state: {} }, { id: 'b', docId: b, state: { page: 3 } }],
      activeTabId: 'b', split: { left: 'a', right: 'b', ratio: 0.4 }
    }
    const session = saveStudySession('Midterm', layout)
    closeDatabase()
    openDatabase()
    assert.deepEqual(getStudySessions(), [session])
    assert.deepEqual((await findDuplicates()).map((group) => group.map((file) => file.id)), [[a, b]])
    getDb().prepare('INSERT INTO doc_pages(doc_id, page, content) VALUES (?, 1, ?)').run(b, 'Unusual term')
    setDuplicatesHidden([b], true)
    assert.deepEqual(listHiddenDuplicates().map((file) => file.id), [b])
    assert.deepEqual(queryDocuments({ sort: 'added' }).map((doc) => doc.id).sort(), [a, other].sort())
    assert.equal(search({ q: 'Unusual' }).hits.length, 0)
    setDuplicatesHidden([b], false)
    assert.equal(search({ q: 'Unusual' }).hits[0]?.document.id, b)
    deleteStudySession(session.id)
    assert.deepEqual(getStudySessions(), [])
  } finally {
    closeDatabase()
    app.getPath = original
    rmSync(root, { recursive: true, force: true })
  }
})
