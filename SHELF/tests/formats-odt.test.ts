// OpenDocument text: headings, paragraphs with styles, lists, tables, links, notes, pictures and metadata.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { convertOdt } from '../electron/main/formats/odt'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function odt(body: string, meta = '', mimetype = 'application/vnd.oasis.opendocument.text'): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file('mimetype', mimetype)
  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0">
<office:automatic-styles>
  <style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
  <style:style style:name="T2" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
</office:automatic-styles>
<office:body><office:text>${body}</office:text></office:body></office:document-content>`
  )
  if (meta) zip.file('meta.xml', meta)
  zip.file('Pictures/p.png', PNG)
  zip.file('Thumbnails/thumbnail.png', PNG)
  return zip.generateAsync({ type: 'uint8array' })
}

test('.odt files are OpenDocument texts', () => {
  assert.equal(docTypeFor('Rapport.ODT'), 'odt')
})

test('an OpenDocument text becomes HTML with its structure and styles', async () => {
  const c = await convertOdt(
    await odt(
      `<text:h text:outline-level="2">Chapter<text:s text:c="2"/>one</text:h>
       <text:p>Plain, <text:span text:style-name="T1">bold</text:span> and <text:span text:style-name="T2">italic</text:span><text:tab/>text<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>A note.</text:p></text:note-body></text:note>.</text:p>
       <text:list><text:list-item><text:p>first</text:p></text:list-item><text:list-item><text:p>second</text:p></text:list-item></text:list>
       <table:table><table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>wide</text:p></table:table-cell><table:covered-table-cell/></table:table-row></table:table>
       <text:p><text:a xlink:href="https://example.org">a link</text:a> <text:a xlink:href="javascript:evil()">not a link</text:a></text:p>
       <text:p><draw:frame><draw:image xlink:href="Pictures/p.png"/><svg:title>A dot</svg:title></draw:frame></text:p>
       <office:annotation><text:p>hidden comment</text:p></office:annotation>`,
      `<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0">
        <office:meta><dc:title>The Report</dc:title><meta:initial-creator>Ada Lovelace</meta:initial-creator><dc:creator>Editor</dc:creator>
        <dc:language>en-GB</dc:language><dc:description>About engines.</dc:description></office:meta></office:document-meta>`
    )
  )
  assert.match(c.html, /<h2>Chapter {2}one<\/h2>/)
  assert.match(c.html, /<strong>bold<\/strong> and <em>italic<\/em> text<sup>1<\/sup>\./)
  assert.match(c.html, /<ul><li><p>first<\/p>\n<\/li><li><p>second<\/p>\n<\/li><\/ul>/)
  assert.match(c.html, /<td colspan="2"><p>wide<\/p>\n<\/td><\/tr>/)
  assert.match(c.html, /<a href="https:\/\/example.org">a link<\/a> not a link/)
  assert.match(c.html, /<img src="data:image\/png;base64,[^"]+" alt="A dot">/)
  assert.match(c.html, /<hr><ol><li><p>A note.<\/p>\n<\/li><\/ol>$/, 'notes at the end')
  assert.ok(!c.html.includes('hidden comment'))
  assert.equal(c.title, 'The Report')
  assert.equal(c.author, 'Ada Lovelace', 'the original author, not the last editor')
  assert.equal(c.language, 'en-GB')
  assert.equal(c.description, 'About engines.')
  assert.ok(c.cover && c.cover.length === PNG.length, 'the file’s own thumbnail')
  assert.ok(c.pages[0].startsWith('Chapter one\nPlain, bold and italic text1.\nfirst\nsecond\nwide\na link not a link'), c.pages[0])
})

test('without metadata the first line is the title; other files are refused with a sentence', async () => {
  const c = await convertOdt(await odt('<text:p>Shopping list</text:p><text:p>Milk</text:p>'))
  assert.equal(c.title, 'Shopping list')
  await assert.rejects(convertOdt(new TextEncoder().encode('not a zip')), (e: Error) => e instanceof FormatError && /\.$/.test(e.message))
  await assert.rejects(
    convertOdt(await odt('<text:p>x</text:p>', '', 'application/vnd.oasis.opendocument.spreadsheet')),
    /This is not an OpenDocument text file\./
  )
})
