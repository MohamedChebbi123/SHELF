import { getDb } from '../db/database'
import type { OcrLayout, OcrPageState } from '../../../shared/types'
import type { OcrMessage } from '../ocr/protocol'
import { logOcr } from '../ocr/diagnostics'

const tokens = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function supplementaryText(text: string, native: string): string {
  if (!native.trim()) return text
  const indexed = ' ' + tokens(native) + ' '
  return [...new Set(text.split('\n').map((line) => line.trim()).filter((line) => {
    const words = tokens(line)
    return words && !indexed.includes(' ' + words + ' ')
  }))].join('\n')
}

export function saveOcrPage(docId: number, mtime: number, result: Extract<OcrMessage, { type: 'page' }>): OcrPageState {
  const db = getDb()
  const state = result.status ?? 'completed'
  db.transaction(() => {
    const updated = db.prepare("UPDATE ocr_pages SET state = ?, error = ? WHERE document_id = ? AND page = ? AND state IN ('pending','processing')")
      .run(state, result.error ?? null, docId, result.page)
    if (!updated.changes) return
    if (state !== 'completed' && state !== 'low-confidence') return
    const previous = readOcrLayout(docId, result.page)
    if (previous && result.layout && previous.score > result.layout.score) return
    const native = db.prepare("SELECT content FROM doc_pages WHERE doc_id = ? AND page = ? AND source = 'text'").pluck().get(docId, result.page) as string | undefined
    const text = supplementaryText(result.text, native ?? '')
    const existing = db.prepare("SELECT content FROM doc_pages WHERE doc_id = ? AND page = ? AND source = 'ocr'").pluck().get(docId, result.page) as string | undefined
    if (!previous && existing && state === 'low-confidence' && text.length < existing.length) return
    db.prepare("DELETE FROM doc_pages WHERE doc_id = ? AND page = ? AND source = 'ocr'").run(docId, result.page)
    db.prepare("INSERT INTO doc_pages(doc_id, page, content, source) VALUES (?, ?, ?, 'ocr')").run(docId, result.page, text)
    if (result.layout) {
      db.prepare(`INSERT INTO ocr_layouts(document_id, page, file_mtime, data) VALUES (?, ?, ?, ?)
        ON CONFLICT(document_id, page) DO UPDATE SET file_mtime = excluded.file_mtime, data = excluded.data`)
        .run(docId, result.page, mtime, JSON.stringify(result.layout))
    }
  })()
  logOcr({ event: state, docId, page: result.page, attempts: result.attempts, confidence: result.confidence, ms: result.layout?.durationMs, error: result.error })
  return state
}

export function readOcrLayout(docId: number, page: number): OcrLayout | null {
  const data = getDb().prepare(`SELECT l.data FROM ocr_layouts l JOIN documents d ON d.id = l.document_id
    WHERE l.document_id = ? AND l.page = ? AND l.file_mtime = d.modified_at AND d.missing = 0`).pluck().get(docId, page) as string | undefined
  return data ? JSON.parse(data) as OcrLayout : null
}
