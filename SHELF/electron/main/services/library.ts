// Library sources (folders), recursive scanning, incremental indexing and folder watching.
import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Worker } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { getDb } from '../db/database'
import { notifyChanged, broadcast } from '../events'
import { pdfjsDataDir, thumbPath } from '../paths'
import { recentEvents, trace, writeReport } from '../diagnostics'
import { createGuardedFs, FsTimeoutError, withTimeout, type FsBackend, type GuardedFs } from './fsGuard'
import { fingerprintFile, fingerprintFileAsync } from './fingerprint'
import { SUPPORTED_EXT } from './text'
import { getDocuments, removeThumb } from './documents'
import { getSettings } from './settings'
import { getOcrRow } from './ocrJobs'
import { importSidecars, markDocsDirty } from './sidecar'
import { reconcileMoved } from './moved'
import type { IndexJob, IndexResult, WorkerMessage } from '../indexer/protocol'
import { OPTIONAL_SCAN_TYPES, type DocType, type DocumentRecord, type ExcludedFile, type FolderOtherFiles, type FolderRecord, type ScanProgress, type SubfolderEntry } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

const IGNORED_DIRS = new Set(['node_modules', '$recycle.bin', 'system volume information', '__pycache__', '.git', '.svn'])
/** Hard cap per document (large PDFs keep the worker alive with heartbeats). */
const INDEX_TIMEOUT_MS = 10 * 60_000
/** A worker silent for this long is considered stuck. */
const STALL_MS = 20_000
const STALLED = '__stalled__'
/**
 * Documents indexed at the same time, each in its own worker thread. Extraction is CPU-bound; one core is left
 * free for the interface, and the count is capped because every worker holds a document (and pdf.js) in memory.
 */
const INDEX_WORKERS = Math.min(3, Math.max(1, availableParallelism() - 1))
/** A single file-system call slower than this is treated as unresponsive (see fsGuard). */
const FS_OP_TIMEOUT_MS = 15_000
/** A scan with no progress for this long writes a diagnostics report. */
const NO_PROGRESS_REPORT_MS = 30_000

/**
 * Test hook: SHELF_TEST_FS_STALL=<substring> makes async fs calls on matching paths never settle
 * ('*' matches every path, including the health probe — i.e. a blocked thread pool).
 */
const TEST_FS_STALL = process.env['SHELF_TEST_FS_STALL'] ?? ''
const stalls = (path: string): boolean => Boolean(TEST_FS_STALL) && (TEST_FS_STALL === '*' || path.includes(TEST_FS_STALL))
const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
let poolBlockedUntil = 0

const fsBackend: FsBackend = {
  readdir: (path) => (stalls(path) ? never() : readdir(path, { withFileTypes: true })),
  stat: (path) => (stalls(path) ? never() : stat(path)),
  readdirSync: (path) => readdirSync(path, { withFileTypes: true }),
  statSync: (path) => statSync(path),
  probe: () => {
    const dir = dirname(thumbPath(1))
    return TEST_FS_STALL === '*' ? never() : stat(dir).catch(() => stat(dirname(dir)))
  }
}

const norm = (p: string): string => resolve(p).replace(/[\\/]+$/, '')
const lower = (p: string): string => p.toLowerCase()
const isInside = (child: string, parent: string): boolean => lower(child).startsWith(lower(parent) + sep)
const relDirOf = (root: string, file: string): string => relative(root, dirname(file)).split(sep).join('/')

/** Optional types (OPTIONAL_SCAN_TYPES) that folder scans leave out with the current settings. */
export function skippedScanTypes(): Set<DocType> {
  const on = new Set<DocType>(getSettings().scanOptionalTypes)
  return new Set(OPTIONAL_SCAN_TYPES.filter((t) => !on.has(t)))
}

export function docTypeFor(name: string): DocType | null {
  if (name.startsWith('~$')) return null // Office lock files
  return SUPPORTED_EXT[extname(name).toLowerCase()] ?? null
}

/* ---------------------------------------------------------------- Folders */

interface FolderRow {
  id: number
  path: string
  name: string
  added_at: number
  last_scanned_at: number | null
  missing: number
  sidecar: number
  doc_count: number
  excluded_count: number
}

export function listFolders(): FolderRecord[] {
  const rows = getDb()
    .prepare(
      `SELECT f.*, (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id) AS doc_count,
         (SELECT COUNT(*) FROM excluded_paths e WHERE e.folder_id = f.id) AS excluded_count
       FROM folders f ORDER BY fold(f.name)`
    )
    .all() as FolderRow[]
  return rows.map((r) => ({
    id: r.id,
    path: r.path,
    name: r.name,
    addedAt: r.added_at,
    lastScannedAt: r.last_scanned_at,
    missing: r.missing === 1,
    sidecar: r.sidecar === 1,
    docCount: r.doc_count,
    excludedCount: r.excluded_count
  }))
}

function getFolder(id: number): FolderRecord {
  const f = listFolders().find((x) => x.id === id)
  if (!f) throw new Error(tx('Folder not found in the library.'))
  return f
}

export function addFolder(rawPath: string): FolderRecord {
  const path = norm(rawPath)
  let st
  try {
    st = statSync(path)
  } catch {
    throw new Error(tx('The folder “{path}” could not be found.', { path }))
  }
  if (!st.isDirectory()) throw new Error(tx('Only folders can be added as library sources.'))
  const db = getDb()
  const existing = listFolders()
  for (const f of existing) {
    if (lower(f.path) === lower(path)) throw new Error(tx('“{name}” is already in your library.', { name: f.name }))
    if (isInside(path, f.path)) throw new Error(tx('This folder is already included through “{name}”.', { name: f.name }))
  }
  const children = existing.filter((f) => isInside(f.path, path))
  const id = db.transaction(() => {
    const r = db
      .prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)')
      .run(path, basename(path) || path, Date.now())
    const newId = Number(r.lastInsertRowid)
    // Absorb previously imported subfolders: keep their documents (and history), re-parent them.
    for (const c of children) {
      db.prepare('UPDATE documents SET folder_id = ? WHERE folder_id = ?').run(newId, c.id)
      db.prepare('UPDATE excluded_paths SET folder_id = ? WHERE folder_id = ?').run(newId, c.id) // keep removed files out
      db.prepare('DELETE FROM folders WHERE id = ?').run(c.id)
    }
    // Adopt standalone files that live inside the new folder.
    db.prepare(`UPDATE documents SET folder_id = ? WHERE folder_id IS NULL AND lower(path) LIKE ? ESCAPE '\\'`).run(
      newId,
      lower(path).replace(/[\\%_]/g, (c) => '\\' + c) + '\\%'
    )
    return newId
  })()
  children.forEach((c) => unwatch(c.id))
  notifyChanged(['folders', 'documents'], true)
  scanner.enqueueScan(id)
  watchFolder(id, path)
  return getFolder(id)
}

