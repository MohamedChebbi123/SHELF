// Reader appearance, independent of the application theme. "Follow app" uses the active theme's
// dedicated reading colors (always opaque — translucent app surfaces never sit over document content).
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { currentPreset } from '@/themes/engine/runtime'
import type { ReaderPalette } from '@/themes/engine/types'
import type { EpubAppearance, PdfCanvas, ReaderFont, ReaderTheme } from '@shared/types'

export const READER_PALETTES: Record<Exclude<ReaderTheme, 'follow'>, ReaderPalette> = {
  light: { bg: '#fbfaf6', fg: '#26241f', muted: '#6c685f', border: '#e2ded4', code: '#f1eee6', link: '#9a6a1f', canvas: '#e9e7e2' },
  sepia: { bg: '#f3ead8', fg: '#4a3a28', muted: '#7d6a52', border: '#e0d2b8', code: '#ebdfc6', link: '#8a5a1e', canvas: '#d8ccb4' },
  dark: { bg: '#18181b', fg: '#dedee3', muted: '#9d9da6', border: '#2e2e34', code: '#232328', link: '#e3b46f', canvas: '#0f0f11' }
}

const PDF_CANVAS: Record<Exclude<PdfCanvas, 'theme'>, string> = { light: '#e9e7e2', gray: '#6b6d73', dark: '#0f0f11' }

export interface ReaderLook {
  palette: ReaderPalette
  /** Font stack, or null to keep the document's own fonts (EPUB "Book"). */
  font: string | null
  isDark: boolean
  pdfCanvas: string
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})/i.exec(hex)
  if (!m) return 1
  const n = parseInt(m[1], 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

export function readerLook(theme: ReaderTheme, font: ReaderFont, canvas: PdfCanvas): ReaderLook {
  const { preset, tokens } = currentPreset()
  const palette = theme === 'follow' ? preset.reader : READER_PALETTES[theme]
  const stacks: Record<ReaderFont, string | null> = {
    theme: String(tokens.fontReading),
    book: null,
    sans: String(tokens.fontInterface),
    serif: preset.fontSerif,
    mono: preset.fontMono
  }
  return {
    palette,
    font: stacks[font],
    isDark: luminance(palette.bg) < 0.45,
    pdfCanvas: canvas === 'theme' ? preset.reader.canvas : PDF_CANVAS[canvas]
  }
}

/** Reactive reader appearance (updates with reader settings and the app theme). */
export function useReaderLook(overrides?: EpubAppearance): ReaderLook & { lineHeight: number; paragraph: number; align: 'left' | 'justify'; fontSize: number; width: number } {
  const settings = useApp((x) => x.settings)
  const s = { ...settings, ...overrides }
  useAppearance((x) => x.state)
  useAppearance((x) => x.preview)
  return {
    ...readerLook(s.readerTheme, s.readerFont, s.pdfCanvas),
    lineHeight: s.readerLineHeight,
    paragraph: s.readerParagraphSpacing,
    align: s.readerAlign,
    fontSize: s.readerFontSize,
    width: s.readerWidth
  }
}

export const READER_THEME_OPTIONS: Array<{ value: ReaderTheme; label: string }> = [
  { value: 'follow', label: 'App' },
  { value: 'light', label: 'Light' },
  { value: 'sepia', label: 'Sepia' },
  { value: 'dark', label: 'Dark' }
]

export const READER_FONT_OPTIONS: Array<{ value: ReaderFont; label: string }> = [
  { value: 'theme', label: 'Theme' },
  { value: 'book', label: 'Book' },
  { value: 'sans', label: 'Sans' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Mono' }
]
