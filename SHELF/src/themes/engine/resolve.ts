// Turns (preset + user overrides) into concrete CSS custom properties and root attributes.
import { TOKEN_DEFS, TOKEN_KEYS, UNSAFE_VALUE, type PresetId, type TokenDef, type TokenOverrides, type TokenValue } from '@shared/appearance'
import type { AccentColor, ThemeMode } from '@shared/types'
import { CLASSIC_ACCENTS, classicDark, classicLight, PRESET_BY_ID } from '../presets'
import type { ThemePreset, TokenSet } from './types'

export const DENSITY: Record<string, number> = { compact: 0.86, comfortable: 1, spacious: 1.14 }
const DEF_BY_KEY = new Map(TOKEN_DEFS.map((d) => [d.key, d]))

/** Concrete preset, accounting for Classic's light/dark mode and accent. */
export function presetFor(id: PresetId, classic: { theme: ThemeMode; accent: AccentColor; systemDark: boolean }): ThemePreset {
  if (id !== 'classic') return PRESET_BY_ID[id] ?? classicDark
  const dark = classic.theme === 'dark' || (classic.theme === 'system' && classic.systemDark)
  const base = dark ? classicDark : classicLight
  const a = CLASSIC_ACCENTS[classic.accent] ?? CLASSIC_ACCENTS.amber
  const tone = dark && a.dark ? a.dark : a
  return {
    ...base,
    tokens: { ...base.tokens, accent: tone.accent, accentHover: tone.accentHover, accentForeground: a.accentForeground },
    reader: { ...base.reader, link: tone.accentHover }
  }
}

/** Accepts only known keys with values of the right type, clamped to their range. */
export function sanitizeValue(def: TokenDef, v: TokenValue): TokenValue | undefined {
  switch (def.type) {
    case 'number': {
      const n = typeof v === 'number' ? v : Number(v)
      return Number.isFinite(n) ? Math.min(def.max, Math.max(def.min, n)) : undefined
    }
    case 'toggle':
      return typeof v === 'boolean' ? v : undefined
    case 'choice':
      return def.options.some((o) => o.value === v) ? v : undefined
    default:
      return typeof v === 'string' && v.length <= 300 && !UNSAFE_VALUE.test(v) && v.trim() ? v.trim() : undefined
  }
}

export function sanitizeOverrides(o: TokenOverrides | undefined): TokenOverrides {
  const out: TokenOverrides = {}
  for (const [k, v] of Object.entries(o ?? {})) {
    const def = DEF_BY_KEY.get(k)
    if (!def || !TOKEN_KEYS.has(k)) continue
    const clean = sanitizeValue(def, v)
    if (clean !== undefined) out[k] = clean
  }
  return out
}

export function resolveTokens(preset: ThemePreset, overrides: TokenOverrides | undefined): TokenSet {
  return { ...preset.tokens, ...sanitizeOverrides(overrides) }
}

const PX = new Set(['radius', 'cardSpacing', 'blur'])

/** CSS custom properties for a resolved theme (applied to :root, or inline on a preview). */
export function cssVarsFor(preset: ThemePreset, tokens: TokenSet): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const def of TOKEN_DEFS) {
    if (!def.cssVar) continue
    const v = tokens[def.key]
    if (v === undefined) continue
    vars[def.cssVar] = PX.has(def.key) ? `${v}px` : String(v)
  }
  vars['--shelf-density'] = String(DENSITY[String(tokens.density)] ?? 1)
  vars['--shelf-backdrop'] = preset.backdrop
  vars['--shelf-shadow-color'] = preset.shadowColor
  vars['--shelf-font-serif'] = preset.fontSerif
  vars['--shelf-font-mono'] = preset.fontMono
  const r = preset.reader
  Object.assign(vars, {
    '--shelf-reader-bg': r.bg,
    '--shelf-reader-fg': r.fg,
    '--shelf-reader-muted': r.muted,
    '--shelf-reader-border': r.border,
    '--shelf-reader-code': r.code,
    '--shelf-reader-link': r.link,
    '--shelf-reader-canvas': r.canvas
  })
  return vars
}

export function rootAttributes(preset: ThemePreset, tokens: TokenSet): Record<string, string> {
  return {
    'data-theme': preset.id,
    'data-mode': preset.mode,
    'data-decor': tokens.decor === false ? 'off' : 'on',
    'data-scanlines': tokens.scanlines === true ? 'on' : 'off'
  }
}
