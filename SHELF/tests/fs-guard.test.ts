// The scanner's file-system guard: no fs call may hang a scan forever (regression for the rescan stall).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Dirent, Stats } from 'node:fs'
import { createGuardedFs, FsTimeoutError, withTimeout, type FsBackend, type GuardEvent } from '../electron/main/services/fsGuard'

const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
const fakeStat = { size: 42 } as Stats
const fakeDir = [{ name: 'a.pdf' }] as Dirent[]

function backend(over: Partial<FsBackend> = {}): FsBackend & { syncCalls: number } {
  const b = {
    syncCalls: 0,
    readdir: async () => fakeDir,
    stat: async () => fakeStat,
    readdirSync: () => {
      b.syncCalls++
      return fakeDir
    },
    statSync: () => {
      b.syncCalls++
      return fakeStat
    },
    probe: async () => true,
    ...over
  }
  return b
}

test('withTimeout settles with the value, the error, or a timeout', async () => {
  assert.equal(await withTimeout(Promise.resolve(1), 50, 'op', 'p'), 1)
  await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 50, 'op', 'p'), /boom/)
  await assert.rejects(withTimeout(never(), 20, 'stat', 'C:/x'), (e) => e instanceof FsTimeoutError && e.op === 'stat')
})

test('healthy file system: calls pass through asynchronously', async () => {
  const b = backend()
  const fs = createGuardedFs(b, { timeoutMs: 50, probeMs: 20 })
  assert.equal((await fs.stat('C:/lib/a.pdf')).size, 42)
  assert.equal((await fs.readdir('C:/lib')).length, 1)
  assert.equal(fs.mode, 'async')
  assert.equal(b.syncCalls, 0)
})

test('one unresponsive path is skipped (with an event) while the thread pool is healthy', async () => {
  const events: GuardEvent[] = []
  const b = backend({ stat: (p) => (p.includes('slow') ? never() : Promise.resolve(fakeStat)) })
  const fs = createGuardedFs(b, { timeoutMs: 30, probeMs: 30, onEvent: (e) => events.push(e) })
  await assert.rejects(fs.stat('Z:/slow/share.pdf'), FsTimeoutError)
  assert.deepEqual(
    events.map((e) => e.kind),
    ['timeout', 'path-unresponsive']
  )
  // Other paths keep working asynchronously.
  assert.equal((await fs.stat('C:/lib/a.pdf')).size, 42)
  assert.equal(fs.mode, 'async')
})

test('a blocked thread pool switches the scan to synchronous calls so it still completes', async () => {
  const events: GuardEvent[] = []
  const b = backend({ readdir: never, stat: never, probe: never })
  const fs = createGuardedFs(b, { timeoutMs: 30, probeMs: 30, onEvent: (e) => events.push(e) })
  assert.equal((await fs.readdir('C:/lib')).length, 1)
  assert.equal(fs.mode, 'sync')
  assert.equal((await fs.stat('C:/lib/a.pdf')).size, 42)
  assert.equal(b.syncCalls, 2)
  assert.deepEqual(
    events.map((e) => e.kind),
    ['timeout', 'pool-blocked']
  )
})

test('ordinary errors (missing file, access denied) are not treated as timeouts', async () => {
  const err = Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const fs = createGuardedFs(backend({ stat: () => Promise.reject(err) }), { timeoutMs: 50, probeMs: 20 })
  await assert.rejects(fs.stat('C:/gone.pdf'), (e) => e === err)
  assert.equal(fs.mode, 'async')
})
