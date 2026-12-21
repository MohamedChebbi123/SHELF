// Backup and restore: a full round trip through real files, and the cases a restore must refuse.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import JSZip from 'jszip'
import { migrate } from '../electron/main/db/database'
import { MIGRATIONS } from '../electron/main/db/migrations'
import { applyPendingRestore, cancelPendingRestore, createBackup, stageRestore } from '../electron/main/services/backup'

function library(dir: string, label: string): Database.Database {
  mkdirSync(dir, { recursive: true })
  const db = new Database(join(dir, 'shelf.db'))
  migrate(db, join(dir, 'unused'))
  const now = Date.now()
  db.prepare("INSERT INTO documents (path, name, type, added_at) VALUES (?, ?, 'pdf', ?)").run(`C:\\docs\\${label}.pdf`, `${label}.pdf`, now)
  db.prepare("INSERT INTO highlights (document_id, page, location, text, color, created_at, updated_at) VALUES (1, 3, '{}', ?, 'yellow', ?, ?)").run(
    `${label} highlight`,
    now,
    now
  )
  db.prepare('INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (1, ?, ?, ?)').run(`${label} note`, now, now)
  return db
}

function withDirs(fn: (root: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const root = mkdtempSync(join(tmpdir(), 'shelf-backup-'))
    try {
      await fn(root)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
}

test(
  'a backup restores highlights, notes, OCR work and layouts, thumbnails and backgrounds into another library',
  withDirs(async (root) => {
    const source = join(root, 'source')
    const db = library(source, 'Original')
    db.exec(`INSERT INTO doc_pages (doc_id, page, content, source) VALUES (1, 1, 'recognized phrase', 'ocr');
      INSERT INTO ocr_jobs(document_id, status, language, pages_total, pages_done, file_mtime, created_at, updated_at)
        VALUES (1, 'queued', 'eng', 2, 1, 0, 1, 1);
      INSERT INTO ocr_pages(document_id, page, state) VALUES (1, 1, 'completed'), (1, 2, 'pending');
      INSERT INTO ocr_layouts(document_id, page, file_mtime, data) VALUES (1, 1, 0, '{"width":1200,"height":800}');`)
    mkdirSync(join(source, 'thumbnails'))
    writeFileSync(join(source, 'thumbnails', '1.jpg'), 'thumb-of-original')
    mkdirSync(join(source, 'backgrounds'))
    writeFileSync(join(source, 'backgrounds', '0123456789abcdef.png'), 'bg')

    const file = join(root, 'Shelf backup.shelfbackup')
    const summary = await createBackup(db, source, file, '0.4.0')
    db.close()
    assert.deepEqual([summary.documents, summary.highlights, summary.notes], [1, 1, 1])
    assert.ok(!existsSync(`${file}.partial`))

    // A different library on "another computer", with its own thumbnail that must not survive.
    const target = join(root, 'target')
    library(target, 'Other').close()
    mkdirSync(join(target, 'thumbnails'))
    writeFileSync(join(target, 'thumbnails', '1.jpg'), 'thumb-of-other')

    const staged = await stageRestore(file, target)
    assert.equal(staged.highlights, 1)
    assert.equal(applyPendingRestore(target), true)

    const restored = new Database(join(target, 'shelf.db'), { readonly: true })
    assert.equal((restored.prepare('SELECT text FROM highlights').get() as { text: string }).text, 'Original highlight')
    assert.equal((restored.prepare('SELECT body FROM document_notes').get() as { body: string }).body, 'Original note')
    assert.equal(restored.prepare("SELECT content FROM doc_pages WHERE source = 'ocr'").pluck().get(), 'recognized phrase')
    assert.equal(restored.prepare('SELECT state FROM ocr_pages WHERE page = 2').pluck().get(), 'pending')
    assert.equal(restored.prepare('SELECT data FROM ocr_layouts WHERE page = 1').pluck().get(), '{"width":1200,"height":800}')
    restored.close()
    assert.equal(readFileSync(join(target, 'thumbnails', '1.jpg'), 'utf8'), 'thumb-of-original')
    assert.ok(existsSync(join(target, 'backgrounds', '0123456789abcdef.png')))
    assert.ok(!existsSync(join(target, 'restore-pending')))

    // The replaced library is kept.
    const previous = new Database(join(target, 'shelf.db.before-restore.bak'), { readonly: true })
    assert.equal((previous.prepare('SELECT text FROM highlights').get() as { text: string }).text, 'Other highlight')
    previous.close()

    // Nothing staged: starting again changes nothing.
    assert.equal(applyPendingRestore(target), false)
  })
)

test(
  'a file that is not a Shelf backup is refused and nothing is staged',
  withDirs(async (root) => {
    const notZip = join(root, 'notes.shelfbackup')
    writeFileSync(notZip, 'hello')
    await assert.rejects(stageRestore(notZip, root), /not a Shelf backup/)

    const otherZip = join(root, 'other.shelfbackup')
    const zip = new JSZip()
    zip.file('readme.txt', 'x')
    writeFileSync(otherZip, await zip.generateAsync({ type: 'nodebuffer' }))
    await assert.rejects(stageRestore(otherZip, root), /not a Shelf backup/)
    assert.ok(!existsSync(join(root, 'restore-pending')))
  })
)

test(
  'a backup from a newer Shelf, or with a damaged database, is refused',
  withDirs(async (root) => {
    const newer = new JSZip()
    newer.file('manifest.json', JSON.stringify({ format: 99, app: 'Shelf' }))
    newer.file('shelf.db', 'x')
    writeFileSync(join(root, 'newer.shelfbackup'), await newer.generateAsync({ type: 'nodebuffer' }))
    await assert.rejects(stageRestore(join(root, 'newer.shelfbackup'), root), /newer version of Shelf/)

    const future = join(root, 'future.db')
    const fdb = new Database(future)
    fdb.pragma(`user_version = ${MIGRATIONS.length + 1}`)
    fdb.close()
    const newerSchema = new JSZip()
    newerSchema.file('manifest.json', JSON.stringify({ format: 1, app: 'Shelf' }))
    newerSchema.file('shelf.db', readFileSync(future))
    writeFileSync(join(root, 'schema.shelfbackup'), await newerSchema.generateAsync({ type: 'nodebuffer' }))
    await assert.rejects(stageRestore(join(root, 'schema.shelfbackup'), root), /newer version of Shelf/)

    const damaged = new JSZip()
    damaged.file('manifest.json', JSON.stringify({ format: 1, app: 'Shelf' }))
    damaged.file('shelf.db', 'this is not a database')
    writeFileSync(join(root, 'damaged.shelfbackup'), await damaged.generateAsync({ type: 'nodebuffer' }))
    await assert.rejects(stageRestore(join(root, 'damaged.shelfbackup'), root), /damaged/)
    assert.ok(!existsSync(join(root, 'restore-pending')))
  })
)

test(
  'file names that try to leave the backup folders are ignored',
  withDirs(async (root) => {
    const source = join(root, 'source')
    const db = library(source, 'Original')
    const file = join(root, 'b.shelfbackup')
    await createBackup(db, source, file, '0.4.0')
    db.close()

    const zip = await JSZip.loadAsync(readFileSync(file))
    zip.file('thumbnails/../../escaped.txt', 'bad')
    zip.file('backgrounds/sub/inner.png', 'bad')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))

    const target = join(root, 'target')
    mkdirSync(target)
    await stageRestore(file, target)
    applyPendingRestore(target)
    assert.ok(!existsSync(join(root, 'escaped.txt')))
    assert.ok(!existsSync(join(target, 'escaped.txt')))
    assert.deepEqual(readdirSync(join(target, 'backgrounds')), [])
  })
)

test(
  'a cancelled restore leaves the library untouched',
  withDirs(async (root) => {
    const source = join(root, 'source')
    const db = library(source, 'Original')
    const file = join(root, 'b.shelfbackup')
    await createBackup(db, source, file, '0.4.0')
    db.close()

    const target = join(root, 'target')
    library(target, 'Other').close()
    await stageRestore(file, target)
    cancelPendingRestore(target)
    assert.equal(applyPendingRestore(target), false)
    const still = new Database(join(target, 'shelf.db'), { readonly: true })
    assert.equal((still.prepare('SELECT text FROM highlights').get() as { text: string }).text, 'Other highlight')
    still.close()
  })
)
