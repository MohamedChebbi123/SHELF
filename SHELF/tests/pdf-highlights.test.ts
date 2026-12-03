// PDF highlights that span pages (0.8.0): one stored highlight, split into per-page parts for display.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anchorParts, parseAnchor } from '../src/components/reader/pdfAnchors'
import { pdfHighlightLastPage, type PdfAnchor } from '../shared/types'
import { highlightsToMarkdown } from '../electron/main/services/exportNotes'

const PART = (page: number, start: number, end: number, n: number) => ({ page, start, end, prefix: '', suffix: '', n })

test('a highlight over three pages splits back into the text of each page', () => {
  const pages = ['end of the first page', 'the whole second page', 'start of the third']
  const text = pages.join(' ')
  const anchor: PdfAnchor = { start: 10, end: 31, prefix: '', suffix: '', parts: [PART(4, 10, 31, 21), PART(5, 0, 21, 21), PART(6, 0, 18, 18)] }
  const parts = anchorParts(parseAnchor(JSON.stringify(anchor))!, 4, text)
  assert.deepEqual(
    parts.map((p) => [p.page, p.text, p.anchor.start, p.anchor.end]),
    [
      [4, pages[0], 10, 31],
      [5, pages[1], 0, 21],
      [6, pages[2], 0, 18]
    ]
  )
  assert.ok(parts.every((p) => !('parts' in p.anchor) && !('n' in p.anchor) && !('page' in p.anchor)), 'each part is a plain one-page anchor')
})

test('a one-page highlight is a single part, unchanged', () => {
  const anchor: PdfAnchor = { start: 3, end: 8, prefix: 'ab', suffix: 'cd' }
  assert.deepEqual(anchorParts(anchor, 2, 'hello'), [{ page: 2, anchor, text: 'hello' }])
  assert.equal(pdfHighlightLastPage(JSON.stringify(anchor)), null)
})

test('the page range of a highlight is shown in lists and exports', () => {
  const location = JSON.stringify({ start: 0, end: 3, prefix: '', suffix: '', parts: [PART(7, 0, 3, 3), PART(8, 0, 3, 3)] })
  assert.equal(pdfHighlightLastPage(location), 8)
  assert.equal(pdfHighlightLastPage('not json'), null)
  const md = highlightsToMarkdown(
    [{ id: 1, name: 'paper.pdf', title: null, type: 'pdf' }],
    [
      {
        id: 1,
        documentId: 1,
        page: 7,
        location,
        text: 'abc def',
        color: 'yellow',
        note: '',
        createdAt: 1,
        updatedAt: 1,
        docName: 'paper.pdf',
        docTitle: null,
        docType: 'pdf',
        docMissing: false
      }
    ],
    []
  )
  assert.match(md, /Pages 7–8/)
})
