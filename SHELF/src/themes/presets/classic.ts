// Classic — Shelf's original look (0.1/0.2). Follows the Dark / Light / System setting and the accent choice.
import type { AccentColor } from '@shared/types'
import { BASE_TOKENS, FONTS } from './base'
import type { ThemePreset } from '../engine/types'

const shared = {
  id: 'classic' as const,
  name: 'Classic',
  description: "Shelf's original calm, book-like interface — follows your light or dark preference.",
  identity: ['Calm', 'Neutral', 'Original'],
  backdrop: 'none',
  shadowColor: '0 0 0',
  fontSerif: FONTS.charter,
  fontMono: FONTS.cascadia
}

export const classicDark: ThemePreset = {
  ...shared,
  mode: 'dark',
  tokens: {
    ...BASE_TOKENS,
    background: '#141416',
    backgroundSecondary: '#141416',
    titlebar: '#141416',
    titlebarText: '#a1a1aa',
    sidebar: '#19191c',
    sidebarText: '#ececef',
    surface: '#1c1c20',
    surfaceElevated: '#202024',
    card: '#1c1c20',
    border: 'rgb(255 255 255 / 0.065)',
    text: '#ececef',
    textSecondary: '#a1a1aa',
    muted: '#6d6d75',
    accent: '#d9a55a',
    accentHover: '#e3b46f',
    accentForeground: '#1a1206',
    accent2: '#8f7ae6',
    success: '#6cbf86',
    danger: '#e5675f'
  },
  reader: { bg: '#141416', fg: '#ececef', muted: '#a1a1aa', border: 'rgb(255 255 255 / 0.12)', code: '#232328', link: '#e3b46f', canvas: '#0f0f11' }
}

export const classicLight: ThemePreset = {
  ...shared,
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#f7f6f3',
    backgroundSecondary: '#f7f6f3',
    titlebar: '#f7f6f3',
    titlebarText: '#66666c',
    sidebar: '#efede8',
    sidebarText: '#1d1d1f',
    surface: '#ffffff',
    surfaceElevated: '#ffffff',
    card: '#ffffff',
    border: 'rgb(0 0 0 / 0.075)',
    text: '#1d1d1f',
    textSecondary: '#66666c',
    muted: '#97979d',
    accent: '#c8913f',
    accentHover: '#b07a2a',
    accentForeground: '#1a1206',
    accent2: '#7b65d6',
    success: '#3f8f5a',
    danger: '#c2413a'
  },
  reader: { bg: '#f7f6f3', fg: '#1d1d1f', muted: '#66666c', border: 'rgb(0 0 0 / 0.13)', code: '#f0eee9', link: '#b07a2a', canvas: '#e9e7e2' }
}

/** The original accent palette (Settings → Appearance in 0.2.0). */
export const CLASSIC_ACCENTS: Record<AccentColor, { accent: string; accentHover: string; accentForeground: string; dark?: { accent: string; accentHover: string } }> = {
  amber: { accent: '#c8913f', accentHover: '#b07a2a', accentForeground: '#1a1206', dark: { accent: '#d9a55a', accentHover: '#e3b46f' } },
  blue: { accent: '#4f8fe6', accentHover: '#3c7bd2', accentForeground: '#ffffff' },
  green: { accent: '#4fa874', accentHover: '#3d9262', accentForeground: '#ffffff' },
  rose: { accent: '#d9677a', accentHover: '#c45266', accentForeground: '#ffffff' },
  violet: { accent: '#8f7ae6', accentHover: '#7b65d6', accentForeground: '#ffffff' },
  slate: { accent: '#8b95a7', accentHover: '#758095', accentForeground: '#0f1115' }
}
