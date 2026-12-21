// Highlights (with their annotation note) and document-level notes.
import { getDb } from '../db/database'
import { likeEscape } from './documents'
import type { DocType, DocumentNote, Highlight, HighlightColor, HighlightQuery, HighlightWithDoc } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

interface HighlightRow {
  id: number
  document_id: number
  page: number | null
  location: string
  text: string
  color: HighlightColor
  note: string
  created_at: number
  updated_at: number
}

const mapHighlight = (r: HighlightRow): Highlight => ({
  id: r.id,
  documentId: r.document_id,
  page: r.page,
  location: r.location,
  text: r.text,
  color: r.color,
  note: r.note,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})

export function listHighlights(docId: number): Highlight[] {
  return (
    getDb()
      .prepare('SELECT * FROM highlights WHERE document_id = ? ORDER BY COALESCE(page, 0), created_at')
      .all(docId) as HighlightRow[]
  ).map(mapHighlight)
}

export function getHighlight(id: number): Highlight {
  const highlight = findHighlight(id)
  if (!highlight) throw new Error(tx('Highlight not found.'))
  return highlight
}

export function findHighlight(id: number): Highlight | null {
  const r = getDb().prepare('SELECT * FROM highlights WHERE id = ?').get(id) as HighlightRow | undefined
  return r ? mapHighlight(r) : null
}

/** Highlights matching a query, newest first. `limit` caps the result (the Highlights page shows at most 2000). */
export function queryHighlights(q: HighlightQuery, limit = 2000): HighlightWithDoc[] {
  const where: string[] = []
  const params: unknown[] = []
  if (q.documentId) {
    where.push('h.document_id = ?')
    params.push(q.documentId)
  }
  if (q.colors?.length) {
    where.push(`h.color IN (${q.colors.map(() => '?').join(',')})`)
    params.push(...q.colors)
  }
  if (q.since) {
    where.push('h.created_at >= ?')
    params.push(q.since)
  }
  for (const word of (q.text ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 8)) {
    where.push("(h.text LIKE ? ESCAPE '\\' OR h.note LIKE ? ESCAPE '\\' OR d.name LIKE ? ESCAPE '\\' OR COALESCE(d.user_title, d.title) LIKE ? ESCAPE '\\')")
    const w = `%${likeEscape(word)}%`
    params.push(w, w, w, w)
  }
  const rows = getDb()
    .prepare(
      `SELECT h.*, d.name AS doc_name, COALESCE(d.user_title, d.title) AS doc_title, d.type AS doc_type, d.missing AS doc_missing
       FROM highlights h JOIN documents d ON d.id = h.document_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY h.created_at DESC LIMIT ?`
    )
    .all(...params, limit) as Array<HighlightRow & { doc_name: string; doc_title: string | null; doc_type: DocType; doc_missing: number }>
  return rows.map((r) => ({
    ...mapHighlight(r),
    docName: r.doc_name,
    docTitle: r.doc_title,
    docType: r.doc_type,
    docMissing: r.doc_missing === 1
  }))
}

export function addHighlight(h: { documentId: number; page: number | null; location: string; text: string; color: HighlightColor; note?: string }): Highlight {
  const now = Date.now()
  const r = getDb()
    .prepare('INSERT INTO highlights (document_id, page, location, text, color, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(h.documentId, h.page, h.location, h.text, h.color, h.note ?? '', now, now)
  return getHighlight(Number(r.lastInsertRowid))
}

export function updateHighlight(id: number, patch: { color?: HighlightColor; note?: string }): Highlight {
  const db = getDb()
  const now = Date.now()
  if (patch.color !== undefined) db.prepare('UPDATE highlights SET color = ?, updated_at = ? WHERE id = ?').run(patch.color, now, id)
  if (patch.note !== undefined) db.prepare('UPDATE highlights SET note = ?, updated_at = ? WHERE id = ?').run(patch.note, now, id)
  return getHighlight(id)
}

export function removeHighlight(id: number): void {
  getDb().prepare('DELETE FROM highlights WHERE id = ?').run(id)
}

/* ---------- Document notes ---------- */

interface NoteRow {
  id: number
  document_id: number
  body: string
  created_at: number
  updated_at: number
}
const mapNote = (r: NoteRow): DocumentNote => ({ id: r.id, documentId: r.document_id, body: r.body, createdAt: r.created_at, updatedAt: r.updated_at })

export function listNotes(docId: number): DocumentNote[] {
  return (getDb().prepare('SELECT * FROM document_notes WHERE document_id = ? ORDER BY updated_at DESC').all(docId) as NoteRow[]).map(mapNote)
}

function getNote(id: number): DocumentNote {
  const r = getDb().prepare('SELECT * FROM document_notes WHERE id = ?').get(id) as NoteRow | undefined
  if (!r) throw new Error(tx('Note not found.'))
  return mapNote(r)
}

export function addNote(docId: number, body: string): DocumentNote {
  const now = Date.now()
  const r = getDb().prepare('INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (?, ?, ?, ?)').run(docId, body, now, now)
  return getNote(Number(r.lastInsertRowid))
}

export function updateNote(id: number, body: string): DocumentNote {
  getDb().prepare('UPDATE document_notes SET body = ?, updated_at = ? WHERE id = ?').run(body, Date.now(), id)
  return getNote(id)
}

export function removeNote(id: number): void {
  getDb().prepare('DELETE FROM document_notes WHERE id = ?').run(id)
}
