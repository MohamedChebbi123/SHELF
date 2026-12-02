import type { PresetId } from '@shared/appearance'
import type { ThemePreset } from '../engine/types'
import { classicDark } from './classic'
import { frutigerAero } from './frutiger-aero'
import { windowsXp } from './windows-xp'
import { animeNights } from './anime-nights'
import { sakura } from './sakura'
import { y2kChrome } from './y2k-chrome'
import { darkAcademia } from './dark-academia'
import { nordic } from './nordic'
import { retroTerminal } from './retro-terminal'
import { cozyLibrary } from './cozy-library'
import { oledMidnight } from './oled-midnight'

export { classicDark, classicLight, CLASSIC_ACCENTS } from './classic'
export { FONTS, FONT_CHOICES } from './base'

/** Gallery order. Classic is resolved by mode at runtime (see resolve.ts). */
export const PRESETS: ThemePreset[] = [
  classicDark,
  frutigerAero,
  windowsXp,
  animeNights,
  sakura,
  y2kChrome,
  darkAcademia,
  nordic,
  retroTerminal,
  cozyLibrary,
  oledMidnight
]

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((p) => [p.id, p])) as Record<PresetId, ThemePreset>
