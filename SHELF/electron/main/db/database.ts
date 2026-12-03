import Database from 'better-sqlite3'
import { app } from 'electron'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { t as tx } from '../../../shared/i18n'
import { MIGRATIONS } from './migrations'

let db: Database.Database | null = null

export function dbPath(): string {
  return join(app.getPath('userData'), 'shelf.db')
}

export function openDatabase(): Database.Database {
  if (db) return db
  const instance = new Database(dbPath())
  instance.pragma('journal_mode = WAL')
  instance.pragma('synchronous = NORMAL')
  instance.pragma('foreign_keys = ON')
  instance.pragma('busy_timeout = 5000')
  registerFunctions(instance)
  migrate(instance)
  db = instance
  return instance
}

/** SQL functions Shelf's queries use. */
export function registerFunctions(instance: Database.Database): void {
  // Sort key that ignores case and accents ("Émile" sorts with "Emile"; NOCASE only folds ASCII).
  instance.function('fold', { deterministic: true }, (s: unknown) =>
    typeof s === 'string' ? s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() : s
  )
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database is not open')
  return db
}

export function closeDatabase(): void {
  if (!db) return
  try {
    db.pragma('wal_checkpoint(TRUNCATE)')
  } catch {
    /* ignore */
  }
  db.close()
  db = null
}

/**
 * Applies pending migrations. Existing databases are backed up first (shelf.db.v<N>.bak).
 * Foreign keys are disabled while migrating (required by SQLite's table-rebuild procedure) and
 * verified with foreign_key_check before each migration commits — any violation rolls it back.
 */
export function migrate(instance: Database.Database, backupBase: string = dbPath()): void {
  const current = instance.pragma('user_version', { simple: true }) as number
  // Never run against a schema from a newer Shelf: it could misread or damage data it does not understand.
  if (current > MIGRATIONS.length) {
    throw new Error(
      tx('This library was created by a newer version of Shelf (database version {version}). Install the latest version of Shelf to open it.', {
        version: current
      })
    )
  }
  if (current === MIGRATIONS.length) return
  if (current > 0) {
    const backup = `${backupBase}.v${current}.bak`
    try {
      if (existsSync(backup)) rmSync(backup)
      instance.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`)
    } catch (e) {
      throw new Error(tx('Could not back up the library before upgrading: {error}', { error: (e as Error).message }))
    }
  }
  instance.pragma('foreign_keys = OFF')
  try {
    for (let v = current; v < MIGRATIONS.length; v++) {
      instance.transaction(() => {
        instance.exec(MIGRATIONS[v])
        const problems = instance.pragma('foreign_key_check') as unknown[]
        if (problems.length) throw new Error(`Migration ${v + 1} failed integrity checks (${problems.length} problems).`)
        instance.pragma(`user_version = ${v + 1}`)
      })()
    }
  } finally {
    instance.pragma('foreign_keys = ON')
  }
}
