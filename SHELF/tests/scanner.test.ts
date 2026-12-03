// LibraryScanner orchestration: worker pool, stall watchdog, cancellation, per-folder failures and races.
// Workers are fakes (tests/support/fake-indexer.ts); folders are real temp directories.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'

// Read when library.ts loads: async fs calls on paths containing this never settle (see fsBackend).
process.env['SHELF_TEST_FS_STALL'] = 'stalled-folder'

const { app } = await import('electron')
const { closeDatabase, getDb, openDatabase } = await import('../electron/main/db/database')
const { LibraryScanner, replaceScanner } = await import('../electron/main/services/library')
const { setSettings } = await import('../electron/main/services/settings')
const { fakeWorkers } = await import('./support/fake-indexer')
type Behavior = import('./support/fake-indexer').Behavior
type IndexJob = import('../electron/main/indexer/protocol').IndexJob

let userData: string
let root: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-scanner-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
  setSettings({ autoRefresh: false })
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

beforeEach(() => {
  getDb().exec('DELETE FROM documents; DELETE FROM folders;')
  root = mkdtempSync(join(userData, 'run-'))
})

/** A library folder with `n` text files named f00.txt, f01.txt… */
function folder(name: string, n: number): number {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < n; i++) writeFileSync(join(dir, `f${String(i).padStart(2, '0')}.txt`), `file ${i} of ${name}`.repeat(i + 1))
  return Number(getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(dir, name, Date.now()).lastInsertRowid)
}

const docs = (): { id: number; name: string; index_status: string; index_error: string | null }[] =>
  getDb().prepare('SELECT id, name, index_status, index_error FROM documents ORDER BY name').all() as never
const statusOf = (name: string): { index_status: string; index_error: string | null } =>
  getDb().prepare('SELECT index_status, index_error FROM documents WHERE name = ?').get(name) as never

function scanner(behave: (job: IndexJob) => Behavior, o: { workers?: number; stallMs?: number; createWorker?: () => never } = {}) {
  const pool = fakeWorkers(behave)
  const s = new LibraryScanner({
    workers: o.workers ?? 3,
    createWorker: o.createWorker ?? pool.create,
    stallMs: o.stallMs ?? 150,
    timeoutMs: 60_000,
    idleStopMs: 10,
    backfillDelayMs: null,
    fsTimeoutMs: 200
  })
  replaceScanner(s)
  return { s, pool }
}

const name = (job: IndexJob): string => job.path.split(/[\\/]/).pop()!

test('a stalled worker is restarted and the job retried once; a second stall fails the document', async () => {
  folder('lib', 3)
  const tries = new Map<string, number>()
  const { s, pool } = scanner((job) => {
    const n = name(job)
    tries.set(n, (tries.get(n) ?? 0) + 1)
    if (n === 'f00.txt') return { kind: 'stall' } // always
    if (n === 'f01.txt' && tries.get(n) === 1) return { kind: 'stall' } // once (like SHELF_TEST_STALL_ONCE)
    return { kind: 'ok' }
  }, { workers: 1 })
  s.enqueueAll()
  await s.whenIdle()
  assert.deepEqual(statusOf('f00.txt'), { index_status: 'failed', index_error: 'Indexing stalled repeatedly on this file and was skipped.' })
  assert.equal(statusOf('f01.txt').index_status, 'indexed')
  assert.equal(statusOf('f02.txt').index_status, 'indexed')
  assert.equal(tries.get('f00.txt'), 2, 'retried exactly once')
  assert.equal(tries.get('f01.txt'), 2)
  // Every stall replaced the worker: 1 initial + 3 stalls.
  assert.equal(pool.created.length, 4)
  assert.ok(pool.created.slice(0, 3).every((w) => w.terminated), 'stalled workers are terminated')
})

test('a slow document that keeps sending heartbeats is not treated as stalled', async () => {
  folder('lib', 2)
  const { s, pool } = scanner((job) => (name(job) === 'f00.txt' ? { kind: 'slow', ms: 600, beatMs: 50 } : { kind: 'ok' }), { workers: 1 })
  s.enqueueAll()
  await s.whenIdle()
  assert.deepEqual(docs().map((d) => d.index_status), ['indexed', 'indexed'])
  assert.equal(pool.created.length, 1)
})

test('cancelling terminates every worker and leaves unfinished documents pending', async () => {
  folder('lib', 12)
  const { s, pool } = scanner(() => ({ kind: 'slow', ms: 400, beatMs: 50 }))
  s.enqueueAll()
  for (let i = 0; i < 100 && pool.created.length < 3; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(pool.created.length, 3, 'three workers in parallel')
  s.cancel()
  await s.whenIdle()
  assert.ok(pool.created.every((w) => w.terminated))
  const all = docs()
  assert.equal(all.length, 12)
  assert.ok(all.every((d) => d.index_status === 'pending' && d.index_error === null), JSON.stringify(all))
  assert.equal(s.status().operation, 'Cancelled')
})

test('one failing folder does not stop the others', async () => {
  const missing = Number(getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(join(root, 'gone'), 'gone', 1).lastInsertRowid)
  folder('stalled-folder', 2) // its directory listing never answers
  folder('good', 3)
  const { s } = scanner(() => ({ kind: 'ok' }))
  s.enqueueAll()
  await s.whenIdle()
  assert.equal(getDb().prepare('SELECT missing FROM folders WHERE id = ?').pluck().get(missing), 1)
  assert.deepEqual(docs().map((d) => `${d.name}:${d.index_status}`), ['f00.txt:indexed', 'f01.txt:indexed', 'f02.txt:indexed'])
})

test('with three workers, every pending document is indexed exactly once and ends in one terminal state', async () => {
  folder('a', 15)
  folder('b', 15)
  const seen = new Map<number, number>()
  const { s, pool } = scanner((job) => {
    seen.set(job.id, (seen.get(job.id) ?? 0) + 1)
    const n = Number(name(job).slice(1, 3))
    if (n % 7 === 3) return { kind: 'fail', error: 'Broken file.', ms: 5 }
    if (n === 11 && job.path.includes(`${sep}a${sep}`)) return { kind: 'crash', ms: 5 }
    return { kind: 'ok', ms: 1 + ((n * 13) % 17) }
  })
  s.enqueueAll()
  await s.whenIdle()
  const all = docs()
  assert.equal(all.length, 30)
  assert.ok(all.every((d) => ['indexed', 'failed'].includes(d.index_status)), JSON.stringify(all.filter((d) => !['indexed', 'failed'].includes(d.index_status))))
  assert.ok([...seen.values()].every((n) => n === 1), 'no document was given to two workers')
  assert.equal(seen.size, 30)
  assert.ok(pool.created.length >= 3)
  assert.equal(all.filter((d) => d.index_status === 'failed').length, 2 * 2 + 1) // f03, f10 in each folder + a/f11 crash
  assert.equal(statusOf('f03.txt').index_error, 'Broken file.')
})
