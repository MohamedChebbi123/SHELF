// 08 — Retro Terminal: phosphor green on near-black, monospace everything, optional CRT scanlines.
import { BASE_TOKENS, FONTS } from './base'
import type { ThemePreset } from '../engine/types'

export const retroTerminal: ThemePreset = {
  id: 'retro-terminal',
  name: 'Retro Terminal',
  description: 'Phosphor green on near-black, monospace throughout, command-line details and optional scanlines.',
  identity: ['Monospace', 'Phosphor', 'Command line'],
  mode: 'dark',
  tokens: {
    ...BASE_TOKENS,
    background: '#050806',
    backgroundSecondary: '#070b08',
    titlebar: '#030504',
    titlebarText: '#2fae58',
    sidebar: '#070c09',
    sidebarText: '#5df58a',
    surface: '#08110b',
    surfaceElevated: '#0b170f',
    card: '#08110a',
    border: '#1b5a2d',
    text: '#5df58a',
    textSecondary: '#3fc46b',
    muted: '#2a8a49',
    accent: '#39ff6a',
    accentHover: '#8dffa9',
    accentForeground: '#021006',
    accent2: '#e8d44d',
    success: '#39ff6a',
    warning: '#e8d44d',
    danger: '#ff5f56',
    fontInterface: FONTS.cascadia,
    fontHeading: FONTS.cascadia,
    fontReading: FONTS.cascadia,
    headingScale: 0.9,
    radius: 0,
    cardSpacing: 18,
    shadow: 0,
    gradient: 0.4,
    glow: 0.8,
    scanlines: true
  },
  backdrop: 'radial-gradient(ellipse 80% 70% at 50% 45%, rgb(57 255 106 / 0.05), transparent 70%), #050806',
  shadowColor: '0 0 0',
  fontSerif: FONTS.cascadia,
  fontMono: FONTS.cascadia,
  reader: { bg: '#060a07', fg: '#62f28f', muted: '#3fb065', border: '#1b5a2d', code: '#0b170f', link: '#e8d44d', canvas: '#020302' }
}
