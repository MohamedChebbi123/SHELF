// Settings service: reset re-applies the interface language; every sort key has a menu label.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { closeDatabase, openDatabase } from '../electron/main/db/database'
import { resetSettings, setSettings } from '../electron/main/services/settings'
import { getLanguage } from '../shared/i18n'
import { SORT_KEYS, SORT_LABELS } from '../shared/types'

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
