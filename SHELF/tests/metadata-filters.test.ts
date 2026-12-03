// Filtering and sorting the library by author, language and year, and the matching search operators.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { getFacets, queryDocuments } from '../electron/main/services/documents'
import { parseFieldFilters, search } from '../electron/main/services/search'
import { languageKey, type DocumentQuery } from '../shared/types'

let userData: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-userdata-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
  const db = getDb()
  db.prepare('INSERT INTO folders (path, name, added_at) VALUES (?, ?, ?)').run('C:/Lib', 'Lib', 1)
  const add = db.prepare(
    `INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at, index_status, author, language, year, user_author, user_year)
     VALUES (1, ?, '', ?, 'epub', 1, 1, 1, 'indexed', ?, ?, ?, ?, ?)`
  )
  add.run('C:/Lib/miserables.epub', 'miserables.epub', 'Victor Hugo', 'fr-FR', '1862', null, null)
  add.run('C:/Lib/notre-dame.epub', 'notre-dame.epub', 'victor hugo', 'fr', '1831-01-14', null, null)
  add.run('C:/Lib/dickens.epub', 'dickens.epub', 'Charles Dickens', 'en', '1859', null, null)
  add.run('C:/Lib/edited.epub', 'edited.epub', 'Someone', 'EN_us', null, 'Mary Shelley', '1818')
  add.run('C:/Lib/unknown.epub', 'unknown.epub', null, null, null, null, null)
  add.run('C:/Lib/zola.epub', 'zola.epub', 'Émile Zola', 'fr', '1877', null, null)
  const page = db.prepare('INSERT INTO doc_pages (doc_id, page, content) VALUES (?, 1, ?)')
  page.run(1, 'Jean Valjean vole le pain dans la ville')
  page.run(2, 'Quasimodo sonne les cloches de la ville')
  page.run(3, 'It was the best of times in the city')
  page.run(4, 'The creature in the city')
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

const names = (q: Partial<DocumentQuery>): string[] => queryDocuments({ nav: 'all', sort: 'name-asc', ...q }).map((d) => d.name)

test('language codes compare by their primary subtag', () => {
  assert.equal(languageKey('fr-FR'), 'fr')
  assert.equal(languageKey(' EN_us '), 'en')
  assert.equal(languageKey('de'), 'de')
})

test('the library filters by author, language and year range, using edited values', () => {
  assert.deepEqual(names({ author: 'VICTOR HUGO' }), ['miserables.epub', 'notre-dame.epub'])
  assert.deepEqual(names({ author: 'émile zola' }), ['zola.epub'])
  assert.deepEqual(names({ author: 'Someone' }), [], "the file's author is hidden by the user's edit")
  assert.deepEqual(names({ author: 'Mary Shelley' }), ['edited.epub'])
  assert.deepEqual(names({ language: 'fr' }), ['miserables.epub', 'notre-dame.epub', 'zola.epub'])
  assert.deepEqual(names({ language: 'en-GB' }), ['dickens.epub', 'edited.epub'])
  assert.deepEqual(names({ yearFrom: 1830, yearTo: 1839 }), ['notre-dame.epub'], 'a full date counts by its year')
  assert.deepEqual(names({ yearFrom: 1810, yearTo: 1860 }), ['dickens.epub', 'edited.epub', 'notre-dame.epub'])
})

test('sorting by author and year puts documents without one last', () => {
  assert.deepEqual(names({ sort: 'year' }), ['zola.epub', 'miserables.epub', 'dickens.epub', 'notre-dame.epub', 'edited.epub', 'unknown.epub'])
  assert.deepEqual(names({ sort: 'author' }), ['dickens.epub', 'zola.epub', 'edited.epub', 'miserables.epub', 'notre-dame.epub', 'unknown.epub'], 'accents do not move É after Z')
  assert.deepEqual(queryDocuments({ nav: 'all', sort: 'year' })[0].year, '1877')
})

test('facets list authors, languages and decades with counts', () => {
  const f = getFacets()
  assert.deepEqual(f.authors[0], { value: 'Victor Hugo', count: 2 }, 'authors differing only by case are grouped')
  assert.ok(!f.authors.some((a) => a.value === 'Someone'))
  assert.deepEqual(
    f.languages.map((l) => [l.value, l.count]),
    [
      ['fr', 3],
      ['en', 2]
    ]
  )
  assert.deepEqual(
    f.decades.map((d) => d.value),
    [1870, 1860, 1850, 1830, 1810]
  )
})

test('search operators are taken out of the query', () => {
  assert.deepEqual(parseFieldFilters('ville author:"victor hugo" year:1830-1870 lang:FR-fr'), {
    rest: 'ville',
    filters: { author: 'victor hugo', yearFrom: 1830, yearTo: 1870, language: 'fr' },
    fields: ['author:"victor hugo"', 'year:1830-1870', 'lang:FR-fr']
  })
  assert.deepEqual(parseFieldFilters('auteur:hugo année:1862').filters, { author: 'hugo', yearFrom: 1862, yearTo: 1862 })
  assert.equal(parseFieldFilters('year:soon http://x.org').rest, 'year:soon http://x.org', 'not a year: kept as text')
})

test('search combines text with author, year and language operators', () => {
  const hits = (q: string): string[] => search({ q }).hits.map((h) => h.document.name).sort()
  assert.deepEqual(hits('ville'), ['miserables.epub', 'notre-dame.epub'])
  assert.deepEqual(hits('ville year:1860-1869'), ['miserables.epub'])
  assert.deepEqual(hits('city lang:en author:shelley'), ['edited.epub'])
  assert.deepEqual(hits('author:hugo'), ['miserables.epub', 'notre-dame.epub'], 'operators alone list matching documents')
  assert.deepEqual(hits('ville lang:de'), [])
  assert.deepEqual(hits('author:emile'), ['zola.epub'], 'accents are optional in operators')
})

test('editing several documents changes only the given fields, and an empty value restores each file value', async () => {
  const { setMetadataMany } = await import('../electron/main/services/documents')
  const row = (id: number): unknown => getDb().prepare('SELECT user_author, user_publisher, user_year FROM documents WHERE id = ?').get(id)
  assert.equal(setMetadataMany([1, 2], { publisher: '  Hetzel ' }), 2)
  assert.deepEqual(row(1), { user_author: null, user_publisher: 'Hetzel', user_year: null })
  assert.deepEqual(row(4), { user_author: 'Mary Shelley', user_publisher: null, user_year: '1818' }, 'other documents are untouched')
  setMetadataMany([2, 4], { author: '', publisher: null })
  assert.deepEqual(row(4), { user_author: null, user_publisher: null, user_year: '1818' })
  assert.equal(queryDocuments({ nav: 'all', sort: 'name-asc', author: 'Someone' })[0]?.name, 'edited.epub', "the file's author shows again")
  assert.equal(setMetadataMany([1], {}), 0)
})

test('names sort without regard to accents or case', () => {
  getDb().prepare("INSERT INTO documents (folder_id, path, rel_dir, name, type, size, modified_at, added_at) VALUES (1, 'C:/Lib/École.epub', '', 'École.epub', 'epub', 1, 1, 1)").run()
  const sorted = names({})
  assert.ok(sorted.indexOf('École.epub') > sorted.indexOf('dickens.epub') && sorted.indexOf('École.epub') < sorted.indexOf('edited.epub'), sorted.join(', '))
  assert.equal(names({ sort: 'name-desc' }).at(-1), 'dickens.epub')
})
