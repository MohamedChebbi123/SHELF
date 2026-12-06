// Saved web pages: body markup without scripts, metadata from <head>, character sets, text for search.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertHtml, decodeHtml, htmlToText } from '../electron/main/formats/html'
import { docTypeFor } from '../electron/main/services/library'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

test('.html, .htm and .xhtml files are web pages', () => {
  assert.equal(docTypeFor('Saved page.HTML'), 'html')
  assert.equal(docTypeFor('a.htm'), 'html')
  assert.equal(docTypeFor('a.xhtml'), 'html')
})

test('a saved page becomes its body markup, without scripts, styles or head', async () => {
  const c = await convertHtml(
    enc(`<!doctype html><html lang="fr-FR"><head><title>  Les Misérables — Wikipédia </title>
      <meta name="author" content="Victor Hugo"><meta name="description" content="Un roman &amp; plus">
      <link rel="stylesheet" href="x.css"><style>p{color:red}</style><script>alert(1)</script></head>
      <body><h1>Chapitre&nbsp;I</h1><p onclick="evil()">Monseigneur <b>Myriel</b></p><script>steal()</script>
      <img src="Page_files/a.png"><table><tr><td>A</td><td>B</td></tr></table><noscript>enable JS</noscript></body></html>`)
  )
  assert.equal(c.title, 'Les Misérables — Wikipédia')
  assert.equal(c.author, 'Victor Hugo')
  assert.equal(c.language, 'fr-FR')
  assert.equal(c.description, 'Un roman & plus')
  assert.equal(c.assets, true, 'relative pictures load through shelf://asset')
  assert.ok(c.html.includes('<h1>') && c.html.includes('Page_files/a.png'))
  assert.ok(!/script|steal|alert|<style|<link|enable JS|<title/i.test(c.html), c.html)
  assert.equal(c.pages.length, 1)
  assert.equal(c.pages[0], 'Chapitre I\nMonseigneur Myriel\nA B')
})

test('the declared character set is used, and a page without <body> still works', async () => {
  const latin1 = Buffer.from('<meta charset="iso-8859-1"><title>Caf\xe9</title><p>d\xe9j\xe0 vu</p>', 'latin1')
  assert.equal(decodeHtml(latin1), '<meta charset="iso-8859-1"><title>Café</title><p>déjà vu</p>')
  const c = await convertHtml(latin1)
  assert.equal(c.title, 'Café')
  assert.equal(c.pages[0], 'déjà vu')
  assert.equal(decodeHtml(enc('<meta charset="no-such-charset"><p>été</p>')), '<meta charset="no-such-charset"><p>été</p>')
})

test('htmlToText separates blocks and cells', async () => {
  assert.equal(await htmlToText('<ul><li>one</li><li>two</li></ul><p>a<br>b</p>'), 'one\ntwo\na\nb')
})
