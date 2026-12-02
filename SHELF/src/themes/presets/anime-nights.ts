// 03 — Anime Nights: cinematic night city, deep indigo, electric cyan and neon-pink light.
import { BASE_TOKENS, FONTS, svg } from './base'
import type { ThemePreset } from '../engine/types'

/** An abstract skyline with a few lit windows — no characters, logos or franchise art. */
function skyline(): string {
  let towers = ''
  let windows = ''
  let x = 0
  let seed = 7
  const rnd = (): number => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
  while (x < 1600) {
    const w = 40 + Math.round(rnd() * 70)
    const h = 120 + Math.round(rnd() * 260)
    towers += `<rect x="${x}" y="${900 - h}" width="${w - 4}" height="${h}"/>`
    for (let i = 0; i < 5; i++) {
      if (rnd() < 0.55) {
        const wx = x + 6 + Math.round(rnd() * (w - 20))
        const wy = 900 - h + 12 + Math.round(rnd() * (h - 30))
        windows += `<rect x="${wx}" y="${wy}" width="4" height="6" fill="${rnd() < 0.7 ? '#7fe9ff' : '#ff7ac0'}" fill-opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`
      }
    }
    x += w
  }
  return svg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
    <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1d4a"/><stop offset="1" stop-color="#0b0e26"/></linearGradient></defs>
    <g fill="url(#t)" fill-opacity="0.92">${towers}</g>${windows}
    <rect y="895" width="1600" height="5" fill="#35e0ff" fill-opacity="0.25"/>
  </svg>`
  )
}

export const animeNights: ThemePreset = {
  id: 'anime-nights',
  name: 'Anime Nights',
  description: 'A cinematic city after dark — deep indigo, electric cyan and soft neon-pink glow.',
  identity: ['Cinematic', 'Neon', 'Nocturnal'],
  mode: 'dark',
  tokens: {
    ...BASE_TOKENS,
    background: '#0b1022',
    backgroundSecondary: '#0e1430',
    titlebar: '#0a0e20',
    titlebarText: '#aab3e6',
    sidebar: '#0f1538',
    sidebarText: '#e8ebff',
    surface: '#141b3d',
    surfaceElevated: '#19214a',
    card: '#131a3a',
    border: '#283266',
    text: '#eef0ff',
    textSecondary: '#a9b1df',
    muted: '#6f78ad',
    accent: '#35e0ff',
    accentHover: '#7aeeff',
    accentForeground: '#04121c',
    accent2: '#ff4fa3',
    success: '#4ee0a0',
    warning: '#ffc857',
    danger: '#ff5c8a',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.bahnschrift,
    radius: 8,
    shadow: 1.2,
    blur: 10,
    surfaceOpacity: 0.86,
    glow: 1
  },
  backdrop: `${skyline()},
    radial-gradient(ellipse 60% 40% at 78% 18%, rgb(255 79 163 / 0.22), transparent 70%),
    radial-gradient(ellipse 55% 45% at 18% 30%, rgb(53 224 255 / 0.16), transparent 70%),
    linear-gradient(180deg, #0a0d24 0%, #161046 60%, #0b1022 100%)`,
  shadowColor: '0 0 0',
  fontSerif: FONTS.charter,
  fontMono: FONTS.cascadia,
  reader: { bg: '#10142c', fg: '#e6e9ff', muted: '#a3abd8', border: '#2a3366', code: '#1a2149', link: '#7aeeff', canvas: '#080b1b' }
}
