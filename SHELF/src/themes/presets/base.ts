// Shared foundations for all presets: system font stacks (no web fonts) and default token values.
import type { TokenSet } from '../engine/types'

export const FONTS = {
  segoe: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
  segoeDisplay: "'Segoe UI Variable Display', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
  tahoma: "Tahoma, Verdana, 'Segoe UI', sans-serif",
  trebuchet: "'Trebuchet MS', Tahoma, 'Segoe UI', sans-serif",
  bahnschrift: "Bahnschrift, 'Segoe UI Variable Display', 'Segoe UI', sans-serif",
  palatino: "'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif",
  georgia: "Georgia, Cambria, 'Times New Roman', serif",
  constantia: "Constantia, 'Palatino Linotype', Georgia, serif",
  sitka: "'Sitka Text', 'Sitka Small', Georgia, serif",
  charter: "'Iowan Old Style', Charter, Cambria, Georgia, serif",
  cascadia: "'Cascadia Mono', 'Cascadia Code', Consolas, 'Lucida Console', monospace",
  verdana: "Verdana, Tahoma, sans-serif",
  corbel: "Corbel, 'Segoe UI', sans-serif",
  candara: "Candara, 'Segoe UI', sans-serif"
} as const

/** Font choices offered in the typography editor (all ship with Windows). */
export const FONT_CHOICES: Array<{ label: string; value: string }> = [
  { label: 'Segoe UI', value: FONTS.segoe },
  { label: 'Segoe UI Display', value: FONTS.segoeDisplay },
  { label: 'Bahnschrift', value: FONTS.bahnschrift },
  { label: 'Tahoma', value: FONTS.tahoma },
  { label: 'Trebuchet MS', value: FONTS.trebuchet },
  { label: 'Verdana', value: FONTS.verdana },
  { label: 'Corbel', value: FONTS.corbel },
  { label: 'Candara', value: FONTS.candara },
  { label: 'Georgia', value: FONTS.georgia },
  { label: 'Palatino Linotype', value: FONTS.palatino },
  { label: 'Constantia', value: FONTS.constantia },
  { label: 'Sitka', value: FONTS.sitka },
  { label: 'Charter / Cambria', value: FONTS.charter },
  { label: 'Cascadia Mono', value: FONTS.cascadia }
]

export const BASE_TOKENS: TokenSet = {
  fontInterface: FONTS.segoe,
  fontHeading: FONTS.segoeDisplay,
  fontReading: FONTS.segoe,
  fontSize: 13,
  headingScale: 1,
  weightInterface: 400,
  weightReading: 400,
  density: 'comfortable',
  radius: 6,
  cardSpacing: 20,
  spacing: 1,
  shadow: 1,
  blur: 0,
  surfaceOpacity: 1,
  gradient: 1,
  glow: 1,
  motion: 1,
  decor: true,
  scanlines: false,
  warning: '#e0a84f'
}

/** SVG → data URI (backgrounds stay local; data: is allowed by the CSP). */
export const svg = (markup: string): string => `url("data:image/svg+xml,${encodeURIComponent(markup)}")`
