// 04 — Sakura: Japanese spring stationery — warm ivory, pale rose and muted red, with faint petals.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

const petal = (x: number, y: number, r: number, o: number): string =>
  `<g transform="translate(${x} ${y}) rotate(${r})" fill="#e8a3ad" fill-opacity="${o}"><path d="M0 0 C 9 -10 22 -6 20 6 C 18 16 6 18 0 0Z"/></g>`

const petals = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="520" viewBox="0 0 520 520">
  ${petal(60, 80, 20, 0.22)}${petal(300, 40, -35, 0.16)}${petal(440, 210, 60, 0.2)}${petal(150, 330, -10, 0.14)}${petal(360, 420, 110, 0.18)}${petal(40, 470, 75, 0.12)}
  <g fill="#e8a3ad" fill-opacity="0.12"><circle cx="230" cy="190" r="3"/><circle cx="470" cy="80" r="2"/><circle cx="100" cy="250" r="2"/></g>
</svg>`
)

export const sakura: ThemePreset = {
  id: 'sakura',
  name: 'Sakura',
  description: 'Spring stationery — warm ivory paper, pale rose and a few drifting cherry petals.',
  identity: ['Elegant', 'Soft', 'Floral'],
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#fbf6f1',
    backgroundSecondary: '#f6ece6',
    titlebar: '#f7ede8',
    titlebarText: '#7a5459',
    sidebar: '#f3e2df',
    sidebarText: '#4a2c30',
    surface: '#fffdfa',
    surfaceElevated: '#ffffff',
    card: '#fffaf6',
    border: '#ecd3d1',
    text: '#3a2427',
    textSecondary: '#7a5a5e',
    muted: '#a68689',
    accent: '#bf4f67',
    accentHover: '#a43f57',
    accentForeground: '#ffffff',
    accent2: '#e8a3ad',
    success: '#5c9a6e',
    warning: '#cc9238',
    danger: '#b93a3a',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.palatino,
    fontReading: FONTS.constantia,
    radius: 10,
    cardSpacing: 22,
    shadow: 0.7,
    glow: 0.5
  },
  backdrop: `${petals}, radial-gradient(ellipse 70% 50% at 90% 0%, rgb(232 163 173 / 0.18), transparent 70%), #fbf6f1`,
  shadowColor: '120 60 70',
  fontSerif: FONTS.palatino,
  fontMono: FONTS.cascadia,
  reader: { bg: '#fffaf6', fg: '#3a2427', muted: '#7a5a5e', border: '#ecd3d1', code: '#f8ece8', link: '#a43f57', canvas: '#efe2dc' }
}
