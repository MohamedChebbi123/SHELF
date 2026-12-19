// Settings service: reset re-applies the interface language; every sort key has a menu label.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, openDatabase } from '../electron/main/db/database'
import { getSettings, resetSettings, setSettings } from '../electron/main/services/settings'
import { getLanguage } from '../shared/i18n'
import { SORT_KEYS, SORT_LABELS } from '../shared/types'
import { bindingsFor, shortcutFromEvent } from '../shared/shortcuts'

let userData: string

before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-settings-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})

after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

test('resetting settings also resets the main-process language', () => {
  setSettings({ language: 'de' })
  assert.equal(getLanguage(), 'de')
  const next = resetSettings()
  assert.equal(next.language, 'auto')
  // "auto" follows the system locale; the test stub has none, so English.
  assert.equal(getLanguage(), 'en')
})

test('every sort key has a label, and the settings schema accepts it', () => {
  for (const key of SORT_KEYS) {
    assert.ok(SORT_LABELS[key], `label for ${key}`)
    assert.equal(setSettings({ defaultSort: key }).defaultSort, key)
  }
})

test('shortcut overrides are stored without losing defaults for other commands', () => {
  assert.deepEqual(getSettings().shortcuts, {})
  setSettings({ shortcuts: { openFiles: 'Alt+U', palette: null } })
  const { shortcuts } = getSettings()
  assert.deepEqual(bindingsFor(shortcuts, 'openFiles'), ['Alt+U'])
  assert.deepEqual(bindingsFor(shortcuts, 'palette'), [])
  assert.deepEqual(bindingsFor(shortcuts, 'find'), ['Ctrl+F'])
  assert.throws(() => setSettings({ shortcuts: { openFiles: 'Ctrl+P' } }))
  assert.throws(() => setSettings({ shortcuts: { openFiles: 'Ctrl+Alt+Shift+R' } }))
  assert.deepEqual(getSettings().shortcuts, shortcuts)
  assert.deepEqual(resetSettings().shortcuts, {})
})

test('shifted plus and AltGr backslash match the default zoom and split bindings', () => {
  const event = (key: string, mods: Partial<KeyboardEvent> = {}): KeyboardEvent =>
    ({ key, ctrlKey: true, getModifierState: () => false, ...mods }) as KeyboardEvent
  const zoom = shortcutFromEvent(event('+', { shiftKey: true }))
  const split = shortcutFromEvent(event('\\', { altKey: true, getModifierState: (key) => key === 'AltGraph' }))
  assert.ok(zoom && bindingsFor({}, 'zoomIn').includes(zoom))
  assert.ok(split && bindingsFor({}, 'splitView').includes(split))
  assert.equal(shortcutFromEvent(event('@', { altKey: true, getModifierState: (key) => key === 'AltGraph' })), undefined)
})

test('book overrides and saved views persist with validated rules', () => {
  const savedViews = [{
    id: randomUUID(), name: 'Research reading',
    query: { nav: 'all', sort: 'added', types: ['pdf'], tagIds: [4], language: 'fr' }
  }] satisfies ReturnType<typeof getSettings>['savedViews']
  const epubBooks = { '42:1700000000000': { epubTextScale: 1.75, epubFontWeight: 'bold' } } as const
  setSettings({ savedViews, epubBooks, epubTextScale: 1.25 })
  assert.deepEqual(getSettings().savedViews, savedViews)
  assert.deepEqual(getSettings().epubBooks, epubBooks)
  assert.equal(getSettings().epubTextScale, 1.25)
  assert.throws(() => setSettings({ epubBooks: { '42:1700000000000': { epubTextScale: 4 } } }))
  assert.deepEqual(resetSettings().savedViews, savedViews)
  assert.deepEqual(getSettings().epubBooks, {})
  setSettings({ savedViews: [] })
})
