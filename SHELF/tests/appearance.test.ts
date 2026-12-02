// Theme files and persisted appearance state are untrusted input: only known tokens with inert values survive.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportPackage, parsePackage } from '../src/themes/engine/theme-package'
import { contrastRatio } from '../src/themes/engine/contrast'
import { PRESETS } from '../src/themes/presets'
import { resolveTokens } from '../src/themes/engine/resolve'
import { appearanceSchema } from '../electron/main/services/appearance'
import { DEFAULT_APPEARANCE } from '../shared/appearance'

test('theme packages round-trip', () => {
  const text = exportPackage({ name: 'Mine', base: 'nordic', overrides: { accent: '#123456', radius: 12 } })
  const r = parsePackage(text)
  assert.ok(r.ok)
  if (r.ok) {
    assert.equal(r.pkg.name, 'Mine')
    assert.deepEqual(r.pkg.overrides, { accent: '#123456', radius: 12 })
    assert.equal(r.dropped, 0)
  }
})

test('theme packages drop unknown tokens and unsafe values, and reject foreign files', () => {
  const r = parsePackage(
    JSON.stringify({
      format: 'shelf-theme',
      version: 1,
      name: 'x',
      base: 'sakura',
      overrides: { accent: 'url(javascript:alert(1))', text: 'expression(alert(1))', background: 'red; } body { display:none', bogus: 1, radius: 9999, fontInterface: "x'); @import url(y" },
      script: 'alert(1)'
    })
  )
  assert.ok(r.ok)
  if (r.ok) {
    for (const v of Object.values(r.pkg.overrides)) assert.doesNotMatch(String(v), /url|expression|javascript|[;{}]|@import/i)
    assert.ok(!('bogus' in r.pkg.overrides))
    assert.ok(r.dropped >= 4)
  }
  assert.equal(parsePackage('<script>').ok, false)
  assert.equal(parsePackage('{"format":"other","version":1}').ok, false)
  assert.equal(parsePackage('{"format":"shelf-theme","version":2,"base":"nordic"}').ok, false)
  assert.equal(parsePackage('{"format":"shelf-theme","version":1,"base":"../../etc"}').ok, false)
})

test('the persisted appearance schema rejects unsafe token values', () => {
  assert.equal(appearanceSchema.safeParse(DEFAULT_APPEARANCE).success, true)
  const bad = { ...DEFAULT_APPEARANCE, presetOverrides: { classic: { accent: 'url(https://evil.example)' } } }
  assert.equal(appearanceSchema.safeParse(bad).success, false)
  const unknown = { ...DEFAULT_APPEARANCE, presetOverrides: { classic: { notAToken: '#fff' } } }
  assert.equal(appearanceSchema.safeParse(unknown).success, false)
})

test('every built-in theme keeps primary text readable on its background (WCAG AA)', () => {
  for (const preset of PRESETS) {
    const t = resolveTokens(preset, {})
    const ratio = contrastRatio(String(t.text), String(t.background))
    assert.ok(ratio !== null && ratio >= 4.5, `${preset.id}: text/background contrast ${ratio?.toFixed(2)}`)
    const reader = contrastRatio(preset.reader.fg, preset.reader.bg)
    assert.ok(reader !== null && reader >= 4.5, `${preset.id}: reader contrast ${reader?.toFixed(2)}`)
  }
})
