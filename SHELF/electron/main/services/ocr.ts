// Optional, user-started OCR for scanned PDFs and pictures. One job at a time in a dedicated worker thread.
// Recognized text is stored in doc_pages (source = 'ocr') and therefore indexed by FTS5 automatically.
import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Worker } from 'node:worker_threads'
import { getDb } from '../db/database'
import { broadcast, notifyChanged } from '../events'
import { pdfjsDataDir } from '../paths'
import { getOcrJob, getOcrRow, updateOcrJob, upsertOcrJob } from './ocrJobs'
import type { OcrMessage, OcrStart } from '../ocr/protocol'
import type { OcrJob, OcrLanguage } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

/** Language packs shipped with Shelf (tessdata 4.0 "best_int", from the @tesseract.js-data packages). */
const BUNDLED: Record<string, string> = { eng: 'English', fra: 'French', ara: 'Arabic' }
const NAMES: Record<string, string> = {
  ...BUNDLED,
  deu: 'German',
  spa: 'Spanish',
  ita: 'Italian',
  por: 'Portuguese',
  nld: 'Dutch',
  tur: 'Turkish',
  rus: 'Russian',
  chi_sim: 'Chinese (Simplified)',
  jpn: 'Japanese'
}

function tessdataDir(): string {
  const dir = join(app.getPath('userData'), 'tessdata')
  mkdirSync(dir, { recursive: true })
  return dir
}

function bundledFile(code: string): string {
  return join(app.getAppPath(), 'node_modules', '@tesseract.js-data', code, '4.0.0_best_int', `${code}.traineddata.gz`)
}

export function listLanguages(): OcrLanguage[] {
  const installed = readdirSync(tessdataDir())
    .map((f) => /^([a-z_]+)\.traineddata\.gz$/.exec(f)?.[1])
    .filter((c): c is string => Boolean(c) && !(c! in BUNDLED))
  return [
    ...Object.entries(BUNDLED)
      .filter(([code]) => existsSync(bundledFile(code)))
      .map(([code, name]) => ({ code, name, bundled: true })),
    ...installed.map((code) => ({ code, name: NAMES[code] ?? code, bundled: false }))
  ]
}

/** Copies a user-chosen .traineddata(.gz) file into Shelf's language folder (never downloaded). */
export function installLanguage(file: string): OcrLanguage {
  const m = /^([a-z_]{3,12})\.traineddata(\.gz)?$/i.exec(basename(file))
  if (!m) throw new Error(tx('Choose a Tesseract language file named like "deu.traineddata" or "deu.traineddata.gz".'))
  const code = m[1].toLowerCase()
  // Real language files are 1–50 MB; refuse anything absurd before reading it into memory.
  if (statSync(file).size > 200 * 1024 * 1024) throw new Error(tx('This file is too large to be a Tesseract language file.'))
  const data = readFileSync(file)
  const gz = data[0] === 0x1f && data[1] === 0x8b ? data : gzipSync(data)
  if (gz.length < 10_000) throw new Error(tx('This language file looks incomplete.'))
  writeFileSync(join(tessdataDir(), `${code}.traineddata.gz`), gz)
  return { code, name: NAMES[code] ?? code, bundled: code in BUNDLED }
}

/** Ensures every requested language file is present in the local language folder used by the OCR worker. */
function prepareLanguages(language: string): string {
  const dir = tessdataDir()
  for (const code of language.split('+')) {
    const target = join(dir, `${code}.traineddata.gz`)
    if (existsSync(target)) continue
    if (code in BUNDLED && existsSync(bundledFile(code))) copyFileSync(bundledFile(code), target)
    else throw new Error(tx('The OCR language “{code}” is not installed. Add it in Settings → Text recognition (OCR).', { code }))
  }
  return dir
}

/* ---------------------------------------------------------------- jobs */

