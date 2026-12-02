// 10 — OLED Midnight: true black, graphite layers, hairline borders and a restrained violet accent.
import { BASE_TOKENS, FONTS } from './base'
import type { ThemePreset } from '../engine/types'

export const oledMidnight: ThemePreset = {
  id: 'oled-midnight',
  name: 'OLED Midnight',
  description: 'True black with graphite layers, hairline borders and a precise violet accent — made for OLED.',
  identity: ['True black', 'Precise', 'High contrast'],
  mode: 'dark',
  tokens: {
    ...BASE_TOKENS,
    background: '#000000',
    backgroundSecondary: '#000000',
    titlebar: '#000000',
    titlebarText: '#8e8e9a',
    sidebar: '#050506',
    sidebarText: '#ececf1',
    surface: '#0b0b0e',
    surfaceElevated: '#111115',
    card: '#09090c',
    border: '#1d1d24',
    text: '#f4f4f7',
    textSecondary: '#a4a4af',
    muted: '#666672',
    accent: '#8b7bff',
    accentHover: '#a99dff',
    accentForeground: '#0a0620',
    accent2: '#5ad1ff',
    success: '#4fd18b',
    warning: '#f2b84b',
    danger: '#ff6b6b',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.segoeDisplay,
    radius: 8,
    shadow: 0,
    gradient: 0.3,
    glow: 0.6
  },
  backdrop: 'none',
  shadowColor: '0 0 0',
  fontSerif: FONTS.charter,
  fontMono: FONTS.cascadia,
  reader: { bg: '#000000', fg: '#e8e8ee', muted: '#9a9aa6', border: '#24242c', code: '#111115', link: '#a99dff', canvas: '#000000' }
}
