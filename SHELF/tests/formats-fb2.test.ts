// FictionBook: the declared encoding, metadata, sections as headings, poems, epigraphs, notes, pictures and cover.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertFb2, decodeXml } from '../electron/main/formats/fb2'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const PNG64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const book = (body: string, encoding = 'utf-8'): string => `<?xml version="1.0" encoding="${encoding}"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description>
  <title-info>
    <genre>prose_classic</genre>
    <author><first-name>Лев</first-name><middle-name>Николаевич</middle-name><last-name>Толстой</last-name></author>
    <book-title>Война и мир</book-title>
    <annotation><p>Роман-эпопея.</p><p>Том первый.</p></annotation>
    <date value="1869-01-01">1869</date>
    <coverpage><image l:href="#cover.png"/></coverpage>
    <lang>ru</lang>
  </title-info>
  <publish-info><publisher>Художественная литература</publisher><year>1978</year></publish-info>
</description>
<body>
  <title><p>Война и мир</p></title>
  <epigraph><p>Всё смешалось.</p><text-author>Автор</text-author></epigraph>
  <section id="ch1">
    <title><p>Часть первая</p><empty-line/><p>I</p></title>
    <p>— Eh bien, mon prince<a l:href="#n1" type="note">1</a>. <emphasis>Gênes</emphasis> et <strong>Lucques</strong>.</p>
    <empty-line/>
    <poem><stanza><v>Line one,</v><v>line two.</v></stanza><text-author>Poet</text-author></poem>
    <section><title><p>Nested</p></title><subtitle>* * *</subtitle><p>Deep text <a l:href="https://example.org">link</a> <a l:href="javascript:x()">bad</a>.</p></section>
    <image l:href="#pic.png"/>
    <table><tr><th>A</th><td>B</td></tr></table>
  </section>
  ${body}
</body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>Ну, князь.</p></section></body>
<binary id="cover.png" content-type="image/png">${PNG64}</binary>
<binary id="pic.png" content-type="image/png">
${PNG64.slice(0, 40)}
${PNG64.slice(40)}
</binary>
</FictionBook>`

test('.fb2 files are FictionBook books', () => {
  assert.equal(docTypeFor('voina.FB2'), 'fb2')
})

test('the encoding in the XML declaration is used', () => {
  const cp1251 = new Uint8Array([...Buffer.from('<?xml version="1.0" encoding="windows-1251"?><a>', 'latin1'), 0xcc, 0xe8, 0xf0, ...Buffer.from('</a>')])
  assert.equal(decodeXml(cp1251), '<?xml version="1.0" encoding="windows-1251"?><a>Мир</a>')
  assert.equal(decodeXml(Buffer.from('\uFEFF<a>é</a>')), '<a>é</a>')
  assert.equal(decodeXml(Buffer.from('<?xml version="1.0" encoding="no-such"?><a>é</a>')), '<?xml version="1.0" encoding="no-such"?><a>é</a>')
})

test('a FictionBook becomes HTML with its structure, notes and pictures', async () => {
  const c = await convertFb2(Buffer.from(book('')))
  assert.equal(c.title, 'Война и мир')
  assert.equal(c.author, 'Лев Николаевич Толстой')
  assert.equal(c.language, 'ru')
  assert.equal(c.publisher, 'Художественная литература')
  assert.equal(c.year, '1978')
  assert.equal(c.description, 'Роман-эпопея.\nТом первый.')
  assert.deepEqual(c.cover, Buffer.from(PNG64, 'base64'))
  assert.match(c.html, /^<p><img src="data:image\/png;base64,iVBOR[^"]+" alt=""><\/p>\n<h1>Война и мир<\/h1>/, 'cover first, then the book title')
  assert.match(c.html, /<blockquote><p>Всё смешалось\.<\/p>\n<p><em>Автор<\/em><\/p><\/blockquote>/)
  assert.match(c.html, /<section id="ch1">\n<h2>Часть первая<br>I<\/h2>/)
  assert.match(c.html, /mon prince<a href="#n1"><sup>1<\/sup><\/a>\. <em>Gênes<\/em> et <strong>Lucques<\/strong>/)
  assert.match(c.html, /<div class="poem"><p>Line one,<br>line two\.<\/p><p><em>Poet<\/em><\/p><\/div>/)
  assert.match(c.html, /<h3>Nested<\/h3>\n<h4>\* \* \*<\/h4>/)
  assert.match(c.html, /<a href="https:\/\/example.org">link<\/a> bad\./)
  assert.equal(c.html.match(/<img /g)?.length, 2, 'cover and the picture in the text (whitespace in base64 removed)')
  assert.ok(c.html.includes(`base64,${PNG64}"`))
  assert.match(c.html, /<table><tr><th>A<\/th><td>B<\/td><\/tr><\/table>/)
  assert.match(c.html, /<hr>\n<section id="n1">\n<h3>1<\/h3>\n<p>Ну, князь\.<\/p>/, 'notes after the main text, with their id for the links')
  assert.ok(c.pages[0].startsWith('Война и мир\nВсё смешалось.\nАвтор\nЧасть первая\nI\n'), c.pages[0].slice(0, 80))
})

test('a windows-1251 book is read correctly; other XML is refused', async () => {
  const xml = book('', 'windows-1251')
  const bytes = Buffer.from(new TextEncoder().encode(xml).length ? encode1251(xml) : [])
  const c = await convertFb2(bytes)
  assert.equal(c.title, 'Война и мир')
  await assert.rejects(convertFb2(Buffer.from('<?xml version="1.0"?><html/>')), (e: Error) => e instanceof FormatError && e.message === 'This file is not a valid FictionBook (.fb2) book.')
})

/** Windows-1251 bytes for Cyrillic and ASCII text (enough for the sample). */
function encode1251(s: string): number[] {
  const out: number[] = []
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c < 0x80) out.push(c)
    else if (c >= 0x410 && c <= 0x44f) out.push(c - 0x410 + 0xc0)
    else if (c === 0x401) out.push(0xa8)
    else if (c === 0x451) out.push(0xb8)
    else if (c === 0x2014) out.push(0x97)
    else if (c === 0xea) out.push(0x3f) // "ê" has no windows-1251 byte: "?"
    else throw new Error(`no windows-1251 byte for ${ch}`)
  }
  return out
}
