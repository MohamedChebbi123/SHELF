// Documents indexed before fingerprints existed get one from a low-priority pass while the scanner is idle.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { LibraryScanner } from '../electron/main/services/library'
import { fingerprintFile, fingerprintFileAsync } from '../electron/main/services/fingerprint'
import { fakeWorkers } from './support/fake-indexer'

let userData: string
let dir: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-backfill-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

/** A document as Shelf 0.6 left it: indexed, no fingerprint. */
function legacyDoc(name: string, content: string | null, o: { status?: string; sizeDelta?: number } = {}): number {
  const path = join(dir, name)
  let size = 10
  let mtime = 1
  if (content !== null) {
    writeFileSync(path, content)
    const st = statSync(path)
    size = st.size + (o.sizeDelta ?? 0)
    mtime = Math.floor(st.mtimeMs)
  }
  return Number(
    getDb()
      .prepare(
        `INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status, indexed_mtime)
         VALUES (?, '', ?, 'txt', ?, ?, 1, ?, ?)`
      )
      .run(path, name, size, mtime, o.status ?? 'indexed', mtime).lastInsertRowid
  )
}

const row = (id: number): { fingerprint: string | null; index_status: string } =>
  getDb().prepare('SELECT fingerprint, index_status FROM documents WHERE id = ?').get(id) as { fingerprint: string | null; index_status: string }

beforeEach(() => {
  getDb().exec('DELETE FROM documents')
  dir = mkdtempSync(join(userData, 'files-'))
})

const newScanner = (): LibraryScanner =>
  new LibraryScanner({ workers: 1, createWorker: fakeWorkers().create, idleStopMs: 10, backfillDelayMs: null, backfillBatch: 2 })

test('the async fingerprint equals the one the indexer stores', async () => {
  const p = join(dir, 'big.txt')
  writeFileSync(p, 'x'.repeat(200_000) + 'end')
  assert.equal(await fingerprintFileAsync(p), fingerprintFile(p))
  assert.equal(await fingerprintFileAsync(join(dir, 'nope.txt')), null)
})

test('indexed documents without a fingerprint get one; index status is untouched', async () => {
  const ok = [legacyDoc('a.txt', 'alpha'), legacyDoc('b.txt', 'bravo'), legacyDoc('c.txt', 'charlie'), legacyDoc('e.txt', '', { status: 'empty' })]
  const gone = legacyDoc('gone.txt', null)
  const changed = legacyDoc('changed.txt', 'changed', { sizeDelta: 1 }) // differs from what was indexed
  const pending = legacyDoc('pending.txt', 'pending', { status: 'pending' })
  const stored = await newScanner().backfillFingerprints()
  assert.equal(stored, ok.length)
  for (const id of ok) {
    const r = row(id)
    assert.equal(r.fingerprint, fingerprintFile(getDb().prepare('SELECT path FROM documents WHERE id = ?').pluck().get(id) as string))
  }
  assert.deepEqual(ok.map((id) => row(id).index_status), ['indexed', 'indexed', 'indexed', 'empty'])
  for (const id of [gone, changed, pending]) assert.equal(row(id).fingerprint, null)
  assert.equal(row(pending).index_status, 'pending')
  // A second pass has nothing left to do.
  assert.equal(await newScanner().backfillFingerprints(), 0)
})

test('cancelling (scan:cancel) or quitting stops a pass', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => legacyDoc(`d${i}.txt`, `doc ${i}`))
  const s = newScanner()
  const pass = s.backfillFingerprints()
  s.cancel() // also when no scan is running
  assert.ok((await pass) < ids.length)
  const s2 = newScanner()
  const pass2 = s2.backfillFingerprints()
  s2.shutdown()
  await pass2
  assert.ok(ids.some((id) => row(id).fingerprint === null), 'stopped before finishing')
})

test('a scan takes priority: starting one stops the pass, which resumes when the scanner is idle again', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => legacyDoc(`s${i}.txt`, `doc ${i}`))
  const s = new LibraryScanner({ workers: 1, createWorker: fakeWorkers().create, idleStopMs: 10, backfillDelayMs: 1, backfillBatch: 2 })
  const pass = s.backfillFingerprints()
  s.kickIndexing() // a run starts (nothing to index)
  assert.ok((await pass) < ids.length)
  await s.whenIdle()
  // After the run, the backfill is scheduled again and completes.
  for (let i = 0; i < 100 && ids.some((id) => row(id).fingerprint === null); i++) await new Promise((r) => setTimeout(r, 20))
  assert.ok(ids.every((id) => row(id).fingerprint !== null))
})
