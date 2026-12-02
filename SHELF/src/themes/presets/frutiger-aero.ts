// 01 — Frutiger Aero: glossy glass, aquatic blues and greens, soft light, nature-meets-technology optimism.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

const waves = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
  <defs>
    <radialGradient id="g1" cx="0.2" cy="0.1" r="0.8"><stop offset="0" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>
    <linearGradient id="w1" x1="0" x2="1"><stop offset="0" stop-color="#5fd0f5" stop-opacity="0.55"/><stop offset="1" stop-color="#7be0b0" stop-opacity="0.45"/></linearGradient>
    <linearGradient id="w2" x1="0" x2="1"><stop offset="0" stop-color="#2fa4e3" stop-opacity="0.35"/><stop offset="1" stop-color="#3cc6c0" stop-opacity="0.3"/></linearGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#g1)"/>
  <path d="M0 640 C 300 560 520 720 820 650 S 1340 540 1600 610 L1600 900 L0 900Z" fill="url(#w1)"/>
  <path d="M0 720 C 360 650 620 800 980 730 S 1420 660 1600 700 L1600 900 L0 900Z" fill="url(#w2)"/>
  <path d="M0 640 C 300 560 520 720 820 650 S 1340 540 1600 610" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="2"/>
  <g fill="#ffffff" fill-opacity="0.35"><circle cx="1290" cy="200" r="70"/><circle cx="1390" cy="290" r="34"/><circle cx="1210" cy="320" r="20"/><circle cx="240" cy="520" r="26"/></g>
  <g fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2"><circle cx="1290" cy="200" r="70"/><circle cx="1390" cy="290" r="34"/></g>
</svg>`
)

export const frutigerAero: ThemePreset = {
  id: 'frutiger-aero',
  name: 'Frutiger Aero',
  description: 'Glossy glass, aquatic gradients and soft daylight — optimistic Vista-era technology.',
  identity: ['Glass', 'Aquatic', 'Glossy'],
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#d9f0fa',
    backgroundSecondary: '#c6e8f6',
    titlebar: '#a9dcf3',
    titlebarText: '#124a6e',
    sidebar: '#1f78b8',
    sidebarText: '#f2fbff',
    surface: '#f4fbff',
    surfaceElevated: '#f8fdff',
    card: '#ffffff',
    border: '#9fd0ea',
    text: '#0e3550',
    textSecondary: '#3d6680',
    muted: '#6a8fa4',
    accent: '#0e98d4',
    accentHover: '#0b7fb3',
    accentForeground: '#ffffff',
    accent2: '#38b97a',
    success: '#2f9e5e',
    warning: '#d9932b',
    danger: '#d24b46',
    radius: 10,
    cardSpacing: 22,
    shadow: 1.1,
    blur: 14,
    surfaceOpacity: 0.72,
    gradient: 1,
    glow: 0.7
  },
  backdrop: `${waves}, linear-gradient(180deg, #e9f8ff 0%, #bfe6f7 55%, #9fd9ef 100%)`,
  shadowColor: '14 60 100',
  fontSerif: FONTS.constantia,
  fontMono: FONTS.cascadia,
  reader: { bg: '#fbfeff', fg: '#10293b', muted: '#4b6b80', border: '#cfe6f2', code: '#eaf6fc', link: '#0b7fb3', canvas: '#cfe6f2' }
}