export function removeFolder(id: number): void {
  const ids = (getDb().prepare('SELECT id FROM documents WHERE folder_id = ?').all(id) as { id: number }[]).map((r) => r.id)
  scanner.forgetFolder(id)
  unwatch(id)
  // Only Shelf's own records are deleted — the user's files on disk are never touched.
  getDb().prepare('DELETE FROM folders WHERE id = ?').run(id)
  ids.forEach(removeThumb)
  notifyChanged(['folders', 'documents', 'tags', 'collections'], true)
}

/** Distinct relative directories inside a folder (derived from the index — no disk access). */
export function folderTree(id: number): string[] {
  const rows = getDb()
    .prepare("SELECT DISTINCT rel_dir FROM documents WHERE folder_id = ? AND rel_dir <> '' ORDER BY rel_dir COLLATE NOCASE")
    .all(id) as { rel_dir: string }[]
  const all = new Set<string>()
  for (const r of rows) {
    const parts = r.rel_dir.split('/')
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'))
  }
  return [...all].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

/** Immediate subfolders of `dir` inside a library folder, with recursive document counts. */
export function folderChildren(id: number, dir: string): SubfolderEntry[] {
  const rows = getDb().prepare('SELECT rel_dir, COUNT(*) AS n FROM documents WHERE folder_id = ? GROUP BY rel_dir').all(id) as {
    rel_dir: string
    n: number
  }[]
  const prefix = dir ? dir + '/' : ''
  const children = new Map<string, number>()
  for (const r of rows) {
    if (!r.rel_dir || (prefix && !r.rel_dir.toLowerCase().startsWith(prefix.toLowerCase()))) continue
    const rest = r.rel_dir.slice(prefix.length)
    if (!rest) continue
    const name = rest.split('/')[0]
    children.set(name, (children.get(name) ?? 0) + r.n)
  }
  return [...children]
    .map(([name, docCount]) => ({ name, path: prefix + name, docCount }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}

/** Most entries looked at by folderOtherFiles before it gives up (a huge folder only gets a partial answer). */
const OTHER_FILES_LIMIT = 20_000

/**
 * What a library folder (or a subfolder, `dir` relative to it) holds besides documents, walking it with the scan's
 * rules (no links, hidden folders or node_modules). Used to explain an empty folder view; nothing is changed.
 */
export async function folderOtherFiles(id: number, dir: string): Promise<FolderOtherFiles> {
  const rootPath = resolve(getFolder(id).path)
  const start = resolve(rootPath, dir)
  const rel = relative(rootPath, start)
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(tx('This folder is not part of your library.'))
  const skipped = skippedScanTypes()
  const counts = new Map<string, number>()
  let other = 0
  let optional = 0
  let seen = 0
  const stack = [start]
  while (stack.length && seen < OTHER_FILES_LIMIT) {
    const folder = stack.pop()!
    let entries
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch {
      continue // unreadable: say nothing about it
    }
    for (const ent of entries) {
      if (++seen > OTHER_FILES_LIMIT) break
      if (ent.isSymbolicLink()) continue
      const n = ent.name.toLowerCase()
      if (ent.isDirectory()) {
        if (!n.startsWith('.') && !IGNORED_DIRS.has(n)) stack.push(join(folder, ent.name))
        continue
      }
      if (!ent.isFile() || n.startsWith('.')) continue
      const type = docTypeFor(ent.name)
      if (type && skipped.has(type)) optional++
      else if (!type) {
        other++
        const ext = extname(n)
        if (ext) counts.set(ext, (counts.get(ext) ?? 0) + 1)
      }
    }
  }
  const extensions = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([e]) => e)
  return { other, extensions, optional, partial: seen >= OTHER_FILES_LIMIT }
}

export function folderPath(id: number): string {
  return getFolder(id).path
}

/** Files the user removed from a library folder (the next scans skip them), most recent first. */
export function listExcluded(folderId: number): ExcludedFile[] {
  const folder = getFolder(folderId)
  const rows = getDb()
    .prepare('SELECT path, excluded_at FROM excluded_paths WHERE folder_id = ? ORDER BY excluded_at DESC, path')
    .all(folderId) as { path: string; excluded_at: number }[]
  return rows.map((r) => ({
    path: r.path,
    relPath: isInside(r.path, folder.path) ? relative(folder.path, r.path).split(sep).join('/') : r.path,
    excludedAt: r.excluded_at,
    exists: existsSync(r.path)
  }))
}

/**
 * Lets removed files of a folder back into the library (all of them when `paths` is null) and rescans the folder.
 * `paths` only select exclusion records of that folder; they are never opened. Returns how many were restored.
 */
export function unexclude(folderId: number, paths: string[] | null): number {
  getFolder(folderId) // throws when the folder does not exist
  const db = getDb()
  let n: number
  if (paths === null) n = db.prepare('DELETE FROM excluded_paths WHERE folder_id = ?').run(folderId).changes
  else {
    const del = db.prepare('DELETE FROM excluded_paths WHERE folder_id = ? AND path = ?')
    n = db.transaction(() => paths.reduce((sum, p) => sum + del.run(folderId, p).changes, 0))()
  }
  if (n) {
    notifyChanged(['folders'], true)
    scanner.enqueueScan(folderId)
  }
  return n
}

/* ---------------------------------------------------------- Standalone files */

export function addFiles(paths: string[]): DocumentRecord[] {
  const db = getDb()
  const folders = listFolders()
  const ids: number[] = []
  const upsert = db.prepare(
    `INSERT INTO documents (folder_id, path, rel_dir, name, type, size, created_at, modified_at, added_at, index_status)
     VALUES (@folderId, @path, @relDir, @name, @type, @size, @createdAt, @modifiedAt, @now, 'pending')
     ON CONFLICT(path) DO UPDATE SET missing = 0
     RETURNING id`
  )
  const unexcludePath = db.prepare('DELETE FROM excluded_paths WHERE path = ?')
  for (const raw of paths) {
    const path = norm(raw)
    const type = docTypeFor(basename(path))
    if (!type) throw new Error(tx('“{name}” is not a supported document type.', { name: basename(path) }))
    let st
    try {
      st = statSync(path)
    } catch {
      throw new Error(tx('“{name}” could not be found.', { name: basename(path) }))
    }
    if (!st.isFile()) continue
    const folder = folders.find((f) => isInside(path, f.path))
    unexcludePath.run(path) // the user is adding it on purpose: future scans keep it
    const row = upsert.get({
      folderId: folder?.id ?? null,
      path,
      relDir: folder ? relDirOf(folder.path, path) : '',
      name: basename(path),
      type,
      size: st.size,
      createdAt: Math.floor(st.birthtimeMs) || null,
      modifiedAt: Math.floor(st.mtimeMs),
      now: Date.now()
    }) as { id: number }
    ids.push(row.id)
  }
  notifyChanged(['documents'], true)
  scanner.kickIndexing()
  return getDocuments(ids)
}

export function relinkDocument(id: number, newPathRaw: string): DocumentRecord {
  const db = getDb()
  const doc = getDocuments([id])[0]
  if (!doc) throw new Error(tx('Document not found.'))
  const newPath = norm(newPathRaw)
  const type = docTypeFor(basename(newPath))
  if (type !== doc.type) throw new Error(tx('The replacement file must be of the same type.'))
  const clash = db.prepare('SELECT id FROM documents WHERE path = ? AND id <> ?').get(newPath, id)
  if (clash) throw new Error(tx('That file is already in your library.'))
  const st = statSync(newPath)
  const folder = listFolders().find((f) => isInside(newPath, f.path))
  const modified = Math.floor(st.mtimeMs)
  const ocr = getOcrRow(id)
  const previousFingerprint = ocr ? db.prepare('SELECT fingerprint FROM documents WHERE id = ?').pluck().get(id) : null
  const sameContents = newPath === doc.path && st.size === doc.size && modified === doc.modifiedAt ||
    typeof previousFingerprint === 'string' && previousFingerprint === fingerprintFile(newPath)
  db.transaction(() => {
    db.prepare('DELETE FROM excluded_paths WHERE path = ?').run(newPath)
    db.prepare(
      `UPDATE documents SET path = ?, name = ?, folder_id = ?, rel_dir = ?, size = ?, modified_at = ?, missing = 0,
         index_status = 'pending' WHERE id = ?`
    ).run(newPath, basename(newPath), folder?.id ?? null, folder ? relDirOf(folder.path, newPath) : '', st.size, modified, id)
    if (ocr && sameContents) {
      db.prepare('UPDATE ocr_jobs SET file_mtime = ? WHERE document_id = ?').run(modified, id)
      db.prepare('UPDATE ocr_layouts SET file_mtime = ? WHERE document_id = ?').run(modified, id)
    } else if (ocr) {
      db.prepare("DELETE FROM doc_pages WHERE doc_id = ? AND source = 'ocr'").run(id)
      db.prepare('DELETE FROM ocr_layouts WHERE document_id = ?').run(id)
      db.prepare('DELETE FROM ocr_jobs WHERE document_id = ?').run(id)
    }
  })()
  notifyChanged(['documents'], true)
  scanner.kickIndexing()
  return getDocuments([id])[0]
}

export function requestReindex(ids: number[] | 'all'): void {
  const db = getDb()
  if (ids === 'all') db.prepare("UPDATE documents SET index_status = 'pending' WHERE missing = 0").run()
  else {
    const stmt = db.prepare("UPDATE documents SET index_status = 'pending' WHERE id = ?")
    db.transaction(() => ids.forEach((id) => stmt.run(id)))()
  }
  notifyChanged(['documents'], true)
  scanner.kickIndexing()
}

/** Rebuilds the FTS index structure from stored text (fast; no file access). */
export function rebuildFts(): void {
  const db = getDb()
  db.transaction(() => {
    for (const index of ['fts_pages', 'fts_document_notes', 'fts_highlights']) {
      db.prepare(`INSERT INTO ${index}(${index}) VALUES ('rebuild')`).run()
      db.prepare(`INSERT INTO ${index}(${index}) VALUES ('optimize')`).run()
    }
  })()
}

/* ---------------------------------------------------------------- Scanner */

const emptyProgress = (): ScanProgress => ({
  phase: 'idle',
  currentFolder: null,
  currentFile: null,
  operation: '',
  discovered: 0,
  processed: 0,
  skipped: 0,
  failed: 0,
  indexTotal: 0,
  indexDone: 0
})

/** What the scanner needs from an indexing worker thread (a fake one in tests). */
export interface IndexWorker {
  readonly threadId: number
  on(event: 'message', listener: (msg: WorkerMessage) => void): unknown
  on(event: 'error', listener: (err: Error) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
  postMessage(job: IndexJob): void
  terminate(): Promise<number>
}

export interface ScannerOptions {
  /** Number of indexing workers (default: INDEX_WORKERS). */
  workers?: number
  createWorker?: () => IndexWorker
  /** A worker silent for this long is considered stuck (default STALL_MS). */
  stallMs?: number
  /** Longest time one document may take (default INDEX_TIMEOUT_MS). */
  timeoutMs?: number
  /** Idle workers are stopped after this long (default 30 s). */
  idleStopMs?: number
  /** Delay between the end of indexing and the fingerprint backfill (default 10 s; null = never automatically). */
  backfillDelayMs?: number | null
  /** Documents per backfill batch (default 25). */
  backfillBatch?: number
  /** A single file-system call slower than this is treated as unresponsive (default FS_OP_TIMEOUT_MS). */
  fsTimeoutMs?: number
}

export class LibraryScanner {
  private queue: number[] = []
  private running = false
  private cancelRequested = false
  private progress: ScanProgress = emptyProgress()
  private emitTimer: NodeJS.Timeout | null = null
  /** Indexing workers; each runs one job at a time with its own stall watchdog. */
  private slots: Slot[]
  private readonly createWorker: () => IndexWorker
  private readonly stallMs: number
  private readonly timeoutMs: number
  private readonly idleStopMs: number
  private idleWaiters: (() => void)[] = []
  private readonly backfillDelayMs: number | null
  private readonly backfillBatch: number
  private readonly fsTimeoutMs: number
  private backfillTimer: NodeJS.Timeout | null = null
  /** Bumped to stop a running backfill pass. */
  private backfillGen = 0
  private backfilling = false

  constructor(options: ScannerOptions = {}) {
    this.slots = Array.from({ length: options.workers ?? INDEX_WORKERS }, (_, i) => ({ n: i + 1, worker: null, pendingJob: null }))
    this.createWorker = options.createWorker ?? (() => new Worker(join(__dirname, 'indexer.js')) as unknown as IndexWorker)
    this.stallMs = options.stallMs ?? STALL_MS
    this.timeoutMs = options.timeoutMs ?? INDEX_TIMEOUT_MS
    this.idleStopMs = options.idleStopMs ?? 30_000
    this.backfillDelayMs = options.backfillDelayMs === undefined ? 10_000 : options.backfillDelayMs
    this.backfillBatch = options.backfillBatch ?? 25
    this.fsTimeoutMs = options.fsTimeoutMs ?? FS_OP_TIMEOUT_MS
  }

  /** Resolves once scanning and indexing have finished (immediately when idle). */
  whenIdle(): Promise<void> {
    if (!this.running) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  status(): ScanProgress {
    return { ...this.progress }
  }

  /** Internal state for diagnostics (main process only; never exposed to the renderer). */
  debugState(): Record<string, unknown> {
    return {
      running: this.running,
      cancelRequested: this.cancelRequested,
      queue: [...this.queue],
      runSeq: this.runSeq,
      msSinceProgress: Date.now() - this.lastProgressAt,
      workers: this.slots.filter((s) => s.worker).length,
      pendingJobs: this.slots.filter((s) => s.pendingJob).length,
      progress: this.status()
    }
  }

  enqueueScan(folderId: number): void {
    if (!this.queue.includes(folderId)) this.queue.push(folderId)
    void this.run()
  }

  enqueueAll(): void {
    listFolders().forEach((f) => this.enqueueScan(f.id))
    void this.run()
  }

  kickIndexing(): void {
    void this.run()
  }

  forgetFolder(folderId: number): void {
    this.queue = this.queue.filter((id) => id !== folderId)
  }

  cancel(): void {
    this.stopBackfill()
    if (!this.running) return
    this.cancelRequested = true
    this.queue = []
    this.progress.phase = 'cancelling'
    this.progress.operation = 'Cancelling…'
    this.emit(true)
    // Abort a long-running extraction immediately.
    this.terminateWorkers()
  }

  private emit(immediate = false): void {
    if (immediate) {
      if (this.emitTimer) clearTimeout(this.emitTimer)
      this.emitTimer = null
      broadcast('scan:progress', this.status())
      return
    }
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      broadcast('scan:progress', this.status())
    }, 120)
  }

  /** Last time a scan/index step completed (drives the no-progress report). */
  private lastProgressAt = Date.now()
  private runSeq = 0

  private touch(): void {
    this.lastProgressAt = Date.now()
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    this.stopBackfill() // scanning and indexing come first; the backfill resumes when they are done
    this.cancelRequested = false
    this.progress = emptyProgress()
    const seq = ++this.runSeq
    trace(`run #${seq} start queue=[${this.queue.join(',')}]`)
    this.touch()
    // Watchdog: if nothing completes for a while, record what the scan is waiting on (once per stall).
    let reported = false
    const watchdog = setInterval(() => {
      const idle = Date.now() - this.lastProgressAt
      if (idle < NO_PROGRESS_REPORT_MS) {
        reported = false
        return
      }
      if (reported) return
      reported = true
      writeReport('Library scan made no progress', { run: seq, idleMs: idle, progress: this.status() })
    }, 5_000)
    try {
      while (this.queue.length && !this.cancelRequested) {
        const id = this.queue.shift()!
        const folder = listFolders().find((f) => f.id === id)
        if (!folder) continue
        // One folder failing must not stop the others (or indexing).
        try {
          await this.scanFolder(folder)
        } catch (e) {
          this.progress.failed++
          trace(`scan of folder ${folder.id} failed: ${(e as Error).message}`)
          console.error(`[shelf] scanning "${folder.path}" failed`, e)
        }
      }
      if (!this.cancelRequested) await this.indexPending()
    } catch (e) {
      trace(`run #${seq} failed: ${(e as Error).message}`)
      console.error('[shelf] scan failed', e)
    } finally {
      clearInterval(watchdog)
      trace(`run #${seq} end cancelled=${this.cancelRequested} ${JSON.stringify(this.progress)}`)
      this.running = false
      const wasCancelled = this.cancelRequested
      this.cancelRequested = false
      this.progress.phase = 'idle'
      this.progress.operation = wasCancelled ? 'Cancelled' : 'Up to date'
      this.progress.currentFile = null
      this.progress.currentFolder = null
      this.emit(true)
      notifyChanged(['documents', 'folders'], true)
      this.stopWorkerSoon()
      // New work may have arrived while we were finishing. cancel() empties the queue, so anything in it now was
      // requested after the cancellation (e.g. Refresh during "Cancelling…") and must still run.
      if (this.queue.length) void this.run()
      else {
        if (!wasCancelled) this.scheduleBackfill()
        this.idleWaiters.splice(0).forEach((resolve) => resolve())
      }
    }
  }

  private async scanFolder(folder: FolderRecord): Promise<void> {
    const db = getDb()
    const scanStart = Date.now()
    const root = folder.path
    this.progress.phase = 'scanning'
    this.progress.currentFolder = root
    this.progress.operation = `Scanning ${folder.name}`
    this.emit(true)

    if (!existsSync(root)) {
      db.transaction(() => {
        db.prepare('UPDATE folders SET missing = 1 WHERE id = ?').run(folder.id)
        db.prepare('UPDATE documents SET missing = 1 WHERE folder_id = ?').run(folder.id)
      })()
      this.progress.failed++
      notifyChanged(['folders', 'documents'])
      return
    }

    const known = new Map<string, { id: number; size: number; mtime: number; missing: number; path: string }>()
    for (const r of db
      .prepare('SELECT id, path, size, modified_at AS mtime, missing FROM documents WHERE folder_id = ?')
      .all(folder.id) as { id: number; path: string; size: number; mtime: number; missing: number }[]) {
      known.set(lower(r.path), r)
    }
    const seen = new Set<string>()
    const optionalSkipped = skippedScanTypes()
    // Files the user removed from this folder stay out until they are added back.
    const excluded = new Set(
      (db.prepare('SELECT path FROM excluded_paths WHERE folder_id = ?').pluck().all(folder.id) as string[]).map(lower)
    )
    const upsert = db.prepare(
      `INSERT INTO documents (folder_id, path, rel_dir, name, type, size, created_at, modified_at, added_at, index_status)
       VALUES (@folderId, @path, @relDir, @name, @type, @size, @createdAt, @modifiedAt, @now, 'pending')
       ON CONFLICT(path) DO UPDATE SET folder_id = excluded.folder_id, rel_dir = excluded.rel_dir, name = excluded.name,
         size = excluded.size, created_at = excluded.created_at, modified_at = excluded.modified_at, missing = 0,
         index_status = CASE WHEN documents.size = excluded.size AND documents.modified_at = excluded.modified_at
                              AND documents.index_status IN ('indexed', 'empty') THEN documents.index_status ELSE 'pending' END`
    )
    let batch: Record<string, unknown>[] = []
    const flush = (): void => {
      if (!batch.length) return
      const rows = batch
      batch = []
      db.transaction(() => rows.forEach((r) => upsert.run(r)))()
      notifyChanged(['documents'])
    }

    const fs: GuardedFs = createGuardedFs(fsBackend, {
      timeoutMs: this.fsTimeoutMs,
      probeMs: 3_000,
      // After a blocked thread pool was detected, scans in the next minute start synchronously.
      startSync: Date.now() < poolBlockedUntil,
      onEvent: (e) => {
        if (e.kind === 'pool-blocked') poolBlockedUntil = Date.now() + 60_000
        trace(`fs ${e.kind}: ${e.op} ${e.path}`)
        if (e.kind !== 'timeout') {
          writeReport(e.kind === 'pool-blocked' ? 'File-system thread pool blocked; scan continues synchronously' : 'Unresponsive path skipped during scan', { ...e })
        }
      }
    })
    /** Folders that could not be listed: their known documents keep their current state (not "missing"). */
    const unreadable: string[] = []
    trace(`scan folder ${folder.id} start (${known.size} known)`)

    const stack = [root]
    while (stack.length && !this.cancelRequested) {
      const dir = stack.pop()!
      this.progress.currentFolder = dir
      this.emit()
      let entries
      try {
        entries = await fs.readdir(dir)
        this.touch()
      } catch (e) {
        // Inaccessible or unresponsive folder: skip it, never crash, never mark its contents missing.
        unreadable.push(dir)
        this.progress.skipped++
        trace(`readdir failed ${dir}: ${e instanceof FsTimeoutError ? 'timeout' : ((e as NodeJS.ErrnoException).code ?? (e as Error).message)}`)
        continue
      }
      {
        for (const ent of entries) {
          if (this.cancelRequested) break
          if (ent.isSymbolicLink()) continue // never follow links (avoids cycles)
          const full = join(dir, ent.name)
          if (ent.isDirectory()) {
            const n = ent.name.toLowerCase()
            if (!n.startsWith('.') && !IGNORED_DIRS.has(n)) stack.push(full)
            continue
          }
          if (!ent.isFile()) continue
          const type = docTypeFor(ent.name)
          if (!type) continue
          // Photos, saved web pages and data files only when the user asked for them (Settings → Library).
          // Entries already in the library stay as they are (not "missing") while the type is turned off.
          if (optionalSkipped.has(type)) {
            seen.add(lower(full))
            continue
          }
          if (excluded.has(lower(full))) continue
          this.progress.discovered++
          this.progress.currentFile = ent.name
          let st
          try {
            st = await fs.stat(full)
            this.touch()
          } catch (e) {
            this.progress.failed++
            if (e instanceof FsTimeoutError) seen.add(lower(full)) // state unknown: leave it as it was
            continue
          }
          const key = lower(full)
          seen.add(key)
          const prev = known.get(key)
          const mtime = Math.floor(st.mtimeMs)
          if (prev && prev.size === st.size && prev.mtime === mtime && !prev.missing) {
            this.progress.skipped++
          } else {
            batch.push({
              folderId: folder.id,
              path: full,
              relDir: relDirOf(root, full),
              name: ent.name,
              type,
              size: st.size,
              createdAt: Math.floor(st.birthtimeMs) || null,
              modifiedAt: mtime,
              now: Date.now()
            })
            this.progress.processed++
            if (batch.length >= 100) flush()
          }
          this.emit()
        }
      }
    }
    flush()
    trace(`scan folder ${folder.id} listed ${JSON.stringify(this.progress)} mode=${fs.mode} unreadable=${unreadable.length}`)

    if (this.cancelRequested) return
    // Files that vanished: keep their metadata and history, but mark them unavailable.
    const setMissing = db.prepare('UPDATE documents SET missing = ? WHERE id = ?')
    db.transaction(() => {
      for (const [key, r] of known) {
        if (seen.has(key)) continue
        if (unreadable.some((d) => isInside(r.path, d))) continue // could not look: keep the previous state
        const gone = isInside(r.path, root) ? true : !existsSync(r.path)
        if (gone !== (r.missing === 1)) setMissing.run(gone ? 1 : 0, r.id)
      }
      db.prepare('UPDATE folders SET last_scanned_at = ?, missing = 0 WHERE id = ?').run(Date.now(), folder.id)
    })()
    // Standalone files: verify they still exist.
    for (const r of db.prepare('SELECT id, path, missing FROM documents WHERE folder_id IS NULL').all() as {
      id: number
      path: string
      missing: number
    }[]) {
      const gone = !existsSync(r.path)
      if (gone !== (r.missing === 1)) setMissing.run(gone ? 1 : 0, r.id)
    }
    // Files moved or renamed outside Shelf: the old entry (tags, notes, highlights, progress) follows the file.
    try {
      const moved = reconcileMoved(db, scanStart)
      for (const m of moved) trace(`moved: document ${m.id} ${m.from} -> ${m.to}`)
      if (moved.length) markDocsDirty(moved.map((m) => m.id))
    } catch (e) {
      trace(`move detection failed: ${(e as Error).message}`)
    }
    notifyChanged(['documents', 'folders'])
    // Opt-in ".shelf.json" files: documents new to Shelf pick up the tags, metadata and notes kept next to them.
    if (folder.sidecar) {
      try {
        if (importSidecars(folder.id)) notifyChanged(['documents', 'tags', 'notes'])
      } catch (e) {
        trace(`sidecar import failed for folder ${folder.id}: ${(e as Error).message}`)
      }
    }
  }

  private async indexPending(): Promise<void> {
    const db = getDb()
    const countPending = (): number =>
      (db.prepare("SELECT COUNT(*) AS n FROM documents WHERE index_status = 'pending' AND missing = 0").get() as { n: number }).n
    let total = countPending()
    if (!total) return
    this.progress.phase = 'indexing'
    this.progress.indexTotal = total
    this.progress.indexDone = 0
    this.emit(true)
    // Documents the user opened recently come first, then the smallest files: most of a new library becomes
    // searchable early, and the large books are indexed last.
    const candidates = db.prepare(
      `SELECT id, path, type, name, modified_at FROM documents WHERE index_status = 'pending' AND missing = 0
       ORDER BY last_opened_at IS NULL, last_opened_at DESC, size, id LIMIT ?`
    )
    const inFlight = new Set<number>()
    const failedThisRun = new Set<number>()
    const take = (): PendingDoc | undefined =>
      (candidates.all(this.slots.length * 2 + failedThisRun.size) as PendingDoc[]).find((d) => !inFlight.has(d.id) && !failedThisRun.has(d.id))

    const work = async (slot: Slot): Promise<void> => {
      while (!this.cancelRequested) {
        const doc = take()
        if (!doc) return
        inFlight.add(doc.id)
        this.progress.currentFile = doc.name
        this.progress.operation = `Indexing ${doc.name}`
        this.emit()
        trace(`index start ${doc.id} ${doc.type} (worker slot ${slot.n})`)
        let result: IndexResult
        try {
          result = await this.extract(slot, { id: doc.id, path: doc.path, type: doc.type, thumbPath: thumbPath(doc.id), pdfjsDir: pdfjsDataDir() })
        } catch (e) {
          // E.g. the worker thread could not be created. This document fails; the other workers go on (an
          // exception here used to reject the whole pool and end the run while other workers were still busy).
          trace(`index ${doc.id} could not run: ${(e as Error).message}`)
          console.error('[shelf] indexing could not run', e)
          result = { id: doc.id, ok: false, error: 'The indexer could not start.' }
        }
        this.touch()
        trace(`index end ${doc.id} ok=${result.ok}`)
        if (this.cancelRequested) return
        let outcome: StoreOutcome
        try {
          outcome = this.store(result, doc)
        } catch (e) {
          trace(`index ${doc.id} could not be stored: ${(e as Error).message}`)
          console.error('[shelf] storing an index result failed', e)
          outcome = 'stored'
          result = { id: doc.id, ok: false, error: (e as Error).message }
        }
        inFlight.delete(doc.id)
        if (outcome === 'stale') {
          trace(`index ${doc.id} result discarded: the document changed while it was indexed`)
          continue // still pending: indexed again from its current file
        }
        if (!result.ok) {
          failedThisRun.add(doc.id)
          this.progress.failed++
        }
        this.progress.indexDone++
        total = this.progress.indexDone + countPending() // still pending, including the documents in other workers
        this.progress.indexTotal = total
        this.emit()
        notifyChanged(['documents'])
      }
    }
    // Small jobs do not need several workers (each costs a thread and memory).
    await Promise.all(this.slots.slice(0, Math.max(1, Math.min(this.slots.length, total))).map(work))
  }

  /**
   * Saves a worker's result. `job` is the document as it was when the job started: if it was relinked or its file
   * changed since (a rescan, Re-index), the result describes another file and is discarded ('stale'); the document is
   * left pending so it is indexed again.
   */
  private store(r: IndexResult, job: PendingDoc): StoreOutcome {
    const db = getDb()
    const cur = db.prepare('SELECT path, modified_at, missing, type, fingerprint FROM documents WHERE id = ?').get(r.id) as
      | { path: string; modified_at: number; missing: number; type: DocType; fingerprint: string | null }
      | undefined
    if (!cur) return 'removed' // removed while indexing
    if (cur.path !== job.path || cur.modified_at !== job.modified_at) {
      db.prepare("UPDATE documents SET index_status = 'pending' WHERE id = ?").run(r.id)
      return 'stale'
    }
    db.transaction(() => {
      // Native text is replaced; OCR text is kept unless the file itself changed since it was recognized.
      db.prepare("DELETE FROM doc_pages WHERE doc_id = ? AND source = 'text'").run(r.id)
      const ocr = getOcrRow(r.id)
      if (ocr && (ocr.file_mtime !== cur.modified_at || (cur.fingerprint && r.ok && r.fingerprint && r.fingerprint !== cur.fingerprint))) {
        db.prepare("DELETE FROM doc_pages WHERE doc_id = ? AND source = 'ocr'").run(r.id)
        db.prepare('DELETE FROM ocr_jobs WHERE document_id = ?').run(r.id)
        db.prepare('DELETE FROM ocr_layouts WHERE document_id = ?').run(r.id)
      }
      db.prepare('DELETE FROM ocr_layouts WHERE document_id = ? AND file_mtime <> ?').run(r.id, cur.modified_at)
      if (!r.ok) {
        const missing = r.error === 'File not found.'
        db.prepare("UPDATE documents SET index_status = 'failed', index_error = ?, missing = ? WHERE id = ?").run(
          r.error,
          missing ? 1 : cur.missing,
          r.id
        )
        return
      }
      const ins = db.prepare("INSERT INTO doc_pages (doc_id, page, content, source) VALUES (?, ?, ?, 'text')")
      let len = 0
      r.pages.forEach((text, i) => {
        if (!text) return
        len += text.length
        ins.run(r.id, i + 1, text)
      })
      db.prepare(
        `UPDATE documents SET index_status = ?, index_error = ?, page_count = COALESCE(?, page_count), title = ?,
           author = ?, language = ?, publisher = ?, year = ?, description = ?,
           text_length = ?, indexed_mtime = modified_at, fingerprint = COALESCE(?, fingerprint),
           thumb = CASE WHEN ? THEN ? ELSE thumb END WHERE id = ?`
      ).run(
        len > 0 ? 'indexed' : 'empty',
        len > 0
          ? r.truncated
            ? 'Only the first part of this very large document was indexed.'
            : null
          : cur.type === 'pdf' && r.pageCount
            ? 'No extractable text — this looks like a scanned or image-only PDF.'
            : cur.type === 'image'
              ? 'A picture has no searchable text until you recognize it (OCR).'
              : cur.type === 'cbz'
                ? 'Comic pages are pictures: their text is not searchable.'
                : 'The document is empty.',
        r.pageCount,
        r.title,
        r.author ?? null,
        r.language ?? null,
        r.publisher ?? null,
        r.year ?? null,
        r.description ?? null,
        len,
        r.fingerprint ?? null,
        r.thumb ? 1 : 0,
        Date.now(),
        r.id
      )
    })()
    return 'stored'
  }

  private ensureWorker(slot: Slot): IndexWorker {
    if (slot.worker) return slot.worker
    const w = this.createWorker()
    trace(`worker ${w.threadId} created (slot ${slot.n})`)
    w.on('message', (msg: WorkerMessage) => {
      const job = slot.pendingJob
      if (!('kind' in msg)) trace(`worker ${w.threadId} result id=${msg.id} ok=${msg.ok} current=${slot.worker === w} pending=${Boolean(job)}`)
      if (!job || slot.worker !== w) return
      if ('kind' in msg) {
        job.alive() // heartbeat: the worker is making progress
        return
      }
      clearTimeout(job.timer)
      slot.pendingJob = null
      job.resolve(msg)
    })
    // Only react when the slot's *current* worker dies: a terminated stalled worker exits asynchronously,
    // after its replacement may already be processing the retry.
    w.on('error', (err) => {
      trace(`worker ${w.threadId} error ${String(err)}`)
      console.error('[shelf] indexer worker error', err)
      if (slot.worker !== w) return
      slot.worker = null
      this.failPending(slot, 'The indexer crashed while reading this file.')
    })
    w.on('exit', (code) => {
      trace(`worker ${w.threadId} exit code=${code} current=${slot.worker === w}`)
      if (slot.worker !== w) return
      slot.worker = null
      this.failPending(slot, 'Indexing was interrupted.')
    })
    slot.worker = w
    return w
  }

  private failPending(slot: Slot, error: string): void {
    const job = slot.pendingJob
    if (!job) return
    clearTimeout(job.timer)
    slot.pendingJob = null
    job.resolve({ id: -1, ok: false, error })
  }

  /** Runs one job with a stall watchdog: a silent worker is restarted and the job retried once. */
  private async extract(slot: Slot, job: IndexJob): Promise<IndexResult> {
    const first = await this.extractOnce(slot, job)
    if (!first.ok && first.error === STALLED && !this.cancelRequested) {
      console.warn(`[shelf] indexer stalled on ${job.path}; restarting worker and retrying`)
      const second = await this.extractOnce(slot, job)
      return !second.ok && second.error === STALLED ? { ...second, error: 'Indexing stalled repeatedly on this file and was skipped.' } : second
    }
    return first
  }

  private extractOnce(slot: Slot, job: IndexJob): Promise<IndexResult> {
    if (this.stopTimer) clearTimeout(this.stopTimer)
    const w = this.ensureWorker(slot)
    return new Promise((resolveJob) => {
      const started = Date.now()
      const arm = (): NodeJS.Timeout =>
        setTimeout(() => {
          const w2 = slot.worker
          trace(`job ${job.id} watchdog fired after ${Date.now() - started} ms (worker ${w2?.threadId})`)
          slot.worker = null
          this.failPending(slot, Date.now() - started > this.timeoutMs ? 'Indexing took too long and was stopped.' : STALLED)
          void w2?.terminate()
        }, Math.min(this.stallMs, Math.max(Math.min(1000, this.stallMs), this.timeoutMs - (Date.now() - started))))
      const pending = {
        resolve: (r: IndexResult) => resolveJob(r.id === -1 ? { id: job.id, ok: false, error: r.ok ? 'Unknown error' : r.error } : r),
        timer: arm(),
        alive: () => {
          clearTimeout(pending.timer)
          pending.timer = arm()
        }
      }
      slot.pendingJob = pending
      trace(`job ${job.id} posted to worker ${w.threadId}`)
      w.postMessage(job)
    })
  }

  private terminateWorkers(): void {
    for (const slot of this.slots) {
      const w = slot.worker
      slot.worker = null
      this.failPending(slot, 'Indexing was cancelled.')
      void w?.terminate()
    }
  }

  private stopTimer: NodeJS.Timeout | null = null
  private stopWorkerSoon(): void {
    if (this.stopTimer) clearTimeout(this.stopTimer)
    // Free the workers' memory when idle.
    this.stopTimer = setTimeout(() => {
      if (this.running) return
      for (const slot of this.slots) {
        void slot.worker?.terminate()
        slot.worker = null
      }
    }, this.idleStopMs)
    this.stopTimer.unref?.()
  }

  /* Fingerprint backfill: documents indexed before fingerprints existed (Shelf < 0.7) have none, and are not
     re-indexed while unchanged, so moved-file detection would only have size and date to go on. When the scanner is
     idle, a low-priority pass reads their fingerprints in small batches. It never changes index_status. */

  private scheduleBackfill(): void {
    if (this.backfillDelayMs === null) return
    if (this.backfillTimer) clearTimeout(this.backfillTimer)
    this.backfillTimer = setTimeout(() => {
      this.backfillTimer = null
      if (this.running) return // the run schedules it again when it ends
      // A stopped pass may still be finishing its current file: try again shortly.
      if (this.backfilling) this.scheduleBackfill()
      else void this.backfillFingerprints()
    }, this.backfillDelayMs)
    this.backfillTimer.unref?.()
  }

  private stopBackfill(): void {
    if (this.backfillTimer) clearTimeout(this.backfillTimer)
    this.backfillTimer = null
    this.backfillGen++
  }

  /** Runs one backfill pass now (unless scanning or another pass is running). Returns how many were stored. */
  async backfillFingerprints(): Promise<number> {
    if (this.running || this.backfilling) return 0
    const gen = ++this.backfillGen
    const live = (): boolean => gen === this.backfillGen && !this.running
    this.backfilling = true
    let stored = 0
    try {
      const db = getDb()
      const next = db.prepare(
        `SELECT id, path, size, modified_at FROM documents
         WHERE fingerprint IS NULL AND index_status IN ('indexed', 'empty') AND missing = 0 AND id > ? ORDER BY id LIMIT ?`
      )
      const save = db.prepare('UPDATE documents SET fingerprint = ? WHERE id = ? AND fingerprint IS NULL AND modified_at = ? AND size = ?')
      const fs = createGuardedFs(fsBackend, { timeoutMs: this.fsTimeoutMs, probeMs: 3_000, onEvent: (e) => trace(`fingerprint fs ${e.kind}: ${e.op} ${e.path}`) })
      let after = 0
      while (live()) {
        const rows = next.all(after, this.backfillBatch) as { id: number; path: string; size: number; modified_at: number }[]
        if (!rows.length) break
        for (const r of rows) {
          after = r.id
          if (!live()) break
          try {
            const st = await fs.stat(r.path)
            // A blocked file-system thread pool: stop rather than add to it; the next idle period retries.
            if (fs.mode === 'sync') return stored
            // Changed since it was indexed: the next scan re-indexes it, and indexing stores the fingerprint.
            if (!st.isFile() || st.size !== r.size || Math.floor(st.mtimeMs) !== r.modified_at) continue
            const fp = await withTimeout(fingerprintFileAsync(r.path), this.fsTimeoutMs, 'read', r.path)
            if (fp && live()) stored += save.run(fp, r.id, r.modified_at, r.size).changes
          } catch {
            // Missing, unreadable or unresponsive: leave it; it is tried again in a later pass.
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 50)) // yield between batches
      }
    } catch (e) {
      trace(`fingerprint backfill failed: ${(e as Error).message}`)
    } finally {
      this.backfilling = false
    }
    if (stored) trace(`fingerprint backfill stored ${stored}`)
    return stored
  }

  shutdown(): void {
    this.stopBackfill()
    this.cancelRequested = true
    for (const slot of this.slots) void slot.worker?.terminate()
  }
}

interface PendingDoc {
  id: number
  path: string
  type: DocType
  name: string
  modified_at: number
}

type StoreOutcome = 'stored' | 'removed' | 'stale'

interface Slot {
  /** 1-based, for diagnostics. */
  n: number
  worker: IndexWorker | null
  pendingJob: { resolve: (r: IndexResult) => void; timer: NodeJS.Timeout; alive: () => void } | null
}

export let scanner = new LibraryScanner()

/** Tests only: use a scanner with fake workers. Returns the previous one. */
export function replaceScanner(next: LibraryScanner): LibraryScanner {
  const prev = scanner
  scanner = next
  return prev
}

// Read-only diagnostics hook for the main process (used by scripts/drive.mjs when a scan stalls).
;(globalThis as Record<string, unknown>)['__shelfDiagnostics'] = () => ({ scanner: scanner.debugState(), events: recentEvents() })

/* ---------------------------------------------------------------- Watching */

const watchers = new Map<number, { watcher: FSWatcher; timer: NodeJS.Timeout | null }>()

export function watchFolder(id: number, path: string): void {
  if (watchers.has(id) || !getSettings().autoRefresh) return
  try {
    const schedule = (): void => {
      const entry = watchers.get(id)
      if (!entry) return
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        entry.timer = null
        trace(`watcher: rescan folder ${id}`)
        scanner.enqueueScan(id)
      }, 4000)
    }
    const watcher = watch(path, { recursive: true, persistent: false }, (event, filename) => {
      const name = filename ? String(filename) : ''
      // React to supported files and to directory-level changes (no extension).
      if (name && extname(name) && !docTypeFor(basename(name))) return
      // Windows also reports last-access changes as "change" events — e.g. when Shelf itself lists a folder or
      // reads a file to index it. Additions, deletions and renames arrive as "rename" events, so a "change" on a
      // folder carries no new information, and a "change" on a document matters only if its size or
      // modification time actually changed.
      if (event === 'change' && name && !extname(name)) return
      if (event === 'change' && name && extname(name)) {
        const full = join(path, name)
        const row = getDb().prepare('SELECT size, modified_at AS mtime, missing FROM documents WHERE path = ?').get(full) as
          | { size: number; mtime: number; missing: number }
          | undefined
        if (row && !row.missing) {
          stat(full).then(
            (st) => {
              if (st.size !== row.size || Math.floor(st.mtimeMs) !== row.mtime) schedule()
            },
            () => schedule()
          )
          return
        }
      }
      schedule()
    })
    watcher.on('error', () => unwatch(id))
    watchers.set(id, { watcher, timer: null })
  } catch {
    /* watching is best-effort */
  }
}

export function unwatch(id: number): void {
  const w = watchers.get(id)
  if (!w) return
  if (w.timer) clearTimeout(w.timer)
  w.watcher.close()
  watchers.delete(id)
}

export function applyWatchSetting(): void {
  if (getSettings().autoRefresh) listFolders().forEach((f) => watchFolder(f.id, f.path))
  else [...watchers.keys()].forEach(unwatch)
}

export function stopAllWatchers(): void {
  ;[...watchers.keys()].forEach(unwatch)
}
