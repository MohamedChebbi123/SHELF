// Optional, user-started OCR for scanned PDFs and pictures. One job at a time in a dedicated worker thread.
// Recognized text is stored in doc_pages (source = 'ocr') and therefore indexed by FTS5 automatically.
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { saveOcrPage } from './ocrResults'
import { prepareLanguages } from './ocrLanguages'
import { logOcr } from '../ocr/diagnostics'
import { getDb } from '../db/database'
import { broadcast, notifyChanged } from '../events'
import { pdfjsDataDir } from '../paths'
import { getOcrJob, getOcrRow, updateOcrJob, upsertOcrJob } from './ocrJobs'
import type { OcrMessage, OcrStart } from '../ocr/protocol'
import type { OcrBatchResult, OcrJob, OcrOptions, OcrPageState, OcrQueueEntry } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

export { installLanguage, listLanguages } from './ocrLanguages'

/* ---------------------------------------------------------------- jobs */

/** What the OCR queue needs from its worker thread (a fake one in tests). */
export interface OcrWorker {
  on(event: 'message', listener: (m: OcrMessage) => void): unknown
  on(event: 'error', listener: (e: Error) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  postMessage(m: OcrStart): void
  terminate(): Promise<number>
}

let createWorker = (): OcrWorker => new Worker(join(__dirname, 'ocr.js'), {
  resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 48 }
}) as unknown as OcrWorker

/** Tests only: replaces the OCR worker thread (tesseract.js) with a fake. */
export function setOcrWorkerFactory(factory: () => OcrWorker, deadlines?: { initialization: number; page: number }): void {
  createWorker = factory
  if (deadlines) ({ initialization: initializationMs, page: pageMs } = deadlines)
}

let initializationMs = 45_000
let pageMs = 120_000
let current: { docId: number; cancelled: boolean; stop: () => void } | null = null
let shuttingDown = false
const queue: number[] = []
let emitTimer: ReturnType<typeof setTimeout> | null = null

function emit(job: OcrJob | null, immediate = false): void {
  if (!job || shuttingDown) return
  if (immediate) {
    if (emitTimer) clearTimeout(emitTimer)
    emitTimer = null
    broadcast('ocr:progress', job)
    return
  }
  if (!emitTimer) emitTimer = setTimeout(() => {
    emitTimer = null
    if (shuttingDown) return
    const latest = getOcrJob(job.documentId)
    if (latest) broadcast('ocr:progress', latest)
  }, 250)
}

interface OcrDocument {
  path: string
  type: 'pdf' | 'image'
  page_count: number
  missing: number
  modified_at: number
  size: number
  index_status: string
}

const readDocument = (id: number): OcrDocument | undefined => getDb().prepare(
  'SELECT path, type, page_count, missing, modified_at, size, index_status FROM documents WHERE id = ?'
).get(id) as OcrDocument | undefined

const work = (id: number, all = false) => getDb().prepare(
  'SELECT page, state, crashes FROM ocr_pages WHERE document_id = ? AND (in_job = 1 OR ? = 1) ORDER BY page'
).all(id, Number(all)) as { page: number; state: OcrPageState; crashes: number }[]

function plan(id: number, doc: OcrDocument, options: OcrOptions, legacy = false): number[] {
  const rows = getDb().prepare('SELECT page, source FROM doc_pages WHERE doc_id = ?').all(id) as { page: number; source: string }[]
  const prior = new Map(work(id, true).map((r) => [r.page, r.state]))
  const recognized = new Set(rows.filter((r) => r.source === 'ocr').map((r) => r.page))
  const native = new Set(rows.filter((r) => r.source === 'text').map((r) => r.page))
  const pages: number[] = []
  const selected = options.pages ? new Set(options.pages) : null
  for (let page = options.from ?? 1; page <= Math.min(options.to ?? doc.page_count, doc.page_count); page++) {
    if (selected && !selected.has(page)) continue
    const state = prior.get(page)
    if (options.mode === 'retry') {
      if (state === 'failed' || state === 'low-confidence' || state === 'pending' || state === 'processing' || state === 'cancelled') pages.push(page)
    } else if (options.mode === 'force' || options.reprocess || (!recognized.has(page) &&
        (state !== 'skipped' && state !== 'blank') && !(legacy && native.has(page)))) pages.push(page)
  }
  return pages
}

