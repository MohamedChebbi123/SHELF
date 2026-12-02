// Import/export of theme profiles as a versioned, data-only JSON format. Imported data is validated, never executed.
import { PRESET_IDS, type PresetId, type ThemePackage, type ThemeProfile } from '@shared/appearance'
import { sanitizeOverrides } from './resolve'

export function exportPackage(p: Pick<ThemeProfile, 'name' | 'base' | 'overrides'>): string {
  const pkg: ThemePackage = { format: 'shelf-theme', version: 1, name: p.name, base: p.base, overrides: sanitizeOverrides(p.overrides) }
  return JSON.stringify(pkg, null, 2)
}

export function parsePackage(text: string): { ok: true; pkg: ThemePackage; dropped: number } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' }
  }
  const d = data as Partial<ThemePackage> | null
  if (!d || typeof d !== 'object' || d.format !== 'shelf-theme') return { ok: false, error: 'This is not a Shelf theme file.' }
  if (d.version !== 1) return { ok: false, error: `Unsupported theme format version (${String(d.version)}).` }
  if (typeof d.base !== 'string' || !(PRESET_IDS as readonly string[]).includes(d.base)) return { ok: false, error: 'The theme is based on an unknown preset.' }
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 80) : 'Imported theme'
  const raw = d.overrides && typeof d.overrides === 'object' ? (d.overrides as Record<string, unknown>) : {}
  const overrides = sanitizeOverrides(raw as never)
  return { ok: true, pkg: { format: 'shelf-theme', version: 1, name, base: d.base as PresetId, overrides }, dropped: Object.keys(raw).length - Object.keys(overrides).length }
}
