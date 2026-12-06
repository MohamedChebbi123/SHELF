// Kindle books: a small MOBI 6 book is built here byte by byte (Palm database, PalmDOC and MOBI headers, EXTH
// metadata, one text record, two pictures), then read back. DRM-locked and foreign files are refused with a sentence.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { checkKindle, convertMobi } from '../electron/main/formats/mobi'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n >>> 0)
  return b
}
const exthRecord = (type: number, value: Buffer): Buffer => Buffer.concat([u32(type), u32(value.length + 8), value])

function mobiBook(opts: { encryption?: number } = {}): Uint8Array {
  const text = Buffer.from(
    '<html><head><guide></guide></head><body><h1>Chapter One</h1><p>It was a bright cold day in April.</p>' +
      '<p><img recindex="00001"></p><mbp:pagebreak/><h2>Chapter Two</h2><p>Un café crème, s’il vous plaît.</p></body></html>',
    'utf8'
  )
  const exthRecords = [
    exthRecord(100, Buffer.from('Ada Lovelace', 'utf8')),
    exthRecord(100, Buffer.from('Charles Babbage', 'utf8')),
    exthRecord(101, Buffer.from('Analytical Press', 'utf8')),
    exthRecord(103, Buffer.from('<p>Notes on the <b>engine</b>.</p>', 'utf8')),
    exthRecord(106, Buffer.from('1843-09-01', 'utf8')),
    exthRecord(503, Buffer.from('Notes on the Engine', 'utf8')),
    exthRecord(524, Buffer.from('en', 'utf8')),
    exthRecord(201, u32(1)) // cover: the second picture
  ]
  let exth = Buffer.concat([Buffer.from('EXTH'), u32(0), u32(exthRecords.length), ...exthRecords])
  exth = Buffer.concat([exth, Buffer.alloc((4 - (exth.length % 4)) % 4)])
  exth.writeUInt32BE(exth.length, 4)

  const mobiLength = 248
  const title = Buffer.from('NOTES_ENGINE', 'utf8')
  const record0 = Buffer.alloc(16 + mobiLength + exth.length + title.length + 2)
  record0.writeUInt16BE(1, 0) // no compression
  record0.writeUInt32BE(text.length, 4)
  record0.writeUInt16BE(1, 8) // one text record
  record0.writeUInt16BE(4096, 10)
  record0.writeUInt16BE(opts.encryption ?? 0, 12)
  record0.write('MOBI', 16, 'latin1')
  record0.writeUInt32BE(mobiLength, 20)
  record0.writeUInt32BE(2, 24) // a book
  record0.writeUInt32BE(65001, 28) // UTF-8
  record0.writeUInt32BE(42, 32)
  record0.writeUInt32BE(6, 36) // MOBI 6
  record0.writeUInt32BE(16 + mobiLength + exth.length, 84)
  record0.writeUInt32BE(title.length, 88)
  record0.writeUInt8(9, 95) // English
  record0.writeUInt32BE(2, 108) // pictures start at record 2
  record0.writeUInt32BE(0xffffffff, 112)
  record0.writeUInt32BE(0x40, 128) // has EXTH
  record0.writeUInt32BE(0, 240) // no trailing entries
  record0.writeUInt32BE(0xffffffff, 244) // no index
  exth.copy(record0, 16 + mobiLength)
  title.copy(record0, 16 + mobiLength + exth.length)

  const cover = Buffer.from(PNG)
  const records = [record0, text, PNG, cover]
  const header = Buffer.alloc(78 + records.length * 8 + 2)
  header.write('Notes_on_the_Engine', 0, 'latin1')
  header.write('BOOKMOBI', 60, 'latin1')
  header.writeUInt16BE(records.length, 76)
  let offset = header.length
  records.forEach((r, i) => {
    header.writeUInt32BE(offset, 78 + i * 8)
    header.writeUInt32BE(i * 2, 78 + i * 8 + 4)
    offset += r.length
  })
  return new Uint8Array(Buffer.concat([header, ...records]))
}

test('.mobi, .azw3 and .azw files are Kindle books', () => {
  assert.equal(docTypeFor('Book.mobi'), 'mobi')
  assert.equal(docTypeFor('Book.AZW3'), 'mobi')
  assert.equal(docTypeFor('Book.azw'), 'mobi')
})

test('the Palm database header tells books, locked books and other files apart', () => {
  assert.equal(checkKindle(mobiBook()), 'ok')
  assert.equal(checkKindle(mobiBook({ encryption: 2 })), 'drm')
  assert.equal(checkKindle(new TextEncoder().encode('%PDF-1.7 '.repeat(20))), 'invalid')
  assert.equal(checkKindle(new Uint8Array(10)), 'invalid')
})

test('a MOBI book shows its chapters, pictures and metadata', async () => {
  const before = (await readdir(tmpdir())).filter((n) => n.startsWith('shelf-mobi-')).length
  const c = await convertMobi(mobiBook())
  assert.match(c.html, /<h1>Chapter One<\/h1><p>It was a bright cold day in April\.<\/p>/)
  assert.match(c.html, /<img src="data:image\/png;base64,iVBOR[^"]+">/, 'pictures are inlined, not paths on disk')
  assert.ok(!/[A-Z]:\\|\/tmp\//.test(c.html), 'no temporary path leaks into the page')
  assert.match(c.html, /<h2>Chapter Two<\/h2><p>Un café crème, s’il vous plaît\.<\/p>/)
  assert.ok(c.pages[0].includes('bright cold day') && c.pages[0].includes('café crème'))
  assert.equal(c.title, 'Notes on the Engine')
  assert.equal(c.author, 'Ada Lovelace, Charles Babbage')
  assert.equal(c.publisher, 'Analytical Press')
  assert.equal(c.year, '1843')
  assert.equal(c.language, 'en')
  assert.equal(c.description, 'Notes on the engine.')
  assert.deepEqual(Buffer.from(c.cover!), PNG)
  const after = (await readdir(tmpdir())).filter((n) => n.startsWith('shelf-mobi-')).length
  assert.equal(after, before, 'the temporary picture folder is removed')
})

test('locked and foreign files are refused with a sentence', async () => {
  await assert.rejects(
    convertMobi(mobiBook({ encryption: 2 })),
    (e: Error) => e instanceof FormatError && e.message === 'This Kindle book is protected by DRM and cannot be opened. Shelf only opens Kindle books without DRM.'
  )
  await assert.rejects(convertMobi(new TextEncoder().encode('not a book')), /This file is not a valid Kindle book \(\.mobi or \.azw3\)\./)
})