function savePlan(id: number, pages: number[]): void {
  const db = getDb()
  db.prepare('UPDATE ocr_pages SET in_job = 0 WHERE document_id = ?').run(id)
  const add = db.prepare(`INSERT INTO ocr_pages(document_id, page, state, in_job) VALUES (?, ?, 'pending', 1)
    ON CONFLICT(document_id, page) DO UPDATE SET state = 'pending', in_job = 1, crashes = 0, error = NULL`)
  for (const page of pages) add.run(id, page)
}

export function startOcr(id: number, language: string, options: OcrOptions = {}): OcrJob {
  const doc = readDocument(id)
  if (!doc) throw new Error(tx('Document not found.'))
  if (doc.type !== 'pdf' && doc.type !== 'image') throw new Error(tx('Text recognition is available for PDF documents and pictures only.'))
  if (doc.missing) throw new Error(tx('This file is unavailable.'))
  if (!doc.page_count || doc.index_status === 'pending') throw new Error(tx('Wait until the document has been indexed, then try again.'))
  if ((options.from ?? 1) > doc.page_count || (options.to ?? doc.page_count) < (options.from ?? 1) ||
      options.pages?.some((page) => page > doc.page_count || page < 1)) throw new Error(tx('Choose a valid OCR page range.'))
  const existing = getOcrJob(id)
  if (existing?.status === 'queued' || existing?.status === 'running') return existing
  if (options.mode === 'resume' && existing?.status === 'cancelled' && getOcrRow(id)?.file_mtime === doc.modified_at) {
    getDb().prepare("UPDATE ocr_pages SET state = 'pending' WHERE document_id = ? AND in_job = 1 AND state = 'cancelled'").run(id)
    const resumed = updateOcrJob(id, { status: 'queued', error: null })!
    queue.push(id)
    emit(resumed, true)
    void pump()
    return resumed
  }
  prepareLanguages(language)
  const pages = plan(id, doc, options)
  if (!pages.length && existing) return existing
  const db = getDb()
  const job = db.transaction(() => {
    upsertOcrJob(id, { status: pages.length ? 'queued' : 'done', language, pages_total: pages.length, file_mtime: doc.modified_at })
    db.prepare('UPDATE ocr_jobs SET options = ? WHERE document_id = ?').run(JSON.stringify(options), id)
    savePlan(id, pages)
    return getOcrJob(id)!
  })()
  if (pages.length) queue.push(id)
  emit(job, true)
  void pump()
  return job
}

export function startBatch(ids: number[], language: string, options: OcrOptions): OcrBatchResult[] {
  prepareLanguages(language)
  return [...new Set(ids)].map((documentId): OcrBatchResult => {
    try {
      const existing = getOcrRow(documentId)
      if (existing?.status === 'running' || existing?.status === 'queued') return { documentId, status: 'active' }
      const job = startOcr(documentId, language, options)
      return { documentId, status: job.status === 'queued' || job.status === 'running' ? 'queued' : 'complete' }
    } catch (error) {
      return { documentId, status: 'skipped', error: (error as Error).message }
    }
  })
}

export function listOcrQueue(offset: number): { entries: OcrQueueEntry[]; more: boolean } {
  const limit = 50
  const rows = getDb().prepare(`SELECT j.document_id, COALESCE(NULLIF(d.user_title, ''), NULLIF(d.title, ''), d.name) AS name, d.missing
    FROM ocr_jobs j JOIN documents d ON d.id = j.document_id
    ORDER BY CASE j.status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
      CASE WHEN j.status = 'queued' THEN j.updated_at END, j.updated_at DESC, j.document_id DESC
    LIMIT ? OFFSET ?`).all(limit + 1, offset) as { document_id: number; name: string; missing: number }[]
  return { entries: rows.slice(0, limit).map((row) => ({ job: getOcrJob(row.document_id)!, name: row.name, missing: Boolean(row.missing) })), more: rows.length > limit }
}

