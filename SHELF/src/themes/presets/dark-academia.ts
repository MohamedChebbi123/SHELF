// 06 — Dark Academia: an old university library — espresso, walnut, burgundy, antique gold, serif headings.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

const grain = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
  <filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.85  0 0 0 0 0.7  0 0 0 0 0.5  0 0 0 0.06 0"/></filter>
  <rect width="240" height="240" filter="url(#n)"/>
</svg>`
)

export const darkAcademia: ThemePreset = {
  id: 'dark-academia',
  name: 'Dark Academia',
  description: 'Espresso and walnut, burgundy bindings and antique gold — an old university reading room.',
  identity: ['Scholarly', 'Warm', 'Classical'],
  mode: 'dark',
  tokens: {
    ...BASE_TOKENS,
    background: '#1c1511',
    backgroundSecondary: '#18120f',
    titlebar: '#17110e',
    titlebarText: '#bfa886',
    sidebar: '#241a14',
    sidebarText: '#ecdfc6',
    surface: '#261d17',
    surfaceElevated: '#2e231c',
    card: '#2a201a',
    border: '#4a3628',
    text: '#efe3cc',
    textSecondary: '#c2ac8a',
    muted: '#8c7559',
    accent: '#c9a24a',
    accentHover: '#ddb85c',
    accentForeground: '#1d1410',
    accent2: '#8a2a36',
    success: '#8fae6b',
    warning: '#d6a350',
    danger: '#d0605a',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.palatino,
    fontReading: FONTS.palatino,
    headingScale: 1.08,
    radius: 3,
    cardSpacing: 22,
    shadow: 1.1,
    glow: 0.4
  },
  backdrop: `${grain}, radial-gradient(ellipse 90% 70% at 50% 40%, transparent 40%, rgb(0 0 0 / 0.45) 100%), #1c1511`,
  shadowColor: '0 0 0',
  fontSerif: FONTS.palatino,
  fontMono: FONTS.cascadia,
  reader: { bg: '#efe4cf', fg: '#2b2118', muted: '#6b5844', border: '#d7c6a6', code: '#e5d7bb', link: '#7a2531', canvas: '#14100d' }
}
