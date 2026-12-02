// Backup and restore of everything Shelf stores about a library: the database (folders, documents, highlights,
// notes, tags, collections, bookmarks, progress, statistics, settings, themes), thumbnails and theme backgrounds.
// The user's documents themselves are never part of a backup.
//
// A backup is a zip file (.shelfbackup):
//   manifest.json     what made it and when
//   shelf.db          a consistent snapshot (VACUUM INTO), taken while Shelf keeps running
//   thumbnails/*.jpg  covers and page previews
//   backgrounds/*     Appearance Studio background images
//
// Restoring never replaces the open database. The backup is validated and staged in <userData>/restore-pending,
// and applied by applyPendingRestore() on the next start, before the database is opened. The previous library
// is kept as shelf.db.before-restore.bak.
import Database from 'better-sqlite3'
import JSZip from 'jszip'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { t as tx } from '../../../shared/i18n'
import { MIGRATIONS } from '../db/migrations'

export const BACKUP_EXTENSION = 'shelfbackup'
const FORMAT = 1
const PENDING_DIR = 'restore-pending'
const SAFE_NAME = /^[\w.-]{1,128}$/
const DIRS = ['thumbnails', 'backgrounds'] as const

export interface BackupManifest {
  format: number
  app: 'Shelf'
  appVersion: string
  schemaVersion: number
  createdAt: number
  documents: number
  highlights: number
  notes: number
}

export interface BackupSummary {
  createdAt: number
  appVersion: string
  documents: number
  highlights: number
  notes: number
}

const count = (db: Database.Database, table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

function listFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => SAFE_NAME.test(f) && statSync(join(dir, f)).isFile())
  } catch {
    return []
  }
}

