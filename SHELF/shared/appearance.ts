// Appearance Studio: the typed token registry and persisted appearance state, shared by main and renderer.

export const PRESET_IDS = [
  'classic',
  'frutiger-aero',
  'windows-xp',
  'anime-nights',
  'sakura',
  'y2k-chrome',
  'dark-academia',
  'nordic',
  'retro-terminal',
  'cozy-library',
  'oled-midnight'
] as const
export type PresetId = (typeof PRESET_IDS)[number]

export type TokenCategory = 'colors' | 'typography' | 'layout' | 'effects'
export type TokenValue = string | number | boolean

interface BaseDef {
  key: string
  label: string
  category: TokenCategory
  /** CSS custom property written to :root (absent for tokens applied by the runtime, e.g. fontSize). */
  cssVar?: string
  hint?: string
}
export type TokenDef =
  | (BaseDef & { type: 'color' })
  | (BaseDef & { type: 'font'; role: 'interface' | 'heading' | 'reading' })
  | (BaseDef & { type: 'number'; min: number; max: number; step: number; unit?: string })
  | (BaseDef & { type: 'choice'; options: Array<{ value: string; label: string }> })
  | (BaseDef & { type: 'toggle' })

/** Every user-customizable design token. Presets provide a value for each. */
export const TOKEN_DEFS: TokenDef[] = [
  // Colors
  { key: 'background', label: 'Background', category: 'colors', type: 'color', cssVar: '--shelf-background' },
  { key: 'backgroundSecondary', label: 'Secondary background', category: 'colors', type: 'color', cssVar: '--shelf-background-secondary' },
  { key: 'titlebar', label: 'Title bar', category: 'colors', type: 'color', cssVar: '--shelf-titlebar' },
  { key: 'titlebarText', label: 'Title bar text', category: 'colors', type: 'color', cssVar: '--shelf-titlebar-text' },
  { key: 'sidebar', label: 'Sidebar', category: 'colors', type: 'color', cssVar: '--shelf-sidebar' },
  { key: 'sidebarText', label: 'Sidebar text', category: 'colors', type: 'color', cssVar: '--shelf-sidebar-text' },
  { key: 'surface', label: 'Surface', category: 'colors', type: 'color', cssVar: '--shelf-surface' },
  { key: 'surfaceElevated', label: 'Elevated surface', category: 'colors', type: 'color', cssVar: '--shelf-surface-elevated' },
  { key: 'card', label: 'Cards', category: 'colors', type: 'color', cssVar: '--shelf-card' },
  { key: 'border', label: 'Borders', category: 'colors', type: 'color', cssVar: '--shelf-border' },
  { key: 'text', label: 'Primary text', category: 'colors', type: 'color', cssVar: '--shelf-text' },
  { key: 'textSecondary', label: 'Secondary text', category: 'colors', type: 'color', cssVar: '--shelf-text-secondary' },
  { key: 'muted', label: 'Muted text', category: 'colors', type: 'color', cssVar: '--shelf-muted' },
  { key: 'accent', label: 'Accent', category: 'colors', type: 'color', cssVar: '--shelf-accent' },
  { key: 'accentHover', label: 'Accent hover', category: 'colors', type: 'color', cssVar: '--shelf-accent-hover' },
  { key: 'accentForeground', label: 'Text on accent', category: 'colors', type: 'color', cssVar: '--shelf-accent-foreground' },
  { key: 'accent2', label: 'Secondary accent', category: 'colors', type: 'color', cssVar: '--shelf-accent-2' },
  { key: 'success', label: 'Success', category: 'colors', type: 'color', cssVar: '--shelf-success' },
  { key: 'warning', label: 'Warning', category: 'colors', type: 'color', cssVar: '--shelf-warning' },
  { key: 'danger', label: 'Danger', category: 'colors', type: 'color', cssVar: '--shelf-danger' },
  // Typography
  { key: 'fontInterface', label: 'Interface font', category: 'typography', type: 'font', role: 'interface', cssVar: '--shelf-font-interface' },
  { key: 'fontHeading', label: 'Heading font', category: 'typography', type: 'font', role: 'heading', cssVar: '--shelf-font-heading' },
  { key: 'fontReading', label: 'Reading font', category: 'typography', type: 'font', role: 'reading', cssVar: '--shelf-font-reading', hint: 'Used by the reader when its font is set to "Theme".' },
  { key: 'fontSize', label: 'Base size', category: 'typography', type: 'number', min: 11, max: 16, step: 0.5, unit: 'px', hint: 'Scales the whole interface.' },
  { key: 'headingScale', label: 'Heading scale', category: 'typography', type: 'number', min: 0.8, max: 1.5, step: 0.05, unit: '×', cssVar: '--shelf-heading-scale' },
  { key: 'weightInterface', label: 'Interface weight', category: 'typography', type: 'number', min: 300, max: 600, step: 50, cssVar: '--shelf-weight' },
  { key: 'weightReading', label: 'Reading weight', category: 'typography', type: 'number', min: 300, max: 600, step: 50, cssVar: '--shelf-reading-weight' },
  // Layout
  {
    key: 'density',
    label: 'Density',
    category: 'layout',
    type: 'choice',
    options: [
      { value: 'compact', label: 'Compact' },
      { value: 'comfortable', label: 'Comfortable' },
      { value: 'spacious', label: 'Spacious' }
    ]
  },
  { key: 'radius', label: 'Corner radius', category: 'layout', type: 'number', min: 0, max: 18, step: 1, unit: 'px', cssVar: '--shelf-radius' },
  { key: 'cardSpacing', label: 'Card spacing', category: 'layout', type: 'number', min: 8, max: 40, step: 2, unit: 'px', cssVar: '--shelf-card-gap' },
  { key: 'spacing', label: 'Component spacing', category: 'layout', type: 'number', min: 0.8, max: 1.3, step: 0.05, unit: '×', cssVar: '--shelf-spacing' },
  // Effects
  { key: 'shadow', label: 'Shadow intensity', category: 'effects', type: 'number', min: 0, max: 2, step: 0.1, unit: '×', cssVar: '--shelf-shadow' },
  { key: 'blur', label: 'Glass blur', category: 'effects', type: 'number', min: 0, max: 24, step: 1, unit: 'px', cssVar: '--shelf-blur', hint: 'Applied to a few panels only (sidebar, title bar, dialogs).' },
  { key: 'surfaceOpacity', label: 'Surface opacity', category: 'effects', type: 'number', min: 0.4, max: 1, step: 0.02, cssVar: '--shelf-surface-alpha' },
  { key: 'gradient', label: 'Gradient intensity', category: 'effects', type: 'number', min: 0, max: 1.5, step: 0.1, unit: '×', cssVar: '--shelf-gradient' },
  { key: 'glow', label: 'Glow intensity', category: 'effects', type: 'number', min: 0, max: 1.5, step: 0.1, unit: '×', cssVar: '--shelf-glow' },
  { key: 'motion', label: 'Animation intensity', category: 'effects', type: 'number', min: 0, max: 1.5, step: 0.1, unit: '×', cssVar: '--shelf-motion', hint: 'Always off when Windows "reduce animations" is enabled.' },
  { key: 'decor', label: 'Decorative effects', category: 'effects', type: 'toggle', hint: 'Background art and ornamental details.' },
  { key: 'scanlines', label: 'CRT scanlines', category: 'effects', type: 'toggle', hint: 'Retro display effect. Off by default except in Retro Terminal.' }
]

