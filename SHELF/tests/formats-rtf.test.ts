// RTF: Shelf's own parser, against the kinds of files WordPad, Word and TextEdit write.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { convertRtf, rtfToHtml } from '../electron/main/formats/rtf'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const rtf = (s: string): Uint8Array => Buffer.from(s, 'latin1')
const PNG_HEX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('hex')

test('.rtf files are RTF documents', () => {
  assert.equal(docTypeFor('Lettre.RTF'), 'rtf')
})

test('a WordPad-style file: code page, accents, Unicode, styles, headings and metadata', async () => {
  const src = String.raw`{\rtf1\ansi\ansicpg1252\deff0\nouicompat{\fonttbl{\f0\fnil\fcharset0 Calibri;}{\f1\fnil\fcharset204 Times;}}
{\colortbl ;\red255\green0\blue0;}
{\stylesheet{\s0 Normal;}{\s1\b\fs32 heading 1;}{\s2 Titre 2;}}
{\info{\title Mon document}{\author Marie Curie}{\doccomm Notes de labo.}}
{\*\generator Riched20 10.0.19041}\viewkind4\uc1
\pard\s1\f0\fs32 Introduction\par
\pard\s0 Caf\'e9 cr\'e8me, \b gras\b0 , \i italique\i0 , \ul soulign\'e9\ulnone , H\sub 2\nosupersub O, x\super 2\nosupersub .\par
\pard\outlinelevel1 Second level\par
\pard Unicode: \u8364?\u-3913? \f1\'c4\'e0\f0  end\line next line\tab tab\par
\pard \ldblquote quoted\rdblquote  \emdash  done\~!\par
}`
  const c = await convertRtf(rtf(src))
  assert.equal(c.title, 'Mon document')
  assert.equal(c.author, 'Marie Curie')
  assert.equal(c.description, 'Notes de labo.')
  assert.match(c.html, /^<h1>Introduction<\/h1>/)
  assert.match(c.html, /<p>Café crème, <strong>gras<\/strong>, <em>italique<\/em>, <u>souligné<\/u>, H<sub>2<\/sub>O, x<sup>2<\/sup>\.<\/p>/)
  assert.match(c.html, /<h2>Second level<\/h2>/)
  assert.match(c.html, /Unicode: €\uF0B7 Да end<br>next line tab/)
  assert.match(c.html, /“quoted” — done\u00a0!/)
  assert.ok(!/Calibri|Riched20|Normal|red255/.test(c.html), 'tables of fonts, colours and styles are not text')
  assert.equal(c.pages[0].split('\n')[0], 'Introduction')
})

test('tables, pictures, footnotes, fields and skipped destinations', () => {
  const src = String.raw`{\rtf1\ansi
\trowd\cellx1000\cellx2000\pard\intbl A1\cell B1\cell\row
\trowd\cellx1000\cellx2000\pard\intbl A2\cell B2\par line 2\cell\row
\pard After the table{\super\chftn}{\footnote\pard\plain{\super\chftn} The note.}\par
{\*\shppict{\pict\pngblip\picw1\pich1 ` + PNG_HEX + String.raw`}}{\nonshppict{\pict\wmetafile8 0102}}\par
{\field{\*\fldinst HYPERLINK "https://example.org"}{\fldrslt link text}}\par
{\header Page header}{\*\unknowndest secret}{\pict\emfblip 0102030405060708090a0b0c0d0e0f}\par
Bin: {\pict\pngblip\bin4 }}}}}end\par
}`
  const { html, warnings } = rtfToHtml(src)
  assert.match(html, /^<table><tr><td>A1<\/td><td>B1<\/td><\/tr><tr><td>A2<\/td><td>B2<br>line 2<\/td><\/tr><\/table>/)
  assert.match(html, /<p>After the table\[1\]<\/p>/)
  assert.match(html, /<p><img src="data:image\/png;base64,iVBORw0KGgo[^"]+" alt=""><\/p>/)
  assert.equal(html.match(/<img/g)?.length, 1, 'the WMF fallback copy is skipped')
  assert.match(html, /<p>link text<\/p>/)
  assert.ok(!/Page header|secret|HYPERLINK/.test(html))
  assert.match(html, /Bin: end/, '\\bin data is skipped without breaking the groups')
  assert.match(html, /<hr><ol><li>The note\.<\/li><\/ol>$/)
  assert.deepEqual(warnings, ['A picture in a format the reader cannot show was skipped.'])
})

test('anything that is not RTF is refused with a sentence', async () => {
  await assert.rejects(convertRtf(rtf('Hello')), (e: Error) => e instanceof FormatError && e.message === 'This file is not a valid RTF document.')
})
