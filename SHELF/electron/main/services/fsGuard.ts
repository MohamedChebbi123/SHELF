// Bounded file-system access for the library scanner.
//
// Async fs calls run on Node's shared libuv thread pool (4 threads, also used by the indexer and OCR worker
// threads). A call that never settles — an unresponsive network path, or a starved pool — would otherwise hang
// a scan forever. Every call here is bounded by a timeout. When one times out, a probe on a known-good local
// path tells the two cases apart:
//   - the probe answers  → only this path is unresponsive: it is skipped and reported;
//   - the probe also hangs → the thread pool itself is blocked: the scan continues with synchronous calls
//     (which do not use the pool), so it still completes, and the event is reported.
import type { Dirent, Stats } from 'node:fs'

export class FsTimeoutError extends Error {
  readonly op: string
  readonly path: string
  readonly ms: number
  constructor(op: string, path: string, ms: number) {
    super(`The file system did not respond within ${Math.round(ms / 1000)} s (${op} ${path}).`)
    this.name = 'FsTimeoutError'
    this.op = op
    this.path = path
    this.ms = ms
  }
}

/** Resolves/rejects like `p`, or rejects with FsTimeoutError after `ms`. The original call is left to finish on its own. */
export function withTimeout<T>(p: Promise<T>, ms: number, op: string, path: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new FsTimeoutError(op, path, ms)), ms)
  })
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

export interface FsBackend {
  readdir(path: string): Promise<Dirent[]>
  stat(path: string): Promise<Stats>
  readdirSync(path: string): Dirent[]
  statSync(path: string): Stats
  /** A quick call on a path known to be local and healthy (e.g. the app's data folder). */
  probe(): Promise<unknown>
}

export interface GuardEvent {
  kind: 'timeout' | 'pool-blocked' | 'path-unresponsive'
  op: string
  path: string
  ms: number
}

export interface GuardedFs {
  readdir(path: string): Promise<Dirent[]>
  stat(path: string): Promise<Stats>
  /** 'async' normally; 'sync' after the thread pool was found blocked during this scan. */
  readonly mode: 'async' | 'sync'
}

export function createGuardedFs(
  backend: FsBackend,
  opts: { timeoutMs: number; probeMs: number; onEvent?: (e: GuardEvent) => void; startSync?: boolean }
): GuardedFs {
  let mode: 'async' | 'sync' = opts.startSync ? 'sync' : 'async'

  async function guarded<T>(op: string, path: string, run: () => Promise<T>, runSync: () => T): Promise<T> {
    if (mode === 'sync') return runSync()
    try {
      return await withTimeout(run(), opts.timeoutMs, op, path)
    } catch (e) {
      if (!(e instanceof FsTimeoutError)) throw e
      opts.onEvent?.({ kind: 'timeout', op, path, ms: opts.timeoutMs })
      const poolAlive = await withTimeout(backend.probe(), opts.probeMs, 'probe', '<app data>').then(
        () => true,
        () => false
      )
      if (poolAlive) {
        opts.onEvent?.({ kind: 'path-unresponsive', op, path, ms: opts.timeoutMs })
        throw e // the caller skips this path and records the error
      }
      mode = 'sync'
      opts.onEvent?.({ kind: 'pool-blocked', op, path, ms: opts.timeoutMs })
      return runSync()
    }
  }

  return {
    readdir: (path) => guarded('readdir', path, () => backend.readdir(path), () => backend.readdirSync(path)),
    stat: (path) => guarded('stat', path, () => backend.stat(path), () => backend.statSync(path)),
    get mode() {
      return mode
    }
  }
}
