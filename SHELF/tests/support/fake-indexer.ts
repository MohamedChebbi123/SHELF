// A stand-in for the indexing worker thread, so the scanner's orchestration can be tested without pdf.js.
// Each job's behavior is chosen by `behave(job)`; results come back asynchronously like a real worker's.
import { EventEmitter } from 'node:events'
import type { IndexJob, IndexResult } from '../../electron/main/indexer/protocol'
import type { IndexWorker } from '../../electron/main/services/library'

export type Behavior =
  /** Text "content of <name>" after `ms`. */
  | { kind: 'ok'; ms?: number }
  /** An extraction error, reported normally. */
  | { kind: 'fail'; error: string; ms?: number }
  /** Never answers and sends no heartbeat (a stuck worker). */
  | { kind: 'stall' }
  /** Heartbeats every `beatMs` for `ms`, then answers. */
  | { kind: 'slow'; ms: number; beatMs: number }
  /** The thread dies while working. */
  | { kind: 'crash'; ms?: number }

let nextThreadId = 1

export class FakeWorker extends EventEmitter implements IndexWorker {
  readonly threadId = nextThreadId++
  terminated = false
  readonly jobs: IndexJob[] = []
  private timers = new Set<NodeJS.Timeout>()

  private readonly behave: (job: IndexJob, worker: FakeWorker) => Behavior

  constructor(behave: (job: IndexJob, worker: FakeWorker) => Behavior) {
    super()
    this.behave = behave
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t)
      if (!this.terminated) fn()
    }, ms)
    this.timers.add(t)
  }

  postMessage(job: IndexJob): void {
    this.jobs.push(job)
    const b = this.behave(job, this)
    const ok = (): IndexResult => ({ id: job.id, ok: true, pages: [`content of ${job.path}`], pageCount: 1, title: null, thumb: false, truncated: false })
    switch (b.kind) {
      case 'ok':
        this.later(b.ms ?? 1, () => this.emit('message', ok()))
        break
      case 'fail':
        this.later(b.ms ?? 1, () => this.emit('message', { id: job.id, ok: false, error: b.error }))
        break
      case 'stall':
        break
      case 'slow': {
        const beat = setInterval(() => !this.terminated && this.emit('message', { kind: 'beat' }), b.beatMs)
        this.later(b.ms, () => {
          clearInterval(beat)
          this.emit('message', ok())
        })
        this.timers.add(beat as unknown as NodeJS.Timeout)
        break
      }
      case 'crash':
        this.later(b.ms ?? 1, () => {
          this.emit('error', new Error('boom'))
          this.terminate()
        })
        break
    }
  }

  terminate(): Promise<number> {
    if (!this.terminated) {
      this.terminated = true
      for (const t of this.timers) clearTimeout(t)
      this.timers.clear()
      setImmediate(() => this.emit('exit', 1))
    }
    return Promise.resolve(1)
  }
}

/** A worker factory that records every worker it creates. */
export function fakeWorkers(behave: (job: IndexJob, worker: FakeWorker) => Behavior = () => ({ kind: 'ok' })): {
  create: () => FakeWorker
  created: FakeWorker[]
} {
  const created: FakeWorker[] = []
  return {
    created,
    create: () => {
      const w = new FakeWorker(behave)
      created.push(w)
      return w
    }
  }
}
