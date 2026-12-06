// Schema migrations, integrity and full-text search against real (disposable, in-memory or temp) SQLite databases.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrate } from '../electron/main/db/database'
import { MIGRATIONS } from '../electron/main/db/migrations'
import { ftsTerm, parseTerms, spellingSuggestion, wordVariants } from '../electron/main/services/search'
import { descriptionFrom, docxCoreProperties, yearFrom } from '../electron/main/indexer/meta'
import { editDistance, sameWordForm, stemEn, stemFr, stemPrefix, stripElision } from '../electron/main/services/wordForms'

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

test('upgrading a version-6 (Shelf 0.7.0 before exclusions) library keeps its data and adds removed-file exclusions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-migrate7-'))
  const file = join(dir, 'shelf.db')
  try {
    const v6 = new Database(file)
    for (const m of MIGRATIONS.slice(0, 6)) v6.exec(m)
    v6.pragma('user_version = 6')
    v6.prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run('C:/Library', 'Library', 1)
    v6.prepare(
      "INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at, index_status, fingerprint) VALUES (1, 'C:/Library/a.pdf', '', 'a.pdf', 'pdf', 10, 1, 1, 'indexed', 'fp')"
    ).run()
    v6.prepare("INSERT INTO tags (name) VALUES ('Keep')").run()
    v6.prepare('INSERT INTO document_tags (document_id, tag_id) VALUES (1, 1)').run()
    v6.close()

    const db = new Database(file)
    db.pragma('foreign_keys = ON')
    migrate(db, file)
    assert.equal(db.pragma('user_version', { simple: true }), MIGRATIONS.length)
    assert.ok(existsSync(`${file}.v6.bak`))
    integrity(db)
    const one = (sql: string): unknown => db.prepare(sql).pluck().get()
    assert.equal(one('SELECT fingerprint FROM documents WHERE id = 1'), 'fp')
    assert.equal(one('SELECT COUNT(*) FROM document_tags'), 1)
    // The new table: paths compare case-insensitively, and go away with their folder.
    db.prepare("INSERT INTO excluded_paths (path, folder_id, excluded_at) VALUES ('C:/Library/b.pdf', 1, 1)").run()
    assert.throws(() => db.prepare("INSERT INTO excluded_paths (path, folder_id, excluded_at) VALUES ('c:/library/B.PDF', 1, 2)").run())
    db.prepare('DELETE FROM folders WHERE id = 1').run()
    assert.equal(one('SELECT COUNT(*) FROM excluded_paths'), 0)
    integrity(db)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('upgrading a version-7 (Shelf 0.9.0) library keeps every document, column and attached record, and accepts the new formats', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-migrate8-'))
  const file = join(dir, 'shelf.db')
  try {
    const v7 = new Database(file)
    for (const m of MIGRATIONS.slice(0, 7)) v7.exec(m)
    v7.pragma('user_version = 7')
    v7.prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run('C:/Library', 'Library', 1)
    v7.prepare(
      `INSERT INTO documents (id, folder_id, path, rel_dir, name, title, author, language, publisher, type, size, created_at, modified_at,
         added_at, last_opened_at, completed_at, page_count, favorite, missing, index_status, index_error, indexed_mtime, text_length, thumb,
         user_title, user_author, user_publisher, user_language, year, description, user_year, user_description, fingerprint)
       VALUES (42, 1, 'C:/Library/a.pdf', 'sub', 'a.pdf', 't', 'au', 'fr', 'pub', 'pdf', 10, 2, 3, 4, 5, 6, 7, 1, 0, 'indexed', NULL, 3, 99, 8,
         'ut', 'ua', 'up', 'ul', '1999', 'd', '2001', 'ud', 'fp')`
    ).run()
    v7.prepare("INSERT INTO tags (name) VALUES ('Keep')").run()
    v7.prepare('INSERT INTO document_tags (document_id, tag_id) VALUES (42, 1)').run()
    v7.prepare("INSERT INTO collections (name, created_at) VALUES ('C', 1)").run()
    v7.prepare('INSERT INTO collection_documents (collection_id, document_id, added_at) VALUES (1, 42, 1)').run()
    v7.prepare("INSERT INTO doc_pages (doc_id, page, content) VALUES (42, 1, 'searchable words')").run()
    v7.prepare("INSERT INTO highlights (document_id, page, location, text, color, created_at, updated_at) VALUES (42, 1, '{}', 'x', 'yellow', 1, 1)").run()
    v7.prepare("INSERT INTO bookmarks (document_id, page, created_at) VALUES (42, 1, 1)").run()
    v7.prepare("INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (42, 'n', 1, 1)").run()
    v7.prepare('INSERT INTO reading_progress (document_id, page, scroll, percent, updated_at) VALUES (42, 3, 0.5, 0.2, 1)').run()
    v7.close()

    const db = new Database(file)
    db.pragma('foreign_keys = ON')
    migrate(db, file)
    assert.equal(db.pragma('user_version', { simple: true }), MIGRATIONS.length)
    assert.ok(existsSync(`${file}.v7.bak`))
    integrity(db)
    const row = db.prepare('SELECT * FROM documents WHERE id = 42').get() as Record<string, unknown>
    assert.deepEqual(
      [row.title, row.author, row.user_title, row.user_description, row.year, row.fingerprint, row.thumb, row.text_length, row.rel_dir],
      ['t', 'au', 'ut', 'ud', '1999', 'fp', 8, 99, 'sub']
    )
    const one = (sql: string): unknown => db.prepare(sql).pluck().get()
    for (const t of ['document_tags', 'collection_documents', 'doc_pages', 'highlights', 'bookmarks', 'document_notes', 'reading_progress'])
      assert.equal(one(`SELECT COUNT(*) FROM ${t}`), 1, t)
    assert.equal(one("SELECT COUNT(*) FROM fts_pages WHERE fts_pages MATCH 'searchable'"), 1, 'full-text index intact')
    // New formats are accepted, unknown ones still refused, and removing the document still cascades.
    const add = db.prepare("INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at) VALUES (?, '', ?, ?, 1, 1, 1)")
    for (const t of ['html', 'odt', 'rtf', 'fb2', 'mobi', 'csv', 'xlsx', 'pptx', 'image', 'cbz']) add.run(`C:/x.${t}`, `x.${t}`, t)
    assert.throws(() => add.run('C:/x.exe', 'x.exe', 'exe'), /CHECK/)
    db.prepare('DELETE FROM documents WHERE id = 42').run()
    assert.equal(one('SELECT COUNT(*) FROM highlights') as number, 0)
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
  const expr = terms.map((t, i) => ftsTerm(t, i === terms.length - 1, wordVariants(db, t))).join(' AND ')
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
  assert.equal(matchCount(db, 'مكتبة صباح'), 1, 'several Arabic words')
  assert.equal(matchCount(db, 'قطار'), 0)
})

test('light stemmers reduce English and French inflections only', () => {
  for (const [a, b] of [['cities', 'city'], ['classes', 'class'], ['boxes', 'box'], ['houses', 'house'], ['books', 'book']]) assert.equal(stemEn(a), stemEn(b), `${a} ~ ${b}`)
  for (const [a, b] of [['chevaux', 'cheval'], ['bateaux', 'bateau'], ['grandes', 'grand'], ['heureuse', 'heureux'], ['active', 'actif'], ['bonnes', 'bon'], ['livres', 'livre'], ['ecoles', 'ecole']])
    assert.ok(sameWordForm(a, b), `${a} ~ ${b}`)
  for (const [a, b] of [['nation', 'national'], ['chevalier', 'cheval'], ['grandeur', 'grand']]) assert.ok(!sameWordForm(a, b), `${a} !~ ${b}`)
  assert.equal(stemFr('mer'), 'mer', 'short words are left alone')
  assert.equal(stripElision("l'école"), 'école')
  assert.equal(stripElision('jusqu’ici'), 'ici')
  assert.equal(stripElision("aujourd'hui"), "aujourd'hui")
  assert.equal(editDistance('chevak', 'cheval', 1), 1)
  assert.equal(editDistance('chveal', 'cheval', 1), 1, 'swapped letters count once')
  assert.equal(editDistance('abcdef', 'uvwxyz', 2), 3)
})

test('Spanish, Italian and German forms are recognized only when those languages are in use', () => {
  const pairs: Record<'es' | 'it' | 'de', string[][]> = {
    es: [['libros', 'libro'], ['nuevas', 'nuevo'], ['ciudades', 'ciudad'], ['canciones', 'cancion'], ['luces', 'luz'], ['calles', 'calle'], ['dulces', 'dulce']],
    it: [['libri', 'libro'], ['pagine', 'pagina'], ['amiche', 'amica'], ['luoghi', 'luogo'], ['stazioni', 'stazione']],
    de: [['kinder', 'kind'], ['kindern', 'kind'], ['frauen', 'frau'], ['hauser', 'haus'], ['hunde', 'hund'], ['lehrerinnen', 'lehrerin'], ['autos', 'auto']]
  }
  for (const [lang, list] of Object.entries(pairs) as ['es' | 'it' | 'de', string[][]][])
    for (const [a, b] of list) {
      assert.ok(sameWordForm(a, b, [lang]), `${lang}: ${a} ~ ${b}`)
      const p = stemPrefix(a, [lang])
      assert.ok(b.startsWith(p) && a.startsWith(p), `${lang}: both ${a} and ${b} start with the search prefix "${p}"`)
    }
  // Off by default: German endings must not change English words.
  assert.ok(!sameWordForm('mother', 'moth'))
  assert.ok(!sameWordForm('kinder', 'kind'))
  assert.ok(!sameWordForm('nation', 'national', ['es', 'it', 'de']), 'still no derivations')
})

test('library languages turn on Spanish, Italian and German forms in search', async () => {
  const { stemLanguages } = await import('../electron/main/services/search')
  const db = searchDb(['Las ciudades nuevas', 'Die Kinder spielen'])
  const variants = (w: string, langs: ('es' | 'it' | 'de')[]): string[] => wordVariants(db, parseTerms(w)[0], langs)
  assert.deepEqual(variants('nuevo', []), [], 'not without Spanish')
  assert.deepEqual(variants('nuevo', ['es']), ['nuevas'])
  assert.deepEqual(variants('kind', ['de']), ['kinder'])
  assert.deepEqual(stemLanguages(db), [], 'no document declares a language yet')
  const fresh = searchDb(['x'])
  fresh.prepare("UPDATE documents SET language = 'de' WHERE id = 1").run()
  assert.deepEqual(stemLanguages(fresh), ['de'])
})

test('search finds plural, feminine and elided forms, but not inside quotes', () => {
  const db = searchDb(['Les chevaux galopent', 'La grande école de la ville', 'Two cities by the river', 'Un chevalier passe'])
  assert.equal(matchCount(db, 'cheval'), 2, 'chevaux (word form) and chevalier (the last word is also a prefix)')
  assert.equal(matchCount(db, 'cheval galopent'), 1, 'only the last word is a prefix: cheval finds chevaux, not chevalier')
  assert.equal(matchCount(db, 'grand ecoles'), 1, 'grand → grande, ecoles → école')
  assert.equal(matchCount(db, "l'école"), 1)
  assert.equal(matchCount(db, 'city'), 1)
  assert.equal(matchCount(db, '"cheval"'), 0, 'quotes search the exact word')
})

test('spelling suggestions come from words in the library', () => {
  const db = searchDb(['Les chevaux galopent dans la prairie', 'Documentation technique'])
  const [term] = parseTerms('prarie')
  assert.equal(spellingSuggestion(db, term, false), 'prairie')
  assert.equal(spellingSuggestion(db, parseTerms('documentaiton')[0], true), 'documentation')
  assert.equal(spellingSuggestion(db, parseTerms('prairie')[0], false), null, 'existing words need no suggestion')
  assert.equal(spellingSuggestion(db, parseTerms('docu')[0], true), null, 'a word still being typed is not corrected')
  assert.equal(spellingSuggestion(db, parseTerms('xyzzyq')[0], false), null)
})

test('year and description are read from file metadata', () => {
  assert.equal(yearFrom('1862'), '1862')
  assert.equal(yearFrom('2005-06-01T00:00:00Z'), '2005')
  assert.equal(yearFrom('D:20210512093000Z'), '2021')
  assert.equal(yearFrom('June 1999'), '1999')
  assert.equal(yearFrom('12345678'), null)
  assert.equal(yearFrom('no date'), null)
  assert.equal(yearFrom(undefined), null)
  assert.equal(descriptionFrom('<p>A <b>great</b> novel &amp; more.</p><p>Second&#160;part</p>'), 'A great novel & more.\nSecond part')
  assert.equal(descriptionFrom('<script>x()</script>  '), null)
  assert.equal(descriptionFrom('x'.repeat(9000))!.length, 5000)
})

test('Word core properties are read with any namespace prefix; placeholders are ignored', () => {
  const core = (body: string): string =>
    `<?xml version="1.0"?><cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="y">${body}</cp:coreProperties>`
  assert.deepEqual(
    docxCoreProperties(core('<dc:title>Rapport annuel</dc:title><dc:creator>Capitainerie</dc:creator><dc:language>fr</dc:language><dc:description>Résumé &amp; notes</dc:description>')),
    { title: 'Rapport annuel', author: 'Capitainerie', language: 'fr', description: 'Résumé & notes' }
  )
  assert.deepEqual(docxCoreProperties(core('<dc:creator>Administrator</dc:creator><dc:title>Document1</dc:title><dc:subject>Sujet</dc:subject>')), {
    title: null,
    author: null,
    language: null,
    description: 'Sujet'
  })
  assert.equal(docxCoreProperties('<coreProperties><creator>Ada</creator></coreProperties>').author, 'Ada', 'no prefix')
})

test('edited metadata values are cleaned', async () => {
  const { cleanMetadataValue } = await import('../electron/main/services/documents')
  assert.equal(cleanMetadataValue('title', '  Les   Misérables \n'), 'Les Misérables')
  assert.equal(cleanMetadataValue('description', 'First  line\r\n\r\n\r\n\r\nSecond   para  '), 'First line\n\nSecond para')
  assert.equal(cleanMetadataValue('year', '   '), null)
  assert.equal(cleanMetadataValue('year', '1'.repeat(100))!.length, 32)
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