/** What the OCR queue needs from its worker thread (a fake one in tests). */
export interface OcrWorker {
  on(event: 'message', listener: (m: OcrMessage) => void): unknown
  on(event: 'error', listener: (e: Error) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  postMessage(m: OcrStart): void
  terminate(): Promise<number>
}

let createWorker = (): OcrWorker => new Worker(join(__dirname, 'ocr.js')) as unknown as OcrWorker

/** Tests only: replaces the OCR worker thread (tesseract.js) with a fake. */
export function setOcrWorkerFactory(factory: () => OcrWorker): void {
  createWorker = factory
}

let current: { docId: number; worker: OcrWorker; cancelled: boolean } | null = null
let shuttingDown = false
const queue: number[] = []
let emitTimer: NodeJS.Timeout | null = null

function emit(job: OcrJob | null, immediate = false): void {
  if (!job) return
  if (immediate) {
    broadcast('ocr:progress', job)
    return
  }
  if (emitTimer) return
  emitTimer = setTimeout(() => {
    emitTimer = null
    if (shuttingDown) return // the database may already be closed
    const latest = getOcrJob(job.documentId)
    if (latest) broadcast('ocr:progress', latest)
  }, 250)
}

/** Pages without native text that have not been recognized yet. */
function pagesToRecognize(docId: number, pageCount: number): { todo: number[]; total: number; done: number } {
  const rows = getDb().prepare('SELECT page, source FROM doc_pages WHERE doc_id = ?').all(docId) as { page: number; source: string }[]
  const native = new Set(rows.filter((r) => r.source === 'text').map((r) => r.page))
  const ocr = new Set(rows.filter((r) => r.source === 'ocr').map((r) => r.page))
  const todo: number[] = []
  let total = 0
  for (let p = 1; p <= pageCount; p++) {
    if (native.has(p)) continue
    total++
    if (!ocr.has(p)) todo.push(p)
  }
  return { todo, total, done: total - todo.length }
}

export function startOcr(docId: number, language: string): OcrJob {
  const doc = getDb().prepare('SELECT type, page_count, missing, modified_at, index_status FROM documents WHERE id = ?').get(docId) as
    | { type: string; page_count: number | null; missing: number; modified_at: number; index_status: string }
    | undefined
  if (!doc) throw new Error(tx('Document not found.'))
  if (doc.type !== 'pdf' && doc.type !== 'image') throw new Error(tx('Text recognition is available for PDF documents and pictures only.'))
  if (doc.missing) throw new Error(tx('This file is unavailable.'))
  if (!doc.page_count || doc.index_status === 'pending') throw new Error(tx('Wait until the document has been indexed, then try again.'))
  prepareLanguages(language) // fail early when a language is missing

  const existing = getOcrJob(docId)
  if (existing && (existing.status === 'queued' || existing.status === 'running')) return existing // no duplicate jobs

  const { todo, total, done } = pagesToRecognize(docId, doc.page_count)
  if (!todo.length) {
    const job = upsertOcrJob(docId, { status: 'done', language, pages_total: total, pages_done: done, file_mtime: doc.modified_at })
    emit(job, true)
    return job
  }
  const job = upsertOcrJob(docId, { status: 'queued', language, pages_total: total, pages_done: done, file_mtime: doc.modified_at })
  queue.push(docId)
  emit(job, true)
  void pump()
  return job
}

export function cancelOcr(docId: number): void {
  const qi = queue.indexOf(docId)
  if (qi !== -1) queue.splice(qi, 1)
  if (current?.docId === docId) {
    current.cancelled = true
    void current.worker.terminate()
  }
  const job = getOcrJob(docId)
  if (job && (job.status === 'queued' || job.status === 'running')) emit(updateOcrJob(docId, { status: 'cancelled', error: null }), true)
}

async function pump(): Promise<void> {
  if (current || !queue.length) return
  const docId = queue.shift()!
  const row = getOcrRow(docId)
  const doc = getDb().prepare('SELECT path, type, page_count, missing FROM documents WHERE id = ?').get(docId) as
    | { path: string; type: string; page_count: number; missing: number }
    | undefined
  if (!row || !doc || doc.missing || row.status !== 'queued') return pump()
  const { todo } = pagesToRecognize(docId, doc.page_count)
  let langPath: string
  try {
    langPath = prepareLanguages(row.language)
  } catch (e) {
    emit(updateOcrJob(docId, { status: 'failed', error: (e as Error).message }), true)
    return pump()
  }

  const worker = createWorker()
  const me = { docId, worker, cancelled: false }
  current = me
  emit(updateOcrJob(docId, { status: 'running', error: null }), true)
  const db = getDb()
  const drop = db.prepare("DELETE FROM doc_pages WHERE doc_id = ? AND page = ? AND source = 'ocr'")
  const ins = db.prepare("INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, ?, ?, 'ocr')")

  await new Promise<void>((resolveRun) => {
    let finished = false
    const finish = (patch: Parameters<typeof updateOcrJob>[1]): void => {
      if (finished) return
      finished = true
      if (shuttingDown) return resolveRun() // the database may already be closed; the job stays resumable
      emit(updateOcrJob(docId, patch), true)
      notifyChanged(['documents'])
      resolveRun()
    }
    worker.on('message', (m: OcrMessage) => {
      if (m.type === 'page') {
        // Store every processed page (even blank ones) so resumed jobs skip it.
        const still = db.prepare('SELECT 1 FROM documents WHERE id = ?').get(docId)
        if (!still) return
        db.transaction(() => {
          drop.run(docId, m.page)
          ins.run(docId, m.page, m.text)
        })()
        const job = getOcrRow(docId)
        if (job) {
          updateOcrJob(docId, { pages_done: Math.min(job.pages_total, job.pages_done + 1) })
          emit(getOcrJob(docId))
        }
        notifyChanged(['documents'])
      } else if (m.type === 'done') {
        finish({ status: 'done', error: null })
        void worker.terminate()
      } else if (m.type === 'error') {
        finish({ status: 'failed', error: m.message })
        void worker.terminate()
      }
    })
    worker.on("error", (e: Error) => finish({ status: "failed", error: tx('The OCR engine stopped unexpectedly ({error}).', { error: e.message }) }))
    worker.on('exit', () => {
      if (me.cancelled) finish({ status: 'cancelled', error: null })
      else finish({ status: 'failed', error: tx('The OCR engine stopped unexpectedly.') })
    })
    const start: OcrStart = { type: 'start', source: doc.type === 'image' ? 'image' : 'pdf', path: doc.path, pages: todo, language: row.language, langPath, pdfjsDir: pdfjsDataDir() }
    worker.postMessage(start)
  })
  if (current === me) current = null
  void pump()
}

/** Resume jobs that were queued or running when Shelf last closed (recognized pages are kept). */
export function resumeOcrJobs(): void {
  const rows = getDb().prepare("SELECT document_id FROM ocr_jobs WHERE status IN ('queued', 'running') ORDER BY updated_at").all() as {
    document_id: number
  }[]
  for (const r of rows) {
    updateOcrJob(r.document_id, { status: 'queued' })
    if (!queue.includes(r.document_id)) queue.push(r.document_id)
  }
  void pump()
}

/** On quit: stop the worker but leave the job 'running' so it resumes next time. */
export function shutdownOcr(): void {
  shuttingDown = true
  queue.length = 0
  if (emitTimer) clearTimeout(emitTimer)
  emitTimer = null
  if (current) {
    current.cancelled = true
    void current.worker.terminate()
  }
}

export function ocrPageTexts(docId: number): Array<{ page: number; text: string }> {
  return getDb().prepare("SELECT page, content AS text FROM doc_pages WHERE doc_id = ? AND source = 'ocr' ORDER BY page").all(docId) as Array<{
    page: number
    text: string
  }>
}
