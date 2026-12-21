// Persistence for OCR jobs (one per document). The pipeline itself lives in ocr.ts.
import { getDb } from '../db/database'
import { t as tx } from '../../../shared/i18n'
import type { OcrJob, OcrPageState, OcrStatus } from '../../../shared/types'

interface OcrRow {
  document_id: number
  status: OcrStatus
  language: string
  pages_total: number
  pages_done: number
  error: string | null
  file_mtime: number
  updated_at: number
  options: string
}

const map = (r: OcrRow): OcrJob => ({
  documentId: r.document_id,
  status: r.status,
  language: r.language,
  pagesTotal: r.pages_total,
  pagesDone: r.pages_done,
  // Stored in English by the OCR worker; known messages are shown in the interface language.
  error: r.error ? tx(r.error) : null,
  updatedAt: r.updated_at
})

export function getOcrJob(docId: number): OcrJob | null {
  const r = getDb().prepare('SELECT * FROM ocr_jobs WHERE document_id = ?').get(docId) as OcrRow | undefined
  if (!r) return null
  const rows = getDb().prepare('SELECT state, count(*) AS n FROM ocr_pages WHERE document_id = ? AND in_job = 1 GROUP BY state').all(docId) as { state: OcrPageState; n: number }[]
  const errors = getDb().prepare("SELECT page, error FROM ocr_pages WHERE document_id = ? AND in_job = 1 AND state = 'failed' AND error IS NOT NULL ORDER BY page LIMIT 12")
    .all(docId) as { page: number; error: string }[]
  return { ...map(r), pageStates: Object.fromEntries(rows.map((row) => [row.state, row.n])),
    pageErrors: errors.map(({ page, error }) => ({ page, message: tx(error) })) }
}

export function getOcrRow(docId: number): OcrRow | undefined {
  return getDb().prepare('SELECT * FROM ocr_jobs WHERE document_id = ?').get(docId) as OcrRow | undefined
}

export function upsertOcrJob(docId: number, patch: Partial<Omit<OcrRow, 'document_id'>> & { language: string; file_mtime: number }): OcrJob {
  const now = Date.now()
  getDb()
    .prepare(
      `INSERT INTO ocr_jobs (document_id, status, language, pages_total, pages_done, error, file_mtime, created_at, updated_at)
       VALUES (@id, @status, @language, @pages_total, @pages_done, @error, @file_mtime, @now, @now)
       ON CONFLICT(document_id) DO UPDATE SET status = excluded.status, language = excluded.language,
         pages_total = excluded.pages_total, pages_done = excluded.pages_done, error = excluded.error,
         file_mtime = excluded.file_mtime, updated_at = excluded.updated_at`
    )
    .run({
      id: docId,
      status: patch.status ?? 'queued',
      language: patch.language,
      pages_total: patch.pages_total ?? 0,
      pages_done: patch.pages_done ?? 0,
      error: patch.error ?? null,
      file_mtime: patch.file_mtime,
      now
    })
  return getOcrJob(docId)!
}

export function updateOcrJob(docId: number, patch: Partial<Pick<OcrRow, 'status' | 'pages_total' | 'pages_done' | 'error'>>): OcrJob | null {
  const sets = Object.keys(patch).map((k) => `${k} = @${k}`)
  if (!sets.length) return getOcrJob(docId)
  getDb()
    .prepare(`UPDATE ocr_jobs SET ${sets.join(', ')}, updated_at = @now WHERE document_id = @id`)
    .run({ ...patch, now: Date.now(), id: docId })
  return getOcrJob(docId)
}
