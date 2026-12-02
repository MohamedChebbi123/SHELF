// 07 — Nordic: Scandinavian restraint — cool slate, soft grey, muted blue, crisp lines, generous space.
import { BASE_TOKENS, FONTS } from './base'
import type { ThemePreset } from '../engine/types'

export const nordic: ThemePreset = {
  id: 'nordic',
  name: 'Nordic',
  description: 'Cool slate and frosted greys with a single muted blue — clarity, calm and generous space.',
  identity: ['Minimal', 'Clear', 'Restrained'],
  mode: 'light',
  tokens: {
    ...BASE_TOKENS,
    background: '#eef1f4',
    backgroundSecondary: '#e6eaef',
    titlebar: '#e9edf1',
    titlebarText: '#5b6676',
    sidebar: '#dfe5ec',
    sidebarText: '#24303d',
    surface: '#f8f9fb',
    surfaceElevated: '#ffffff',
    card: '#ffffff',
    border: '#d3dae3',
    text: '#1d2631',
    textSecondary: '#566273',
    muted: '#8792a1',
    accent: '#4a76a8',
    accentHover: '#3b6391',
    accentForeground: '#ffffff',
    accent2: '#7d9cb8',
    success: '#4c8c6a',
    warning: '#b98336',
    danger: '#b5524b',
    fontInterface: FONTS.segoe,
    fontHeading: FONTS.segoeDisplay,
    radius: 6,
    cardSpacing: 26,
    spacing: 1.1,
    shadow: 0.35,
    gradient: 0.3,
    glow: 0.2
  },
  backdrop: 'linear-gradient(180deg, #f2f4f7 0%, #eaeef2 100%)',
  shadowColor: '30 45 60',
  fontSerif: FONTS.charter,
  fontMono: FONTS.cascadia,
  reader: { bg: '#fbfcfd', fg: '#1d2631', muted: '#566273', border: '#d3dae3', code: '#eef1f4', link: '#3b6391', canvas: '#dde3ea' }
}
