// 09 — Cozy Library: warm cream paper, walnut shelves, amber lamplight and forest green.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

const paper = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260">
  <filter id="p"><feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.3  0 0 0 0 0.15  0 0 0 0.07 0"/></filter>
  <rect width="260" height="260" filter="url(#p)"/>
</svg>`
)

export const cozyLibrary: ThemePreset = {
  id: 'cozy-library',
  name: 'Cozy Library',
  description: 'Warm cream paper, walnut shelves and amber lamplight — a reading room you want to stay in.',
  identity: ['Warm', 'Inviting', 'Paper'],
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#f6efe2',
    backgroundSecondary: '#efe4d2',
    titlebar: '#efe4d2',
    titlebarText: '#6a5643',
    sidebar: '#3b2c22',
    sidebarText: '#f3e6d0',
    surface: '#fbf6ec',
    surfaceElevated: '#fffaf1',
    card: '#fdf8ef',
    border: '#e1d1b8',
    text: '#3a2a1f',
    textSecondary: '#6e5844',
    muted: '#9c8670',
    accent: '#a9691f',
    accentHover: '#8d5618',
    accentForeground: '#ffffff',
    accent2: '#4f6b4a',
    success: '#4f6b4a',
    warning: '#c68a2e',
    danger: '#b4473a',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.georgia,
    fontReading: FONTS.georgia,
    headingScale: 1.05,
    radius: 8,
    cardSpacing: 22,
    shadow: 0.9,
    glow: 0.5
  },
  backdrop: `${paper}, radial-gradient(ellipse 60% 45% at 85% 5%, rgb(240 180 90 / 0.18), transparent 70%), #f6efe2`,
  shadowColor: '80 50 20',
  fontSerif: FONTS.georgia,
  fontMono: FONTS.cascadia,
  reader: { bg: '#fbf5e9', fg: '#3a2a1f', muted: '#6e5844', border: '#e1d1b8', code: '#f1e6d2', link: '#8d5618', canvas: '#e7dac3' }
}
