// Every interface text written in the code — t('…') / tx('…') literals and plural() nouns — must exist in each
// dictionary. A missing entry does not break anything (English is shown), so without this check gaps go unnoticed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fr, FR_NOUNS } from '../shared/i18n/fr'
import { es, ES_NOUNS } from '../shared/i18n/es'
import { it as itDict, IT_NOUNS } from '../shared/i18n/it'
import { de, DE_NOUNS } from '../shared/i18n/de'

const root = join(import.meta.dirname, '..')
const DICTS: Record<string, Record<string, string>> = { fr, es, it: itDict, de }
const NOUNS: Record<string, Record<string, [string, string]>> = { fr: FR_NOUNS, es: ES_NOUNS, it: IT_NOUNS, de: DE_NOUNS }

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules' && name !== 'public') out.push(...sourceFiles(p))
    } else if (/\.tsx?$/.test(name) && !p.includes(join('shared', 'i18n'))) out.push(p)
  }
  return out
}

// A string literal: '…', "…" or a template without ${…}. Group 1, 2 or 3 holds the text.
const STRING = `'((?:\\\\.|[^'\\\\])*)'|"((?:\\\\.|[^"\\\\])*)"|\`((?:\\\\.|[^\`\\\\$])*)\``
/** t('…') or tx('…') with a literal first argument (not a method such as x.t()). */
const T_CALL = new RegExp(`(?<![\\w.$])tx?\\(\\s*(?:${STRING})\\s*[,)]`, 'g')
/** plural(n, 'noun') — the count may contain one level of parentheses (plural(list.length, 'file')). */
const PLURAL_CALL = new RegExp(`(?<![\\w.$])plural\\([^,()]*(?:\\([^()]*\\)[^,()]*)*,\\s*(?:${STRING})\\s*[,)]`, 'g')

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r' }
const unescape = (s: string): string =>
  s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_, e: string) => {
    if (e[0] === 'u' && e.length > 1) return String.fromCodePoint(parseInt(e.replace(/[u{}]/g, ''), 16))
    if (e[0] === 'x' && e.length === 3) return String.fromCharCode(parseInt(e.slice(1), 16))
    return ESCAPES[e] ?? e
  })

function collect(re: RegExp): Map<string, string> {
  const found = new Map<string, string>() // text → first file using it
  for (const file of ['electron', 'shared', 'src'].flatMap((d) => sourceFiles(join(root, d)))) {
    const code = readFileSync(file, 'utf8')
    for (const m of code.matchAll(re)) {
      const key = unescape(m[1] ?? m[2] ?? m[3] ?? '')
      if (key && !found.has(key)) found.set(key, relative(root, file))
    }
  }
  return found
}

test('every t() text in the code is translated in each language', () => {
  const keys = collect(T_CALL)
  assert.ok(keys.size > 500, `found ${keys.size} texts`)
  assert.ok(keys.has('Cancel') && keys.has('Previewing'))
  const missing: string[] = []
  for (const [lang, dict] of Object.entries(DICTS))
    for (const [key, file] of keys) if (!(key in dict)) missing.push(`${lang}: ${JSON.stringify(key)} (${file})`)
  assert.deepEqual(missing, [])
})

test('every plural() noun has singular and plural forms in each language', () => {
  const nouns = collect(PLURAL_CALL)
  assert.ok(nouns.has('document') && nouns.has('file'))
  const missing: string[] = []
  for (const [lang, table] of Object.entries(NOUNS)) for (const [noun, file] of nouns) if (!table[noun]) missing.push(`${lang}: ${noun} (${file})`)
  assert.deepEqual(missing, [])
})
