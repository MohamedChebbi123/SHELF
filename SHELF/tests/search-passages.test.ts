import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { searchPassages } from '../electron/main/services/search'
import { addHighlight, queryHighlights, removeHighlight } from '../electron/main/services/annotations'
import { highlightLink, passageLink, resolveReaderLink } from '../electron/main/services/readerLinks'
import { highlightsToMarkdown } from '../electron/main/services/exportNotes'
import { shelfLinkToken } from '../shared/readerLinks'
import { findAll, normalizeQuery, passageMatch } from '../src/lib/textMatch'
import { convertCsv } from '../electron/main/formats/sheet'

let userData: string
before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-passages-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})
after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

function addDocument(name: string, pages: string[]): number {
  const path = join(userData, name)
  writeFileSync(path, pages.join('\n'))
  const db = getDb()
  const id = Number(db.prepare("INSERT INTO documents (path, name, type, added_at) VALUES (?, ?, 'txt', 1)").run(path, name).lastInsertRowid)
  const insert = db.prepare('INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, ?, ?, ?)')
  pages.forEach((text, i) => insert.run(id, i + 1, text, i === 0 ? 'text' : 'ocr'))
  return id
}

test('passages paginate individual occurrences in reading order with context, even on the same page', () => {
  const page = Array.from({ length: 12 }, (_, i) => `Station ${i + 1} has a red lighthouse and a garden.`).join('\n')
  const id = addDocument('stations.txt', [page, 'The lighthouse is still visible.'])
  addDocument('unrelated.txt', ['One other lighthouse.'])
  const first = searchPassages(id, '"red lighthouse"', 0)
  assert.equal(first.passages.length, 10)
  assert.equal(first.nextOffset, 10)
  const last = searchPassages(id, '"red lighthouse"', first.nextOffset!)
  assert.equal(last.nextOffset, null)
  assert.deepEqual(last.passages.map((p) => p.page), [1, 1])
  assert.match(last.passages[0].before, /Station 11 has a $/)
  const matches = findAll(page, normalizeQuery(last.passages[0].text))
  assert.equal(passageMatch(page, matches, last.passages[0]), 10)
  assert.equal(searchPassages(id, 'lighthouse', 10).passages.at(-1)?.ocr, true)
  assert.deepEqual(searchPassages(id, 'author:Smith', 0).passages, [])
})

test('a highlight link is included in the export and falls back to its passage after deletion', async () => {
  const id = addDocument('before.txt', ['A blue door at the lighthouse.'])
  const highlight = addHighlight({ documentId: id, page: 1, location: '{}', text: 'blue door', color: 'yellow' })
  const linked = highlightLink(highlight)
  assert.equal(highlightLink(highlight), linked)
  const passages = searchPassages(id, '"blue door"', 0)
  const passage = passages.passages[0]
  const linkedPassage = passageLink(id, passage)
  assert.ok(shelfLinkToken(linkedPassage))
  assert.equal(shelfLinkToken(linkedPassage + '?extra=1'), null)
  assert.equal(shelfLinkToken(linkedPassage.replace('open/', 'open/../')), null)

  const md = highlightsToMarkdown(
    [{ id, name: 'before.txt', title: null, type: 'txt' }],
    queryHighlights({ documentId: id }),
    [],
    { links: new Map([[highlight.id, linked]]) }
  )
  assert.ok(md.includes(`[Open in Shelf](${linked})`))

  const newPath = join(userData, 'after.txt')
  renameSync(join(userData, 'before.txt'), newPath)
  getDb().prepare('UPDATE documents SET name = ?, path = ? WHERE id = ?').run('after.txt', newPath, id)
  assert.deepEqual(await resolveReaderLink(linked), { documentId: id, highlightId: highlight.id })
  assert.equal((await resolveReaderLink(linkedPassage)).passage?.text, 'blue door')

  removeHighlight(highlight.id)
  const destination = await resolveReaderLink(linked)
  assert.equal(destination.highlightMissing, true)
  assert.equal(destination.passage?.text, 'blue door')
  getDb().prepare('DELETE FROM documents WHERE id = ?').run(id)
  await assert.rejects(resolveReaderLink(linked), /not available/)
})

test('a long table can render the matching rows while ordinary opens keep the first rows', async () => {
  const csv = Buffer.from(['Name,Value', ...Array.from({ length: 6200 }, (_, i) => i === 5500 ? 'lighthouse,9' : `station${i},0`)].join('\n'))
  const normal = await convertCsv(csv)
  assert.doesNotMatch(normal.html, /<td>lighthouse<\/td>/)
  const indexed = normal.pages[0]
  const target = await convertCsv(csv, { page: 1, position: indexed.indexOf('lighthouse') / indexed.length })
  assert.match(target.html, /<td>lighthouse<\/td>/)
  assert.match(target.html, /data-match-position/)
  assert.deepEqual(target.pages, normal.pages)
})
