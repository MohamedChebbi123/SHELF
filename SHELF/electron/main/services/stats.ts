// Reading statistics derived from active reading sessions (see useReadingSession in the renderer).
import { getDb } from '../db/database'
import type { DocType, ReadingSessionInput, ReadingStats } from '../../../shared/types'

const COMPLETE_AT = 0.98

export function saveSession(s: ReadingSessionInput): void {
  const db = getDb()
  const doc = db.prepare('SELECT type FROM documents WHERE id = ?').get(s.documentId) as { type: DocType } | undefined
  if (!doc) return
  db.transaction(() => {
    db.prepare(
      `INSERT INTO reading_sessions (session_key, document_id, doc_type, started_at, ended_at, active_ms, pages_read, start_percent, end_percent)
       VALUES (@sessionKey, @documentId, @type, @startedAt, @endedAt, @activeMs, @pagesRead, @startPercent, @endPercent)
       ON CONFLICT(session_key) DO UPDATE SET ended_at = excluded.ended_at, active_ms = MAX(active_ms, excluded.active_ms),
         pages_read = MAX(pages_read, excluded.pages_read), end_percent = excluded.end_percent`
    ).run({ ...s, type: doc.type })
    // A book counts as completed only when the end was reached while actively reading.
    if (s.endPercent !== null && s.endPercent >= COMPLETE_AT) {
      db.prepare('UPDATE documents SET completed_at = COALESCE(completed_at, ?) WHERE id = ?').run(s.endedAt, s.documentId)
    }
  })()
}

const localDay = (ts: number): string => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function getStats(): ReadingStats {
  const db = getDb()
  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(active_ms), 0) AS ms, COUNT(*) AS sessions, COUNT(DISTINCT document_id) AS docs,
              COALESCE(SUM(pages_read), 0) AS pages FROM reading_sessions`
    )
    .get() as { ms: number; sessions: number; docs: number; pages: number }
  const opened = (db.prepare('SELECT COUNT(*) AS n FROM documents WHERE last_opened_at IS NOT NULL').get() as { n: number }).n
  const completed = (db.prepare('SELECT COUNT(*) AS n FROM documents WHERE completed_at IS NOT NULL').get() as { n: number }).n

  // Daily minutes for the last 30 local days (bucketed in JS to respect the local time zone).
  const since = Date.now() - 31 * 86_400_000
  const perDay = new Map<string, number>()
  for (const r of db.prepare('SELECT started_at, active_ms FROM reading_sessions WHERE started_at >= ?').all(since) as { started_at: number; active_ms: number }[]) {
    const k = localDay(r.started_at)
    perDay.set(k, (perDay.get(k) ?? 0) + r.active_ms)
  }
  const daily: ReadingStats['daily'] = []
  for (let i = 29; i >= 0; i--) {
    const k = localDay(Date.now() - i * 86_400_000)
    daily.push({ day: k, minutes: Math.round((perDay.get(k) ?? 0) / 6_000) / 10 })
  }

  // Streak: consecutive days (ending today or yesterday) with at least one minute of reading.
  const days = new Set(
    (db.prepare('SELECT started_at, active_ms FROM reading_sessions WHERE active_ms >= 60000').all() as { started_at: number }[]).map((r) =>
      localDay(r.started_at)
    )
  )
  let streak = 0
  let cursor = Date.now()
  if (!days.has(localDay(cursor))) cursor -= 86_400_000
  while (days.has(localDay(cursor))) {
    streak++
    cursor -= 86_400_000
  }

  const topDocuments = (
    db
      .prepare(
        `SELECT d.id, d.name, COALESCE(d.user_title, d.title) AS title, d.type, SUM(s.active_ms) AS ms, rp.percent
         FROM reading_sessions s JOIN documents d ON d.id = s.document_id
         LEFT JOIN reading_progress rp ON rp.document_id = d.id
         GROUP BY d.id ORDER BY ms DESC LIMIT 8`
      )
      .all() as { id: number; name: string; title: string | null; type: DocType; ms: number; percent: number | null }[]
  ).map((r) => ({ id: r.id, name: r.name, title: r.title, type: r.type, activeMs: r.ms, percent: r.percent }))

  const recent = (
    db
      .prepare(
        `SELECT s.document_id, COALESCE(d.name, 'Removed document') AS name, s.doc_type, s.started_at, s.active_ms, s.pages_read
         FROM reading_sessions s LEFT JOIN documents d ON d.id = s.document_id
         ORDER BY s.started_at DESC LIMIT 12`
      )
      .all() as { document_id: number | null; name: string; doc_type: DocType; started_at: number; active_ms: number; pages_read: number }[]
  ).map((r) => ({ documentId: r.document_id, name: r.name, type: r.doc_type, startedAt: r.started_at, activeMs: r.active_ms, pagesRead: r.pages_read }))

  return {
    totalActiveMs: totals.ms,
    sessions: totals.sessions,
    documentsRead: totals.docs,
    documentsOpened: opened,
    pagesRead: totals.pages,
    completed,
    daily,
    topDocuments,
    recent,
    streakDays: streak
  }
}

export function clearStats(): void {
  const db = getDb()
  db.transaction(() => {
    db.prepare('DELETE FROM reading_sessions').run()
    db.prepare('UPDATE documents SET completed_at = NULL').run()
  })()
}
