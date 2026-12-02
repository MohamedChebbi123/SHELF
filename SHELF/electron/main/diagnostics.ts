// Lightweight diagnostics for background work (scanning, indexing): a ring buffer of recent events and a
// report written to <userData>/logs/diagnostics.log when something stops making progress. Local only.
import { app } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_EVENTS = 300
const MAX_LOG_BYTES = 1024 * 1024
const events: string[] = []

/** Records one event (kept in memory; only written out as part of a report). */
export function trace(message: string): void {
  events.push(`${new Date().toISOString()} ${message}`)
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS)
}

/** The recent events (for the in-process diagnostics snapshot). */
export function recentEvents(n = 80): string[] {
  return events.slice(-n)
}

export function logFile(): string {
  return join(app.getPath('userData'), 'logs', 'diagnostics.log')
}

/** Writes a report with the recent events and what the main process is waiting on. Never throws. */
export function writeReport(title: string, details: Record<string, unknown> = {}): void {
  try {
    const resources: Record<string, number> = {}
    for (const r of process.getActiveResourcesInfo()) resources[r] = (resources[r] ?? 0) + 1
    const mem = process.memoryUsage()
    const body = [
      `==== ${new Date().toISOString()} — ${title}`,
      `version ${app.getVersion()} · electron ${process.versions.electron} · ${process.platform} ${process.arch}`,
      `details ${JSON.stringify(details)}`,
      `pending main-process resources ${JSON.stringify(resources)}`,
      `memory rss=${Math.round(mem.rss / 1048576)}MB heap=${Math.round(mem.heapUsed / 1048576)}MB`,
      'recent events:',
      ...events.slice(-120).map((e) => `  ${e}`),
      ''
    ].join('\n')
    console.warn(`[shelf] ${title} — diagnostics written to ${logFile()}`)
    const file = logFile()
    mkdirSync(join(app.getPath('userData'), 'logs'), { recursive: true })
    try {
      if (statSync(file).size > MAX_LOG_BYTES) renameSync(file, `${file}.old`)
    } catch {
      /* no log yet */
    }
    appendFileSync(file, body + '\n')
  } catch (e) {
    console.warn('[shelf] could not write diagnostics', e)
  }
}