export function retryOcr(id: number): OcrJob {
  const row = getOcrRow(id)
  if (!row) throw new Error(tx('Document not found.'))
  const options = JSON.parse(row.options) as OcrOptions
  return startOcr(id, row.language, { ...options, mode: row.status === 'cancelled' ? 'resume' : 'retry' })
}

export function cancelOcr(id: number): void {
  const position = queue.indexOf(id)
  if (position !== -1) queue.splice(position, 1)
  const job = getOcrJob(id)
  if (job?.status !== 'queued' && job?.status !== 'running') return
  if (current?.docId === id) {
    current.cancelled = true
    current.stop()
  }
  getDb().transaction(() => {
    getDb().prepare("UPDATE ocr_pages SET state = 'cancelled' WHERE document_id = ? AND in_job = 1 AND state IN ('pending', 'processing')").run(id)
    updateOcrJob(id, { status: 'cancelled', error: null })
  })()
  emit(getOcrJob(id), true)
}

function synchronizeProgress(id: number): void {
  const done = getDb().prepare("SELECT count(*) FROM ocr_pages WHERE document_id = ? AND in_job = 1 AND state NOT IN ('pending','processing','cancelled')").pluck().get(id) as number
  updateOcrJob(id, { pages_done: done })
}

async function pump(): Promise<void> {
  if (current || !queue.length || shuttingDown) return
  const id = queue.shift()!
  const row = getOcrRow(id)
  const doc = readDocument(id)
  if (!row || row.status !== 'queued') return pump()
  if (!doc || doc.missing || doc.modified_at !== row.file_mtime) {
    emit(updateOcrJob(id, { status: 'failed', error: 'The file changed during OCR. Refresh the library and try again.' }), true)
    return pump()
  }
  const db = getDb()
  const options = JSON.parse(row.options) as OcrOptions
  let langPath: string
  try {
    langPath = prepareLanguages(row.language)
  } catch (e) {
    logOcr({ event: 'missing-language', docId: id, language: row.language })
    emit(updateOcrJob(id, { status: 'failed', error: (e as Error).message }), true)
    return pump()
  }
  const run = { docId: id, cancelled: false, stop: () => {} }
  current = run
  emit(updateOcrJob(id, { status: 'running', error: null }), true)
  let initFailures = 0
  const valid = () => {
    const latest = readDocument(id)
    return latest && !latest.missing && latest.path === doc.path && latest.modified_at === row.file_mtime && latest.size === doc.size && getOcrRow(id)?.status === 'running'
  }

  try {
    while (!run.cancelled && !shuttingDown && valid()) {
      const pages = work(id).filter((p) => p.state === 'pending').map((p) => p.page)
      if (!pages.length) break
      const scheduled = new Set(pages)
      let worker: OcrWorker
      try {
        worker = createWorker()
      } catch {
        emit(updateOcrJob(id, { status: 'failed', error: 'The OCR engine stopped unexpectedly.' }), true)
        break
      }
      let activePage: number | undefined
      let ready = false
      const outcome = await new Promise<{ type: 'done' | 'stop' | 'crash' | 'fatal'; error?: string }>((resolve) => {
        let finished = false
        let timer: ReturnType<typeof setTimeout>
        const finish = (type: 'done' | 'stop' | 'crash' | 'fatal', error?: string) => {
          if (finished) return
          finished = true
          clearTimeout(timer)
          resolve({ type, error })
        }
        const watch = (ms: number, message: string) => {
          clearTimeout(timer)
          timer = setTimeout(() => finish('crash', message), ms)
        }
        watch(initializationMs, 'OCR initialization timed out. Check the language pack and retry.')
        run.stop = () => finish('stop')
        worker.on('message', (m) => {
          if (finished || run.cancelled || shuttingDown || !valid()) return finish('stop')
          if (m.type === 'ready') {
            ready = true
            watch(pageMs, 'OCR page processing timed out. Try a lower quality preset.')
          } else if (m.type === 'processing') {
            if (!scheduled.has(m.page)) return finish('crash')
            activePage = m.page
            db.prepare("UPDATE ocr_pages SET state = 'processing' WHERE document_id = ? AND page = ? AND state = 'pending'").run(id, m.page)
            watch(pageMs, 'OCR page processing timed out. Try a lower quality preset.')
          } else if (m.type === 'page') {
            if (!scheduled.delete(m.page)) return finish('crash')
            db.transaction(() => {
              saveOcrPage(id, row.file_mtime, m)
              synchronizeProgress(id)
            })()
            activePage = undefined
            watch(pageMs, 'OCR page processing timed out. Try a lower quality preset.')
            emit(getOcrJob(id))
            broadcast('ocr:page', { documentId: id, page: m.page })
            notifyChanged(['documents'])
          } else if (m.type === 'done') finish(work(id).some((p) => p.state === 'pending' || p.state === 'processing') ? 'crash' : 'done')
          else if (m.type === 'error') finish('fatal', m.message)
        })
        worker.on('error', () => finish('crash'))
        worker.on('exit', () => finish('crash'))
        try {
          worker.postMessage({ type: 'start', source: doc.type, path: doc.path, pages, language: row.language, options, langPath, pdfjsDir: pdfjsDataDir() })
        } catch {
          finish('crash')
        }
      })
      await worker.terminate().catch(() => undefined)
      if (run.cancelled || shuttingDown || !valid()) break
      if (outcome.type === 'done' || outcome.type === 'stop') break
      const error = outcome.error ?? 'The OCR engine stopped unexpectedly.'
      logOcr({ event: outcome.type, docId: id, page: activePage, error })
      if (outcome.type === 'fatal' || (!ready && activePage === undefined && ++initFailures > 1)) {
        db.prepare("UPDATE ocr_pages SET state = 'failed', error = ? WHERE document_id = ? AND in_job = 1 AND state IN ('pending','processing')").run(error, id)
        synchronizeProgress(id)
        emit(updateOcrJob(id, { status: 'failed', error }), true)
        break
      }
      if (ready || activePage !== undefined) {
        const page = activePage ?? work(id).find((p) => p.state === 'pending')?.page
        if (page !== undefined) db.prepare(`UPDATE ocr_pages SET crashes = crashes + 1, state = CASE WHEN crashes >= 1 THEN 'failed' ELSE 'pending' END,
          error = ? WHERE document_id = ? AND page = ?`).run(error, id, page)
        synchronizeProgress(id)
      }
    }
    if (!run.cancelled && !shuttingDown && getOcrRow(id)?.status === 'running') {
      const states = work(id)
      const stale = !valid()
      const failed = states.length > 0 && states.every((p) => p.state === 'failed')
      const error = stale ? 'The file changed during OCR. Refresh the library and try again.' : failed ? 'No text recognized on a nonblank page.' : null
      emit(updateOcrJob(id, { status: stale || failed ? 'failed' : 'done', error }), true)
      notifyChanged(['documents'])
    }
  } finally {
    if (current === run) current = null
    void pump()
  }
}

