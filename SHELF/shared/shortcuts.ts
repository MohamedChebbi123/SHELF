export const DEFAULT_SHORTCUTS = {
  find: ['Ctrl+F'],
  search: ['Ctrl+Shift+F'],
  palette: ['Ctrl+K', 'Ctrl+P'],
  openFiles: ['Ctrl+O'],
  addFolder: ['Ctrl+Shift+O'],
  nextTab: ['Ctrl+Tab'],
  previousTab: ['Ctrl+Shift+Tab'],
  tab1: ['Ctrl+1'],
  tab2: ['Ctrl+2'],
  tab3: ['Ctrl+3'],
  tab4: ['Ctrl+4'],
  tab5: ['Ctrl+5'],
  tab6: ['Ctrl+6'],
  tab7: ['Ctrl+7'],
  tab8: ['Ctrl+8'],
  lastTab: ['Ctrl+9'],
  closeTab: ['Ctrl+W'],
  reopenTab: ['Ctrl+Shift+T'],
  favorite: ['Ctrl+B'],
  bookmark: ['Ctrl+D'],
  selectAll: ['Ctrl+A'],
  zoomIn: ['Ctrl+Plus', 'Ctrl+='],
  zoomOut: ['Ctrl+-'],
  resetZoom: ['Ctrl+0'],
  previousPage: ['ArrowLeft', 'PageUp', 'Shift+Space'],
  nextPage: ['ArrowRight', 'PageDown', 'Space'],
  firstPage: ['Home'],
  lastPage: ['End'],
  splitView: ['Ctrl+\\'],
  fullscreen: ['F11'],
  settings: ['Ctrl+,']
} as const

export type ShortcutAction = keyof typeof DEFAULT_SHORTCUTS
export type ShortcutOverrides = Partial<Record<ShortcutAction, string | null>>
export const SHORTCUT_ACTIONS = Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]

export function bindingsFor(overrides: ShortcutOverrides, action: ShortcutAction): readonly string[] {
  const custom = overrides[action]
  return custom === undefined ? DEFAULT_SHORTCUTS[action] : custom === null ? [] : [custom]
}

const PAGE_ACTIONS = new Set<ShortcutAction>(['previousPage', 'nextPage', 'firstPage', 'lastPage'])
const PAGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Space'])
const FUNCTION_KEY = /^F(?:[1-9]|1[01])$/
const COMBO = /^(Ctrl\+)?(Alt\+)?(Shift\+)?([\p{L}\p{N}\p{P}\p{S}]|Plus|Tab|Space|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|PageUp|PageDown|Home|End|Backspace|Delete|Enter|F(?:[1-9]|1[01]))$/u

export function validShortcut(action: ShortcutAction, binding: string): boolean {
  const match = COMBO.exec(binding)
  if (!match || binding === 'Ctrl+Alt+Shift+R' || binding.endsWith('++')) return false
  const [, ctrl, alt, shift, key] = match
  if (key !== key.toUpperCase() && key.length === 1) return false
  if (shift && key === 'Plus') return false
  return Boolean(ctrl || alt || FUNCTION_KEY.test(key) || (PAGE_ACTIONS.has(action) && PAGE_KEYS.has(key)))
}

export function hasShortcutConflict(overrides: ShortcutOverrides): boolean {
  const seen = new Set<string>()
  for (const action of SHORTCUT_ACTIONS) {
    for (const key of bindingsFor(overrides, action)) {
      if (seen.has(key)) return true
      seen.add(key)
    }
  }
  return false
}

export function shortcutFromEvent(event: KeyboardEvent): string | undefined {
  if (event.isComposing || /^(?:AltGraph|Alt|Control|Meta|Shift|Dead|Process|Unidentified)$/.test(event.key)) return
  const raw = event.key
  const altGraph = event.getModifierState('AltGraph')
  if (altGraph && raw !== '\\') return
  const ctrl = event.ctrlKey || event.metaKey
  const key = raw === ' ' ? 'Space' : raw === '+' ? 'Plus' : raw.length === 1 ? raw.toUpperCase() : raw
  return [
    ctrl && 'Ctrl',
    event.altKey && !altGraph && 'Alt',
    event.shiftKey && raw !== '+' && 'Shift',
    key
  ].filter(Boolean).join('+')
}

const KEY_LABELS: Record<string, string> = {
  Plus: '+',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageUp: 'PgUp',
  PageDown: 'PgDn'
}

export function formatShortcut(binding: string): string {
  return binding.split('+').map((part) => KEY_LABELS[part] ?? part).join('+')
}

export function shortcutLabel(overrides: ShortcutOverrides, action: ShortcutAction): string | undefined {
  const first = bindingsFor(overrides, action)[0]
  return first && formatShortcut(first)
}
