// OCR queue: one job at a time, no duplicate jobs, cancelling keeps recognized pages, jobs resume after a restart.
// The OCR worker (pdf.js + tesseract.js) is replaced by a fake that "recognizes" pages on a timer.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { cancelOcr, resumeOcrJobs, setOcrWorkerFactory, shutdownOcr, startOcr, type OcrWorker } from '../electron/main/services/ocr'
import { getOcrJob } from '../electron/main/services/ocrJobs'
import type { OcrStart } from '../electron/main/ocr/protocol'

let userData: string
let running = 0
let maxRunning = 0
const started: { docId: string; pages: number[]; source: OcrStart['source'] }[] = []
/** ms per page; the test can slow it down to cancel mid-job. */
let pageMs = 5

class FakeOcrWorker extends EventEmitter implements OcrWorker {
  private stopped = false
  postMessage(m: OcrStart): void {
    running++
    maxRunning = Math.max(maxRunning, running)
    started.push({ docId: m.path, pages: [...m.pages], source: m.source })
    let i = 0
    const next = (): void => {
      if (this.stopped) return
      if (i >= m.pages.length) {
        this.emit('message', { type: 'done' })
        return
      }
      const page = m.pages[i++]
      this.emit('message', { type: 'page', page, text: `ocr text ${page}`, confidence: 90 })
      setTimeout(next, pageMs)
    }
    setTimeout(next, pageMs)
  }
  terminate(): Promise<number> {
    if (!this.stopped) {
      this.stopped = true
      running--
      setImmediate(() => this.emit('exit', 1))
    }
    return Promise.resolve(1)
  }
}

function scannedPdf(name: string, pages: number, nativeTextPages: number[] = []): number {
  const path = join(userData, name)
  writeFileSync(path, '%PDF-1.4')
  const id = Number(
    getDb()
      .prepare(
        "INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status, page_count) VALUES (?, '', ?, 'pdf', 8, 1, 1, 'empty', ?)"
      )
      .run(path, name, pages).lastInsertRowid
  )
  for (const p of nativeTextPages) getDb().prepare("INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, ?, 'native', 'text')").run(id, p)
  return id
}

const ocrPages = (id: number): number[] =>
  getDb().prepare("SELECT page FROM doc_pages WHERE doc_id = ? AND source = 'ocr' ORDER BY page").pluck().all(id) as number[]

async function until(check: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
const status = (id: number): string | undefined => getOcrJob(id)?.status

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-ocr-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
  // The language file only has to exist; the fake worker never reads it.
  mkdirSync(join(userData, 'tessdata'), { recursive: true })
  writeFileSync(join(userData, 'tessdata', 'eng.traineddata.gz'), 'x')
  setOcrWorkerFactory(() => new FakeOcrWorker())
})

after(() => {
  shutdownOcr() // as on quit: no progress event may touch the database after it is closed
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

test('jobs run one at a time and only pages without text are recognized', async () => {
  maxRunning = 0
  const a = scannedPdf('a.pdf', 4, [2])
  const b = scannedPdf('b.pdf', 3)
  const c = scannedPdf('c.pdf', 2)
  for (const id of [a, b, c]) startOcr(id, 'eng')
  await until(() => [a, b, c].every((id) => status(id) === 'done'))
  assert.equal(maxRunning, 1, 'never two OCR workers at once')
  assert.deepEqual(ocrPages(a), [1, 3, 4], 'page 2 has native text')
  assert.deepEqual(ocrPages(b), [1, 2, 3])
  assert.deepEqual(getOcrJob(a), { ...getOcrJob(a)!, pagesTotal: 3, pagesDone: 3, error: null })
})

test('starting OCR again on a queued or running document does not add a second job', async () => {
  const d = scannedPdf('d.pdf', 3)
  const before = started.length
  startOcr(d, 'eng')
  const again = startOcr(d, 'eng')
  assert.equal(again.documentId, d)
  assert.ok(['queued', 'running'].includes(again.status))
  await until(() => status(d) === 'done')
  assert.equal(started.length - before, 1, 'one worker run for the document')
  // Done and complete: starting again recognizes nothing.
  assert.equal(startOcr(d, 'eng').status, 'done')
  assert.equal(started.length - before, 1)
})

test('cancelling keeps the recognized pages, and starting again does only the rest', async () => {
  pageMs = 40
  const e = scannedPdf('e.pdf', 6)
  startOcr(e, 'eng')
  await until(() => ocrPages(e).length >= 2)
  cancelOcr(e)
  await until(() => status(e) === 'cancelled')
  await new Promise((r) => setTimeout(r, 100)) // the stopped worker sends nothing more
  const kept = ocrPages(e)
  assert.ok(kept.length >= 2 && kept.length < 6, `kept ${kept.join(',')}`)
  pageMs = 5
  startOcr(e, 'eng')
  await until(() => status(e) === 'done')
  assert.deepEqual(started.at(-1)!.pages, [1, 2, 3, 4, 5, 6].filter((p) => !kept.includes(p)))
  assert.deepEqual(ocrPages(e), [1, 2, 3, 4, 5, 6])
})

test('a queued document can be cancelled before it starts', async () => {
  pageMs = 30
  const f = scannedPdf('f.pdf', 3)
  const g = scannedPdf('g.pdf', 3)
  startOcr(f, 'eng')
  startOcr(g, 'eng')
  assert.equal(status(g), 'queued')
  cancelOcr(g)
  await until(() => status(f) === 'done')
  pageMs = 5
  assert.equal(status(g), 'cancelled')
  assert.deepEqual(ocrPages(g), [])
})

test('jobs left queued or running when Shelf closed resume with the remaining pages', async () => {
  const h = scannedPdf('h.pdf', 4)
  // As left by a quit in the middle of the job: two pages recognized, status still "running".
  getDb().prepare("INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, 1, 'x', 'ocr'), (?, 2, 'y', 'ocr')").run(h, h)
  getDb()
    .prepare("INSERT INTO ocr_jobs (document_id, status, language, pages_total, pages_done, file_mtime, created_at, updated_at) VALUES (?, 'running', 'eng', 4, 2, 1, 1, 1)")
    .run(h)
  resumeOcrJobs()
  await until(() => status(h) === 'done')
  assert.deepEqual(started.at(-1)!.pages, [3, 4])
  assert.deepEqual(ocrPages(h), [1, 2, 3, 4])
})

test('pictures can be recognized too (every page of a multi-page TIFF); other types are refused', async () => {
  const pic = scannedPdf('scan.tif', 2)
  getDb().prepare("UPDATE documents SET type = 'image' WHERE id = ?").run(pic)
  startOcr(pic, 'eng')
  await until(() => status(pic) === 'done')
  assert.deepEqual(started.at(-1), { docId: join(userData, 'scan.tif'), pages: [1, 2], source: 'image' })
  assert.deepEqual(ocrPages(pic), [1, 2])
  assert.equal(started.find((s) => s.docId.endsWith('a.pdf'))?.source, 'pdf')

  const comic = scannedPdf('book.cbz', 3)
  getDb().prepare("UPDATE documents SET type = 'cbz' WHERE id = ?").run(comic)
  assert.throws(() => startOcr(comic, 'eng'), /^Error: Text recognition is available for PDF documents and pictures only\.$/)
})
