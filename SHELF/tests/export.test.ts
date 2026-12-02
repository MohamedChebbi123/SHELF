// Markdown export of highlights and notes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { highlightsToMarkdown, safeFileName, type ExportDocument } from '../electron/main/services/exportNotes'
import type { DocumentNote, HighlightWithDoc } from '../shared/types'

const day = Date.UTC(2026, 11, 2, 12)

const docs: ExportDocument[] = [
  { id: 1, name: 'physics.pdf', title: 'Physics 101', type: 'pdf', author: 'A. Author' },
  { id: 2, name: 'novel.epub', title: null, type: 'epub' },
  { id: 3, name: 'empty.pdf', title: null, type: 'pdf' }
]

const h = (id: number, documentId: number, page: number | null, text: string, extra: Partial<HighlightWithDoc> = {}): HighlightWithDoc => ({
  id,
  documentId,
  page,
  location: '{}',
  text,
  color: 'yellow',
  note: '',
  createdAt: day + id,
  updatedAt: day + id,
  docName: docs.find((d) => d.id === documentId)!.name,
  docTitle: docs.find((d) => d.id === documentId)!.title,
  docType: docs.find((d) => d.id === documentId)!.type,
  docMissing: false,
  ...extra
})

test('highlights are grouped by document, in reading order, with notes and page or chapter', () => {
  const highlights = [
    h(1, 1, 12, 'Later page'),
    h(2, 1, 2, 'Earlier page\nsecond line', { color: 'pink', note: 'Remember this' }),
    h(3, 2, 4, 'A sentence from the novel')
  ]
  const notes: DocumentNote[] = [{ id: 1, documentId: 1, body: 'Chapter summary', createdAt: day, updatedAt: day }]
  const md = highlightsToMarkdown(docs, highlights, notes, { exportedAt: day })

  assert.match(md, /^# Highlights and notes\n/)
  assert.match(md, /Exported from Shelf on 2026-12-02 · 3 highlights, 1 note/)
  assert.match(md, /## Physics 101\n\n_by A\. Author · physics\.pdf_/)
  assert.match(md, /## novel\n/) // no title: file name without extension
  assert.ok(md.indexOf('Earlier page') < md.indexOf('Later page'), 'reading order inside a document')
  assert.match(md, /> Earlier page\n> second line/)
  assert.match(md, /<sub>Page 2 · Pink · 2026-12-02<\/sub>\n\n\*\*Note:\*\* Remember this/)
  assert.match(md, /<sub>Chapter 4 · Yellow/)
  assert.match(md, /### Notes\n\nChapter summary/)
  assert.ok(!md.includes('empty.pdf'), 'documents with nothing to export are left out')
})

test('file names are safe on every system', () => {
  assert.equal(safeFileName('Physics: chapter 1/2 — "notes"?'), 'Physics chapter 1 2 — notes')
  assert.equal(safeFileName('...'), 'Highlights')
  assert.equal(safeFileName('Report. '), 'Report')
})
