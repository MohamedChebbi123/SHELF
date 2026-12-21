import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/** Keep local operational details only. Recognized text and document paths never enter this log. */
export function logOcr(details: Record<string, string | number | undefined>): void {
  try {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'ocr.log')
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 1_000_000) renameSync(file, join(dir, 'ocr.previous.log'))
    appendFileSync(file, JSON.stringify({ time: new Date().toISOString(), ...details }) + '\n')
  } catch {
    // A read-only or full diagnostics directory must not stop recognition.
  }
}