export const TOKEN_KEYS = new Set(TOKEN_DEFS.map((t) => t.key))
export type TokenOverrides = Record<string, TokenValue>

export interface ThemeProfile {
  id: string
  name: string
  base: PresetId
  overrides: TokenOverrides
  createdAt: number
  updatedAt: number
}

export type BackgroundKind = 'theme' | 'solid' | 'gradient' | 'image'
export interface BackgroundSettings {
  kind: BackgroundKind
  color: string
  gradient: string
  /** File name inside Shelf's backgrounds folder (local copies only). */
  image: string | null
  fit: 'cover' | 'contain' | 'center' | 'tile'
  opacity: number
  overlay: number
  blur: number
}

export interface CustomCssState {
  enabled: boolean
  css: string
  /** The last stylesheet that passed validation and the interface health check. */
  lastGood: string
}

export type ActiveAppearance = { kind: 'preset'; id: PresetId } | { kind: 'profile'; id: string }

export interface AppearanceState {
  version: 1
  active: ActiveAppearance
  presetOverrides: Partial<Record<PresetId, TokenOverrides>>
  profiles: ThemeProfile[]
  background: BackgroundSettings
  customCss: CustomCssState
}

export const DEFAULT_BACKGROUND: BackgroundSettings = {
  kind: 'theme',
  color: '#1e2433',
  gradient: 'dusk',
  image: null,
  fit: 'cover',
  opacity: 1,
  overlay: 0.35,
  blur: 0
}

export const DEFAULT_APPEARANCE: AppearanceState = {
  version: 1,
  active: { kind: 'preset', id: 'classic' },
  presetOverrides: {},
  profiles: [],
  background: DEFAULT_BACKGROUND,
  customCss: { enabled: false, css: '', lastGood: '' }
}

/** Versioned, data-only theme package format (`.shelftheme.json`). Never contains code. */
export interface ThemePackage {
  format: 'shelf-theme'
  version: 1
  name: string
  base: PresetId
  overrides: TokenOverrides
}

/** Token values are inserted as CSS custom-property values: keep them inert. */
export const UNSAFE_VALUE = /url\s*\(|expression\s*\(|javascript:|@import|[<>{};\\]|\/\*/i

export const MAX_CUSTOM_CSS = 100_000
