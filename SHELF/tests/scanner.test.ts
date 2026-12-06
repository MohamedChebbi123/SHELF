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
const { LibraryScanner, replaceScanner, relinkDocument } = await import('../electron/main/services/library')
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
const textOf = (id: number): string => getDb().prepare("SELECT group_concat(content) FROM doc_pages WHERE doc_id = ? AND source = 'text'").pluck().get(id) as string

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

test('a worker that cannot be started fails that document only; the pool keeps going', async () => {
  folder('lib', 6)
  const pool = fakeWorkers(() => ({ kind: 'ok', ms: 5 }))
  let calls = 0
  const { s } = scanner(() => ({ kind: 'ok' }), {
    createWorker: (() => {
      if (++calls === 2) throw new Error('Worker could not start')
      return pool.create()
    }) as () => never
  })
  s.enqueueAll()
  await s.whenIdle()
  const all = docs()
  assert.equal(all.filter((d) => d.index_status === 'indexed').length, 5)
  assert.equal(all.filter((d) => d.index_status === 'failed').length, 1)
  // Nothing is still being worked on once the scanner says it is idle.
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(docs().filter((d) => d.index_status === 'pending').length, 0)
})

test('a document relinked while it is being indexed is indexed again from its new file', async () => {
  folder('lib', 1)
  const other = join(root, 'elsewhere.txt')
  writeFileSync(other, 'new file')
  let relinked = false
  const { s } = scanner(() => ({ kind: 'ok', ms: 100 }), { workers: 1 })
  s.enqueueAll()
  for (let i = 0; i < 100 && !relinked; i++) {
    await new Promise((r) => setTimeout(r, 10))
    const job = docs()[0]
    if (job && s.debugState().pendingJobs === 1) {
      relinkDocument(job.id, other)
      relinked = true
    }
  }
  assert.ok(relinked)
  await s.whenIdle()
  const [d] = docs()
  assert.equal(d.index_status, 'indexed')
  assert.equal(textOf(d.id), `content of ${other}`, 'the text of the old file was not kept')
})

test('a refresh requested while a scan is being cancelled still runs', async () => {
  const id = folder('lib', 6)
  const { s } = scanner(() => ({ kind: 'slow', ms: 300, beatMs: 50 }))
  s.enqueueScan(id)
  await new Promise((r) => setTimeout(r, 50))
  s.cancel()
  s.enqueueScan(id) // the user clicks Refresh during "Cancelling…"
  await s.whenIdle()
  for (let i = 0; i < 200 && docs().some((d) => d.index_status === 'pending'); i++) await new Promise((r) => setTimeout(r, 20))
  await s.whenIdle()
  assert.ok(docs().every((d) => d.index_status === 'indexed'))
})

test('web pages, images and CSV files are added by folder scans only when turned on; existing entries stay', async () => {
  const dir = join(root, 'mixed')
  mkdirSync(dir, { recursive: true })
  for (const f of ['book.txt', 'page.html', 'old.htm']) writeFileSync(join(dir, f), `<p>${f}</p>`)
  getDb().prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run(dir, 'mixed', Date.now())
  try {
    const { s } = scanner(() => ({ kind: 'ok' }))
    s.enqueueAll()
    await s.whenIdle()
    assert.deepEqual(docs().map((d) => d.name), ['book.txt'], 'off by default')

    setSettings({ scanOptionalTypes: ['html'] })
    s.enqueueAll()
    await s.whenIdle()
    assert.deepEqual(docs().map((d) => d.name), ['book.txt', 'old.htm', 'page.html'])

    setSettings({ scanOptionalTypes: [] })
    s.enqueueAll()
    await s.whenIdle()
    const missing = getDb().prepare("SELECT name FROM documents WHERE missing = 1").pluck().all()
    assert.equal(docs().length, 3, 'turning the type off again removes nothing')
    assert.deepEqual(missing, [], 'and does not mark those files missing')
  } finally {
    setSettings({ scanOptionalTypes: [] })
  }
})
