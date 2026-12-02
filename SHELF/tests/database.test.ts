// Schema migrations, integrity and full-text search against real (disposable, in-memory or temp) SQLite databases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrate } from '../electron/main/db/database'
import { MIGRATIONS } from '../electron/main/db/migrations'
import { ftsTerm, parseTerms } from '../electron/main/services/search'

function integrity(db: Database.Database): void {
  assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
  assert.deepEqual(db.pragma('foreign_key_check'), [])
  // FTS5 external-content index matches its content table.
  db.exec("INSERT INTO fts_pages(fts_pages, rank) VALUES('integrity-check', 1)")
}

test('a new database migrates to the latest schema and is consistent', () => {
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  assert.equal(db.pragma('user_version', { simple: true }), MIGRATIONS.length)
  integrity(db)
})

test('upgrading a version-1 (Shelf 0.1.0) library keeps every user record and makes a backup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-migrate-'))
  const file = join(dir, 'shelf.db')
  try {
    const v1 = new Database(file)
    v1.exec(MIGRATIONS[0])
    v1.pragma('user_version = 1')
    const now = Date.now()
    v1.prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run('C:/Library', 'Library', now)
    const ins = v1.prepare(
      "INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at, favorite, index_status) VALUES (1, ?, '', ?, ?, 10, 1, ?, ?, 'indexed')"
    )
    ins.run('C:/Library/a.pdf', 'a.pdf', 'pdf', now, 1)
    ins.run('C:/Library/b.md', 'b.md', 'md', now, 0)
    v1.prepare('INSERT INTO doc_pages (doc_id, page, content) VALUES (1, 1, ?)').run('Cumulus clouds over the café')
    v1.prepare('INSERT INTO reading_progress (document_id, page, scroll, percent, updated_at) VALUES (1, 3, 0.2, 0.4, ?)').run(now)
    v1.prepare("INSERT INTO bookmarks (document_id, page, label, created_at) VALUES (1, 2, 'Intro', ?)").run(now)
    v1.prepare("INSERT INTO tags (name, color) VALUES ('Exam', '#ff0000')").run()
    v1.prepare('INSERT INTO document_tags (document_id, tag_id) VALUES (1, 1)').run()
    v1.prepare("INSERT INTO collections (name, created_at) VALUES ('Semester', ?)").run(now)
    v1.prepare('INSERT INTO collection_documents (collection_id, document_id, added_at) VALUES (1, 2, ?)').run(now)
    v1.close()

    const db = new Database(file)
    db.pragma('foreign_keys = ON')
    migrate(db, file)
    assert.equal(db.pragma('user_version', { simple: true }), MIGRATIONS.length)
    assert.ok(existsSync(`${file}.v1.bak`), 'a backup of the old database is written before upgrading')
    integrity(db)

    const one = (sql: string): unknown => db.prepare(sql).pluck().get()
    assert.equal(one('SELECT COUNT(*) FROM documents'), 2)
    assert.equal(one('SELECT favorite FROM documents WHERE id = 1'), 1)
    assert.equal(one('SELECT page FROM reading_progress WHERE document_id = 1'), 3)
    assert.equal(one("SELECT label FROM bookmarks WHERE document_id = 1"), 'Intro')
    assert.equal(one('SELECT COUNT(*) FROM document_tags'), 1)
    assert.equal(one('SELECT COUNT(*) FROM collection_documents'), 1)
    // Search still finds the migrated text, accent-insensitively.
    assert.equal(one("SELECT COUNT(*) FROM fts_pages WHERE fts_pages MATCH 'cafe'"), 1)
    // New document types are accepted after the upgrade.
    db.prepare("INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at) VALUES (1, 'C:/Library/c.epub', '', 'c.epub', 'epub', 1, 1, 1)").run()
    // Removing a document cascades to its dependent rows.
    db.prepare('DELETE FROM documents WHERE id = 1').run()
    assert.equal(one('SELECT COUNT(*) FROM bookmarks'), 0)
    assert.equal(one('SELECT COUNT(*) FROM doc_pages'), 0)
    integrity(db)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('migrating an up-to-date database is a no-op', () => {
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  db.prepare("INSERT INTO settings (key, value) VALUES ('k', 'v')").run()
  migrate(db, join(tmpdir(), 'unused'))
  assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'k'").pluck().get(), 'v')
})

test('a library from a newer Shelf version is refused instead of being modified', () => {
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  db.pragma(`user_version = ${MIGRATIONS.length + 1}`)
  assert.throws(() => migrate(db, join(tmpdir(), 'unused')), /newer version of Shelf/)
})

/* ------------------------------------------------------------------ search expressions */

function searchDb(pages: string[]): Database.Database {
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  db.prepare("INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at) VALUES ('x', '', 'x.txt', 'txt', 1, 1, 1)").run()
  const ins = db.prepare('INSERT INTO doc_pages (doc_id, page, content) VALUES (1, ?, ?)')
  pages.forEach((p, i) => ins.run(i + 1, p))
  return db
}
const matchCount = (db: Database.Database, q: string): number => {
  const terms = parseTerms(q)
  if (!terms.length) return 0 // search() returns early for queries without terms
  const expr = terms.map((t, i) => ftsTerm(t, i === terms.length - 1)).join(' ')
  return db.prepare('SELECT COUNT(*) FROM fts_pages WHERE fts_pages MATCH ?').pluck().get(expr) as number
}

test('search terms never produce FTS syntax errors', () => {
  const db = searchDb(['Some text'])
  for (const q of ['"', '*', '(', 'a AND OR NOT ( ) :', 'NEAR(x', '^x', '{a}', '"unclosed', "it's", '-x', 'c++', '%_\\', 'x"y']) {
    assert.doesNotThrow(() => matchCount(db, q), `query ${JSON.stringify(q)}`)
  }
  assert.deepEqual(parseTerms('   '), [])
})

test('search is case-, accent- and prefix-tolerant and supports phrases', () => {
  const db = searchDb(['Crème brûlée needs a water bath', 'A vector space is closed under addition', 'Eigenvectors keep their direction'])
  assert.equal(matchCount(db, 'CREME brulee'), 1)
  assert.equal(matchCount(db, 'crème'), 1)
  assert.equal(matchCount(db, '"vector space"'), 1)
  assert.equal(matchCount(db, '"space vector"'), 0)
  assert.equal(matchCount(db, 'eigenvect'), 1)
})

test('Arabic search matches words with attached article and prepositions', () => {
  const db = searchDb(['يقرأ الطلاب الكتب في المكتبة كل صباح', 'ذهبت بالسيارة إلى البيت', 'كتابه على الطاولة'])
  assert.equal(matchCount(db, 'مكتبة'), 1, 'مكتبة finds المكتبة')
  assert.equal(matchCount(db, 'المكتبة'), 1)
  assert.equal(matchCount(db, 'سيارة'), 1, 'سيارة finds بالسيارة')
  assert.equal(matchCount(db, 'كتاب'), 1, 'prefix matching finds suffixed forms (كتابه)')
  assert.equal(matchCount(db, 'قطار'), 0)
})

test('metadata edited in Shelf wins over the file values and survives re-indexing', async () => {
  const { DOC_SELECT } = await import('../electron/main/services/documents')
  const db = new Database(':memory:')
  migrate(db, join(tmpdir(), 'unused'))
  const now = Date.now()
  db.prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run('C:/Library', 'Library', now)
  db.prepare(
    "INSERT INTO documents (folder_id, path, name, title, author, type, modified_at, added_at) VALUES (1, 'C:/Library/a.epub', 'a.epub', 'Untitled', NULL, 'epub', 1, ?)"
  ).run(now)
  const get = (): { title: string | null; author: string | null } =>
    db.prepare(`${DOC_SELECT} WHERE d.id = 1`).get() as { title: string | null; author: string | null }

  db.prepare("UPDATE documents SET user_title = 'Les Misérables', user_author = 'Victor Hugo' WHERE id = 1").run()
  assert.deepEqual([get().title, get().author], ['Les Misérables', 'Victor Hugo'])

  // The indexer rewrites the extracted columns; the user's values stay in front.
  db.prepare("UPDATE documents SET title = 'Re-extracted', author = 'Someone' WHERE id = 1").run()
  assert.deepEqual([get().title, get().author], ['Les Misérables', 'Victor Hugo'])

  // Clearing an edit shows the file's own value again.
  db.prepare('UPDATE documents SET user_author = NULL WHERE id = 1').run()
  assert.equal(get().author, 'Someone')
  integrity(db)
})

test('the default OCR language follows the system language when it is bundled', async () => {
  const { systemOcrLanguage } = await import('../electron/main/services/settings')
  assert.equal(systemOcrLanguage('fr-FR'), 'fra')
  assert.equal(systemOcrLanguage('fr'), 'fra')
  assert.equal(systemOcrLanguage('ar-TN'), 'ara')
  assert.equal(systemOcrLanguage('en-US'), 'eng')
  assert.equal(systemOcrLanguage('de-DE'), 'eng')
})
