import { createCanvas } from '@napi-rs/canvas'
import { Worker } from 'node:worker_threads'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { writePdfFixtures } from './ocr-benchmark-fixtures.mjs'

const dir = mkdtempSync(join(tmpdir(), 'shelf-ocr-bench-'))
const langPath = join(dir, 'tessdata')
mkdirSync(langPath)
for (const code of ['eng', 'fra', 'ara']) {
  const destination = join(langPath, code + '.traineddata.gz')
  const candidate = process.env.SHELF_OCR_MODEL_DIR && join(process.env.SHELF_OCR_MODEL_DIR, code + '.traineddata')
  if (candidate && existsSync(candidate)) writeFileSync(destination, gzipSync(readFileSync(candidate)))
  else copyFileSync(resolve('node_modules', '@tesseract.js-data', code, '4.0.0_best_int', code + '.traineddata.gz'), destination)
}
const cases = [
  ['english', 'eng', 'The quick brown fox jumps over the lazy dog.', {}],
  ['french', 'fra', 'Une élève étudie à la bibliothèque française.', {}],
  ['arabic', 'ara', 'تقرأ الطالبة كتابا في المكتبة', { rtl: true }],
  ['latin-mixed', 'eng+fra', 'Reading notes from the library. Une élève étudie à la bibliothèque.', {}],
  ['mixed-rtl', 'ara+eng', 'Shelf 2026 مكتبة رقمية', { rtl: true }],
  ['low-resolution', 'eng', 'Please return this book before Friday.', { small: true }],
  ['upside-down', 'eng', 'Please return this book before Friday.', { rotate: Math.PI }],
  ['skewed', 'eng', 'Please return this book before Friday.', { rotate: 0.08 }],
  ['inverted', 'eng', 'Please return this book before Friday.', { invert: true }],
  ['noisy', 'eng', 'Please return this book before Friday.', { noise: true }],
  ['two-columns', 'eng', 'First column. Second column.', { columns: true }],
  ['table', 'eng', 'Item Units North 12 South 18', { table: true }],
  ['blank', 'eng', '', {}]
]
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(a[i] !== b[j])))
    row = next
  }
  return row[b.length]
}
function clean(s) { return s.normalize('NFC').replace(/\s+/g, ' ').trim() }
const rows = []
for (const [id, language, expected, options] of cases) {
  const canvas = createCanvas(options.small ? 410 : 1250, options.small ? 140 : 460)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = options.invert ? '#101010' : '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(options.rotate ?? 0)
  ctx.font = (options.small ? '13px' : '32px') + ' Arial'
  ctx.textAlign = 'center'
  ctx.direction = options.rtl ? 'rtl' : 'ltr'
  ctx.fillStyle = options.invert ? '#fff' : '#111'
  if (options.columns) {
    ctx.fillText('First column.', -320, 0)
    ctx.fillText('Second column.', 320, 0)
  } else if (options.table) {
    for (const [i, row] of [['Item', 'Units'], ['North', '12'], ['South', '18']].entries()) {
      const y = i * 53 - 55
      ctx.fillText(row[0], -110, y)
      ctx.fillText(row[1], 110, y)
      ctx.strokeRect(-220, y - 34, 220, 53)
      ctx.strokeRect(0, y - 34, 220, 53)
    }
  } else ctx.fillText(expected, 0, 0)
  ctx.restore()
  if (options.noise) {
    ctx.fillStyle = '#aaa'
    for (let i = 0; i < 3500; i++) ctx.fillRect((i * 71) % canvas.width, (i * 47) % canvas.height, 1, 1)
  }
  const path = join(dir, id + '.png')
  writeFileSync(path, await canvas.encode('png'))
  const t = performance.now()
  let peak = process.memoryUsage().rss
  const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss) }, 25)
  const worker = new Worker(resolve(process.argv[2] ?? 'out/main/ocr.js'))
  const state = await new Promise((done) => {
    let page
    const timer = setTimeout(() => done({ status: 'timeout' }), 90000)
    const end = (value) => { clearTimeout(timer); done(value) }
    worker.on('message', (m) => {
      if (m.type === 'page') page = m
      if (m.type === 'error') end({ status: 'error', page })
      if (m.type === 'done') end({ status: page?.status ?? 'done', page })
    })
    worker.on('error', () => end({ status: 'crash', page }))
    worker.on('exit', () => end({ status: 'exit', page }))
    worker.postMessage({ type: 'start', source: 'image', path, pages: [1], language, langPath, pdfjsDir: '', quality: 'balanced' })
  })
  await worker.terminate()
  clearInterval(sampler)
  const actual = clean(state.page?.text ?? '')
  const chars = [...clean(expected)]
  const words = clean(expected).split(' ').filter(Boolean)
  const cer = distance(chars, [...actual]) / Math.max(1, chars.length)
  const wer = distance(words, actual.split(' ').filter(Boolean)) / Math.max(1, words.length)
  rows.push({ id, status: state.status, cer: +cer.toFixed(3), wer: +wer.toFixed(3), ms: Math.round(performance.now() - t), rssMiB: Math.round(peak / 1048576) })
}

const fixtures = await writePdfFixtures(dir)
const legacy = process.argv.includes('--legacy')
const pdfRows = []
for (const [name, path, pages] of [['mixed', fixtures.mixed, legacy ? [2, 4] : [1, 2, 3, 4]],
  ['large', fixtures.mixed, Array.from({ length: fixtures.pageCount - 4 }, (_, i) => i + 5)], ['corrupt', fixtures.corrupt, [1]]]) {
  const start = performance.now()
  let peak = process.memoryUsage().rss
  const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss) }, 25)
  const worker = new Worker(resolve(process.argv[2] ?? 'out/main/ocr.js'))
  const pagesSeen = []
  const status = await new Promise((done) => {
    const timer = setTimeout(() => done('timeout'), 90000)
    const end = (value) => { clearTimeout(timer); done(value) }
    worker.on('message', (m) => {
      if (m.type === 'page') pagesSeen.push({ page: m.page, status: m.status ?? (m.text.trim() ? 'completed' : 'blank'),
        recognizedTarget: /coastal survey confirms the lighthouse/i.test(m.text), boxes: m.layout?.words.length })
      if (m.type === 'error') end('error')
      if (m.type === 'done') end('done')
    })
    worker.on('error', () => end('crash'))
    worker.on('exit', () => end('exit'))
    worker.postMessage({ type: 'start', source: 'pdf', path, pages, language: 'eng', langPath, pdfjsDir: resolve('node_modules/pdfjs-dist') })
  })
  await worker.terminate()
  clearInterval(sampler)
  pdfRows.push({ name, status, pages: pagesSeen, ms: Math.round(performance.now() - start), rssMiB: Math.round(peak / 1048576) })
}
console.log(JSON.stringify({ images: rows, pdfs: pdfRows }, null, 2))
