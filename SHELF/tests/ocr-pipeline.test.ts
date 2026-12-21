import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { needsRecognition } from '../electron/main/ocr/analyzer'
import { isBlank, rotatedImage } from '../electron/main/ocr/preprocess'
import { recognitionScore, renderScale } from '../electron/main/ocr/quality'
import { supplementaryText } from '../electron/main/services/ocrResults'
import { readTsv } from '../electron/main/ocr/engine'

test('the page decision recognizes scanned content above selectable text, without reprocessing ordinary pages', () => {
  const base = { characters: 8, textCoverage: 0.01, imageCoverage: 0, invalidRatio: 0 }
  assert.equal(needsRecognition(base), false)
  assert.equal(needsRecognition({ ...base, imageCoverage: 0.87 }), true)
  assert.equal(needsRecognition({ ...base, characters: 0 }), true)
  assert.equal(needsRecognition({ ...base, invalidRatio: 0.5 }), true)
  assert.equal(needsRecognition({ ...base, characters: 2000, textCoverage: 0.75, imageCoverage: 0.3 }), false)
})

test('blank detection and OCR coordinates are independent of orientation and output scale', () => {
  const canvas = createCanvas(200, 100)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'
  context.fillRect(0, 0, 200, 100)
  assert.equal(isBlank(canvas), true)
  context.fillStyle = 'black'
  context.fillRect(10, 10, 20, 20)
  assert.equal(isBlank(canvas), false)
  const rotate = rotatedImage(canvas, 90)
  assert.deepEqual(rotate.normalize({ text: 'x', confidence: 90, x: 70, y: 10, w: 20, h: 20 }),
    { text: 'x', confidence: 90, x: 0.05, y: 0.1, w: 0.09999999999999999, h: 0.19999999999999998 })
  const scale = renderScale(8000, 100, 2, 4_000_000)
  assert.ok(8000 * scale <= 4400)
})

test('OCR search supplements existing native text and quality scoring penalizes invalid glyphs', () => {
  assert.equal(supplementaryText('Page 3\nRésumé of scanned content\nPage 3', 'PAGE 3'), 'Résumé of scanned content')
  assert.ok(recognitionScore('Une bibliothèque', 85, 'fra') > recognitionScore('abc ������', 88, 'fra'))
})

test('TSV geometry preserves recognition order and derives line confidence from its words', () => {
  const rows = [
    '4\t1\t1\t1\t1\t0\t10\t20\t150\t16\t-1\t',
    '5\t1\t1\t1\t1\t1\t100\t20\t60\t16\t88\tأهلا',
    '5\t1\t1\t1\t1\t2\t10\t20\t70\t16\t92\tوسهلا'
  ].join('\n')
  const result = readTsv(rows)
  assert.deepEqual(result.words.map((word) => word.text), ['أهلا', 'وسهلا'])
  assert.equal(result.lines[0].text, 'أهلا وسهلا')
  assert.equal(result.lines[0].confidence, 90)
})