/** Resume durable work. A pre-upgrade job still uses its original scan-only page selection. */
export function resumeOcrJobs(): void {
  const db = getDb()
  const rows = db.prepare("SELECT document_id FROM ocr_jobs WHERE status IN ('queued', 'running') ORDER BY updated_at").pluck().all() as number[]
  for (const id of rows) {
    const doc = readDocument(id)
    if (!doc) continue
    db.transaction(() => {
      if (!work(id).length) savePlan(id, plan(id, doc, {}, true))
      db.prepare("UPDATE ocr_pages SET state = 'pending' WHERE document_id = ? AND in_job = 1 AND state = 'processing'").run(id)
      updateOcrJob(id, { status: 'queued', pages_total: work(id).length })
      synchronizeProgress(id)
    })()
    if (!queue.includes(id)) queue.push(id)
  }
  void pump()
}

export function shutdownOcr(): void {
  shuttingDown = true
  queue.length = 0
  if (emitTimer) clearTimeout(emitTimer)
  emitTimer = null
  if (current) {
    current.cancelled = true
    current.stop()
  }
}

export function ocrPageTexts(docId: number): Array<{ page: number; text: string }> {
  return getDb().prepare("SELECT page, content AS text FROM doc_pages WHERE doc_id = ? AND source = 'ocr' ORDER BY page").all(docId) as Array<{ page: number; text: string }>
}
