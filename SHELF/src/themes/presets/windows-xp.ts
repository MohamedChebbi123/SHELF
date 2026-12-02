// 02 — Windows XP Luna: royal blue chrome, green primary actions, beveled controls, Tahoma.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

const hills = svg(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
  <defs><linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc65a" stop-opacity="0.32"/><stop offset="1" stop-color="#4b9a2f" stop-opacity="0.22"/></linearGradient></defs>
  <path d="M0 780 C 380 640 820 660 1180 740 S 1500 760 1600 720 L1600 900 L0 900Z" fill="url(#h)"/>
</svg>`
)

export const windowsXp: ThemePreset = {
  id: 'windows-xp',
  name: 'Windows XP Luna',
  description: 'Royal-blue chrome, green go-buttons and soft bevels — early-2000s desktop, polished.',
  identity: ['Luna', 'Beveled', 'Nostalgic'],
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#ece9d8',
    backgroundSecondary: '#e3e0cd',
    titlebar: '#0a56d6',
    titlebarText: '#eaf1ff',
    sidebar: '#2459c4',
    sidebarText: '#ffffff',
    surface: '#ffffff',
    surfaceElevated: '#ffffff',
    card: '#ffffff',
    border: '#9fb3d1',
    text: '#141414',
    textSecondary: '#3c4a63',
    muted: '#6c7891',
    accent: '#2f9a3a',
    accentHover: '#24802d',
    accentForeground: '#ffffff',
    accent2: '#316ac5',
    success: '#2f9a3a',
    warning: '#e08a12',
    danger: '#c8362b',
    fontInterface: FONTS.tahoma,
    fontHeading: FONTS.trebuchet,
    fontReading: FONTS.verdana,
    radius: 5,
    cardSpacing: 18,
    shadow: 0.9,
    gradient: 1,
    glow: 0.4
  },
  backdrop: `${hills}, linear-gradient(180deg, #f3f1e6 0%, #ece9d8 100%)`,
  shadowColor: '0 30 80',
  fontSerif: FONTS.georgia,
  fontMono: "'Lucida Console', Consolas, monospace",
  reader: { bg: '#ffffff', fg: '#141414', muted: '#4b5568', border: '#c7d3e6', code: '#f1f4fa', link: '#0b4fc4', canvas: '#8da9d6' }
}