/** Writes a backup of the open database and the user-data folders to `outFile`. */
export async function createBackup(db: Database.Database, userData: string, outFile: string, appVersion: string): Promise<BackupSummary> {
  const snapshot = join(tmpdir(), `shelf-backup-${process.pid}-${Date.now()}.db`)
  try {
    db.exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`)
    const manifest: BackupManifest = {
      format: FORMAT,
      app: 'Shelf',
      appVersion,
      schemaVersion: db.pragma('user_version', { simple: true }) as number,
      createdAt: Date.now(),
      documents: count(db, 'documents'),
      highlights: count(db, 'highlights'),
      notes: count(db, 'document_notes')
    }
    const zip = new JSZip()
    zip.file('manifest.json', JSON.stringify(manifest, null, 2))
    zip.file('shelf.db', readFileSync(snapshot), { compression: 'DEFLATE', compressionOptions: { level: 6 } })
    for (const dir of DIRS) {
      for (const f of listFiles(join(userData, dir))) zip.file(`${dir}/${f}`, readFileSync(join(userData, dir, f)), { compression: 'STORE' })
    }
    const partial = `${outFile}.partial`
    await pipeline(zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true }), createWriteStream(partial))
    renameSync(partial, outFile)
    return { createdAt: manifest.createdAt, appVersion, documents: manifest.documents, highlights: manifest.highlights, notes: manifest.notes }
  } finally {
    rmSync(snapshot, { force: true })
  }
}

/**
 * Validates a backup file and stages it for the next start. Throws a user-readable error if the file is not a
 * Shelf backup, is damaged, or was made by a newer Shelf.
 */
export async function stageRestore(backupFile: string, userData: string): Promise<BackupSummary> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(readFileSync(backupFile))
  } catch {
    throw new Error(tx('This file is not a Shelf backup.'))
  }
  const manifestFile = zip.file('manifest.json')
  const dbFile = zip.file('shelf.db')
  if (!manifestFile || !dbFile) throw new Error(tx('This file is not a Shelf backup.'))
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(await manifestFile.async('string')) as BackupManifest
  } catch {
    throw new Error(tx('This backup is damaged (unreadable manifest).'))
  }
  if (manifest.app !== 'Shelf' || typeof manifest.format !== 'number') throw new Error(tx('This file is not a Shelf backup.'))
  if (manifest.format > FORMAT) throw new Error(tx('This backup was made by a newer version of Shelf. Update Shelf to restore it.'))

  const pending = join(userData, PENDING_DIR)
  rmSync(pending, { recursive: true, force: true })
  mkdirSync(pending, { recursive: true })
  try {
    const stagedDb = join(pending, 'shelf.db')
    writeFileSync(stagedDb, await dbFile.async('nodebuffer'))
    checkDatabase(stagedDb)
    for (const dir of DIRS) {
      mkdirSync(join(pending, dir), { recursive: true })
      for (const entry of Object.values(zip.files)) {
        if (entry.dir || !entry.name.startsWith(`${dir}/`)) continue
        const name = entry.name.slice(dir.length + 1)
        // Only plain file names directly inside the folder: never paths that could escape it.
        if (!SAFE_NAME.test(name)) continue
        writeFileSync(join(pending, dir, name), await entry.async('nodebuffer'))
      }
    }
    writeFileSync(join(pending, 'ready'), String(Date.now()))
  } catch (e) {
    rmSync(pending, { recursive: true, force: true })
    throw e
  }
  return { createdAt: manifest.createdAt, appVersion: manifest.appVersion, documents: manifest.documents, highlights: manifest.highlights, notes: manifest.notes }
}

/** A finding of checkDatabase(), worded for the user. */
class BackupCheckError extends Error {}

function checkDatabase(file: string): void {
  let db: Database.Database | null = null
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
    const version = db.pragma('user_version', { simple: true }) as number
    if (version > MIGRATIONS.length) throw new BackupCheckError(tx('This backup was made by a newer version of Shelf. Update Shelf to restore it.'))
    if (version < 1) throw new BackupCheckError(tx('This backup is damaged (empty library).'))
    if (db.pragma('quick_check', { simple: true }) !== 'ok') throw new BackupCheckError(tx('This backup is damaged (database check failed).'))
    db.prepare('SELECT COUNT(*) FROM documents').get()
  } catch (e) {
    // Our own messages are already user-readable (and translated); anything else from SQLite is not.
    throw e instanceof BackupCheckError ? e : new Error(tx('This backup is damaged (the library database cannot be read).'))
  } finally {
    db?.close()
  }
}

/** Removes a staged restore that has not been applied yet. */
export function cancelPendingRestore(userData: string): void {
  rmSync(join(userData, PENDING_DIR), { recursive: true, force: true })
}

/**
 * Applies a staged restore. Must run before the database is opened. Returns true if a restore was applied.
 * The previous database is kept as shelf.db.before-restore.bak (with its -wal/-shm files, if any).
 */
export function applyPendingRestore(userData: string): boolean {
  const pending = join(userData, PENDING_DIR)
  if (!existsSync(join(pending, 'ready')) || !existsSync(join(pending, 'shelf.db'))) {
    if (existsSync(pending)) rmSync(pending, { recursive: true, force: true })
    return false
  }
  const db = join(userData, 'shelf.db')
  const keep = join(userData, 'shelf.db.before-restore.bak')
  const moved: string[] = []
  try {
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(keep + suffix, { force: true })
      if (existsSync(db + suffix)) {
        renameSync(db + suffix, keep + suffix)
        moved.push(suffix)
      }
    }
    renameSync(join(pending, 'shelf.db'), db)
  } catch (e) {
    // Put the current library back exactly as it was; the staged backup is discarded.
    for (const suffix of moved) {
      try {
        rmSync(db + suffix, { force: true })
        renameSync(keep + suffix, db + suffix)
      } catch {
        /* leave the .bak in place rather than lose it */
      }
    }
    rmSync(pending, { recursive: true, force: true })
    throw e
  }

  // Thumbnails belong to the restored library's document ids: replace them. Backgrounds are content-named: merge.
  const thumbs = join(userData, 'thumbnails')
  rmSync(thumbs, { recursive: true, force: true })
  mkdirSync(thumbs, { recursive: true })
  for (const f of listFiles(join(pending, 'thumbnails'))) renameSync(join(pending, 'thumbnails', f), join(thumbs, f))
  const bgs = join(userData, 'backgrounds')
  mkdirSync(bgs, { recursive: true })
  for (const f of listFiles(join(pending, 'backgrounds'))) {
    if (!existsSync(join(bgs, f))) copyFileSync(join(pending, 'backgrounds', f), join(bgs, f))
  }
  rmSync(pending, { recursive: true, force: true })
  return true
}

export const defaultBackupName = (now = new Date()): string =>
  `Shelf backup ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.${BACKUP_EXTENSION}`

