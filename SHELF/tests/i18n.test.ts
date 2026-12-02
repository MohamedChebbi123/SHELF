// Interface language: resolution, lookup with fallback, interpolation, plurals and dictionary consistency.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { LANGUAGES, plural, resolveLanguage, setLanguage, t } from '../shared/i18n'
import { fr } from '../shared/i18n/fr'
import { es } from '../shared/i18n/es'
import { it as itDict } from '../shared/i18n/it'
import { de } from '../shared/i18n/de'

const DICTS = { fr, es, it: itDict, de }

afterEach(() => setLanguage('en'))

test('resolveLanguage follows the setting, then the system locale', () => {
  assert.equal(resolveLanguage('fr', 'en-US'), 'fr')
  assert.equal(resolveLanguage('en', 'fr-FR'), 'en')
  assert.equal(resolveLanguage('auto', 'fr-CA'), 'fr')
  assert.equal(resolveLanguage('auto', 'de-DE'), 'de')
  assert.equal(resolveLanguage('auto', 'es-MX'), 'es')
  assert.equal(resolveLanguage('auto', 'it_IT'), 'it')
  assert.equal(resolveLanguage('auto', 'ja-JP'), 'en')
  assert.equal(resolveLanguage(undefined, 'pt-BR'), 'en')
  assert.deepEqual(LANGUAGES.map((l) => l.value), ['auto', 'en', 'fr', 'es', 'it', 'de'])
})

test('t translates, interpolates and falls back to English', () => {
  setLanguage('fr')
  assert.equal(t('Cancel'), 'Annuler')
  assert.equal(t('Page {page}', { page: 3 }), 'Page 3')
  assert.equal(t('Delete “{name}”?', { name: 'Thèse' }), 'Supprimer « Thèse » ?')
  assert.equal(t('A text nobody translated'), 'A text nobody translated')
  setLanguage('es')
  assert.equal(t('Cancel'), 'Cancelar')
  setLanguage('it')
  assert.equal(t('Cancel'), 'Annulla')
  setLanguage('de')
  assert.equal(t('Page {page}', { page: 3 }), 'Seite 3')
  setLanguage('en')
  assert.equal(t('Page {page}', { page: 3 }), 'Page 3')
})

test('plurals follow each language', () => {
  setLanguage('fr')
  assert.equal(plural(0, 'document'), '0 document')
  assert.equal(plural(1, 'folder'), '1 dossier')
  assert.equal(plural(2, 'tag'), '2 étiquettes')
  setLanguage('es')
  assert.equal(plural(0, 'document'), '0 documentos')
  assert.equal(plural(1, 'folder'), '1 carpeta')
  setLanguage('it')
  assert.equal(plural(2, 'folder'), '2 cartelle')
  setLanguage('de')
  assert.equal(plural(1, 'document'), '1 Dokument')
  assert.equal(plural(1500, 'page'), '1.500 Seiten')
  setLanguage('en')
  assert.equal(plural(0, 'document'), '0 documents')
})

test('every dictionary keeps the placeholders of the English text and covers the same texts', () => {
  const names = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort()
  const frKeys = Object.keys(fr).sort()
  for (const [lang, dict] of Object.entries(DICTS)) {
    for (const [en, text] of Object.entries(dict)) assert.deepEqual(names(text), names(en), `${lang}: ${en}`)
    assert.deepEqual(Object.keys(dict).sort(), frKeys, `${lang} covers the same texts as French`)
  }
})
