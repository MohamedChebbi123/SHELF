import type { PresetId, TokenValue } from '@shared/appearance'

export type Mode = 'light' | 'dark'

/** Values for every key of TOKEN_DEFS. */
export type TokenSet = Record<string, TokenValue>

export interface ReaderPalette {
  bg: string
  fg: string
  muted: string
  border: string
  code: string
  link: string
  /** Area around PDF pages. */
  canvas: string
}

export interface ThemePreset {
  id: PresetId
  name: string
  /** One-line description for the gallery. */
  description: string
  /** Visual identity keywords. */
  identity: string[]
  mode: Mode
  tokens: TokenSet
  /** Decorative app background (CSS `background` value; local data only). */
  backdrop: string
  /** RGB triplet used for shadows ("0 0 0", "70 40 10"…). */
  shadowColor: string
  fontSerif: string
  fontMono: string
  /** Reading colors used when the reader follows the application theme (always opaque). */
  reader: ReaderPalette
}
