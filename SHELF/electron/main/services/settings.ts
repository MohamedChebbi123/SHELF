import { z } from 'zod'
import { getDb } from '../db/database'
import { DEFAULT_SETTINGS, type SessionState, type Settings } from '../../../shared/types'

const sortKey = z.enum(['name-asc', 'name-desc', 'added', 'opened', 'modified', 'size'])

export const settingsPatchSchema = z
  .object({
    theme: z.enum(['dark', 'light', 'system']),
    accent: z.enum(['amber', 'blue', 'green', 'rose', 'violet', 'slate']),
    defaultView: z.enum(['grid', 'list']),
    defaultSort: sortKey,
    autoRefresh: z.boolean(),
    restoreTabs: z.boolean(),
    rememberPosition: z.boolean(),
    confirmExternalLinks: z.boolean(),
    readerZoom: z.enum(['fit-width', 'fit-page', 'actual']),
    readerFontSize: z.number().min(10).max(32),
    readerWidth: z.number().min(480).max(1400),
    readerLineHeight: z.number().min(1.1).max(2.4),
    readerTextTheme: z.enum(['default', 'sepia', 'paper']),
    readerFont: z.enum(['theme', 'book', 'sans', 'serif', 'mono']),
    readerTheme: z.enum(['follow', 'light', 'sepia', 'dark']),
    readerParagraphSpacing: z.number().min(0).max(2.5),
    readerAlign: z.enum(['left', 'justify']),
    pdfPageTone: z.enum(['original', 'warm', 'dark']),
    pdfCanvas: z.enum(['theme', 'light', 'gray', 'dark']),
    pdfMode: z.enum(['continuous', 'single']),
    epubTheme: z.enum(['auto', 'light', 'dark', 'sepia']),
    epubFlow: z.enum(['paginated', 'scrolled']),
    ocrLanguage: z.string().regex(/^[a-z_]{3,12}(\+[a-z_]{3,12}){0,3}$/),
    sidebarCollapsed: z.boolean(),
    sidebarWidth: z.number().min(200).max(420),
    recentSearches: z.array(z.string().max(200)).max(12)
  })
  .partial()
  .strict()

export const sessionSchema = z.object({
  tabs: z
    .array(
      z.object({
        id: z.string().max(64),
        docId: z.number().int().positive(),
        state: z
          .object({
            page: z.number().optional(),
            scroll: z.number().optional(),
            zoom: z.union([z.number(), z.enum(['fit-width', 'fit-page', 'actual'])]).optional(),
            mode: z.enum(['continuous', 'single']).optional(),
            location: z.string().max(2000).optional()
          })
          .strip()
      })
    )
    .max(100),
  activeTabId: z.string().max(64).nullable(),
  split: z
    .object({
      left: z.string().max(64).nullable(),
      right: z.string().max(64).nullable(),
      ratio: z.number().min(0.2).max(0.8)
    })
    .strip()
    .nullable()
    .optional()
})

function readKey<T>(key: string): T | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
  if (!row) return null
  try {
    return JSON.parse(row.value) as T
  } catch {
    return null
  }
}

function writeKey(key: string, value: unknown): void {
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))
}

export function getSettings(): Settings {
  const stored = readKey<Partial<Settings>>('settings') ?? {}
  // 0.2.0 -> 0.3.0: derive the unified reader theme from the old per-reader settings once.
  if (stored.readerTheme === undefined) {
    const epub = stored.epubTheme
    const flow = stored.readerTextTheme
    stored.readerTheme = epub && epub !== 'auto' ? epub : flow === 'sepia' ? 'sepia' : flow === 'paper' ? 'light' : 'follow'
  }
  const parsed = settingsPatchSchema.safeParse(stored)
  if (parsed.success) return { ...DEFAULT_SETTINGS, ...parsed.data }
  // Keep every valid field even if one stored value is invalid.
  const keep: Partial<Settings> = {}
  for (const [k, v] of Object.entries(stored)) {
    const one = settingsPatchSchema.safeParse({ [k]: v })
    if (one.success) Object.assign(keep, one.data)
  }
  return { ...DEFAULT_SETTINGS, ...keep }
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...settingsPatchSchema.parse(patch) }
  writeKey('settings', next)
  return next
}

/** Restores every setting to its default. Recent searches and the sidebar layout are kept. */
export function resetSettings(): Settings {
  const current = getSettings()
  const next: Settings = { ...DEFAULT_SETTINGS, recentSearches: current.recentSearches, sidebarCollapsed: current.sidebarCollapsed, sidebarWidth: current.sidebarWidth }
  writeKey('settings', next)
  return next
}

export function getSession(): SessionState | null {
  const s = readKey<SessionState>('session')
  const parsed = sessionSchema.safeParse(s)
  return parsed.success ? parsed.data : null
}

export function setSession(session: SessionState): void {
  writeKey('session', session)
}
