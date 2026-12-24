// The CSS rules for Word documents laid out as pages: what a document's styles may keep, and how selectors are
// confined to the reader's container.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeDeclaration, scopeSelectors, splitSelectors } from '../src/lib/docxStyle'

test('ordinary document styles are kept', () => {
  for (const [p, v] of [
    ['color', '#1f3864'],
    ['font-family', '"Calibri", sans-serif'],
    ['text-align', 'justify'],
    ['border-bottom', '0.5pt solid black'],
    ['background-color', 'rgb(217, 226, 243)'],
    ['position', 'absolute'],
    ['content', 'counter(docx-num-1-0, decimal) "."'],
    ['--docx-accent1-color', '#4472c4'],
    ['background', 'url("data:image/png;base64,iVBORw0KGgo=")']
  ]) assert.ok(safeDeclaration(p, v), `${p}: ${v}`)
})

test('declarations that load resources, run code or escape the page are dropped', () => {
  for (const [p, v] of [
    ['background', 'url(https://example.com/track.png)'],
    ['background', 'url("shelf://thumb/1")'],
    ['background', 'url(data:image/png;base64,AAAA) , url(file:///etc/passwd)'],
    ['background', 'url(data:text/html,<script>)'],
    ['background-image', 'image-set("a.png" 1x)'],
    ['width', 'expression(alert(1))'],
    ['--x', 'url(//evil.example/x)'],
    ['position', 'fixed'],
    ['position', 'sticky'],
    ['behavior', 'url(x.htc)'],
    ['-moz-binding', 'url(x.xml#y)'],
    ['color', 'javascript:alert(1)']
  ]) assert.equal(safeDeclaration(p, v), false, `${p}: ${v}`)
})

test('selector lists split only at top-level commas', () => {
  assert.deepEqual(splitSelectors('p.a, span:is(.b, .c), [title="x,y"] td'), ['p.a', 'span:is(.b, .c)', '[title="x,y"] td'])
})

test('every selector is confined to the container', () => {
  assert.equal(scopeSelectors('.docx-wrapper > section.docx, p.docx_heading1 span', '.shelf-docx'), '.shelf-docx .docx-wrapper > section.docx, .shelf-docx p.docx_heading1 span')
  // Selectors aimed at the page itself are left out, wherever they appear.
  assert.equal(scopeSelectors(':root', '.shelf-docx'), '')
  assert.equal(scopeSelectors('body p, html > div, p.ok', '.shelf-docx'), '.shelf-docx p.ok')
  assert.equal(scopeSelectors('p:not(body) span, .a > body', '.shelf-docx'), '')
  assert.equal(scopeSelectors('*', '.shelf-docx'), '.shelf-docx *')
  // A class that only starts like the page element is not the page element.
  assert.equal(scopeSelectors('html-like', '.shelf-docx'), '.shelf-docx html-like')
})
