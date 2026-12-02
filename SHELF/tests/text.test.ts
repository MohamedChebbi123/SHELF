// Plain-text decoding: Shelf must read UTF-8, UTF-16 and legacy Windows-1252 files without mojibake.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeText } from '../electron/main/services/text'

test('decodes UTF-8 with and without BOM', () => {
  assert.equal(decodeText(new TextEncoder().encode('Café crème — مكتبة')).text, 'Café crème — مكتبة')
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('été')])).text, 'été')
})

test('decodes UTF-16 LE/BE with BOM', () => {
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('naïve', 'utf16le')])
  assert.equal(decodeText(le).text, 'naïve')
  const be = Buffer.from('naïve', 'utf16le').swap16()
  assert.equal(decodeText(Buffer.concat([Buffer.from([0xfe, 0xff]), be])).text, 'naïve')
})

test('falls back to Windows-1252 for legacy files', () => {
  assert.equal(decodeText(Buffer.from('élève, cœur', 'latin1')).text.startsWith('élève'), true)
})
