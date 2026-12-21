import { app } from 'electron'
import { z } from 'zod'
import { getDb } from '../db/database'
import { hasShortcutConflict, SHORTCUT_ACTIONS, validShortcut, type ShortcutAction } from '../../../shared/shortcuts'
import { resolveLanguage, setLanguage } from '../../../shared/i18n'
import { DEFAULT_SETTINGS, DOC_TYPES, EPUB_FONT_WEIGHTS, OPTIONAL_SCAN_TYPES, SORT_KEYS, type SessionState, type Settings } from '../../../shared/types'
import type { StudySession } from '../../../shared/types'
import { randomUUID } from 'node:crypto'

const sortKey = z.enum(SORT_KEYS)

export const documentQuery = z.object({
  nav: z.enum(['all', 'recent', 'favorites', 'reading', 'missing']),
  types: z.array(z.enum(DOC_TYPES)).optional(),
  folderId: z.number().int().min(0).nullable().optional(),
  dir: z.string().max(4096).nullable().optional(),
  dirExact: z.boolean().optional(),
  tagIds: z.array(z.number().int().positive()).max(50).optional(),
  collectionId: z.number().int().positive().nullable().optional(),
  favoritesOnly: z.boolean().optional(),
  unsearchableOnly: z.boolean().optional(),
  author: z.string().max(500).nullable().optional(),
  language: z.string().max(64).nullable().optional(),
  yearFrom: z.number().int().min(0).max(9999).nullable().optional(),
  yearTo: z.number().int().min(0).max(9999).nullable().optional(),
  text: z.string().max(300).optional(),
  sort: sortKey
})

const epubAppearanceSchema = z.object({
  readerFont: z.enum(['theme', 'book', 'sans', 'serif', 'mono']),
  readerTheme: z.enum(['follow', 'light', 'sepia', 'dark']),
  readerWidth: z.number().min(480).max(1400),
  readerLineHeight: z.number().min(1.1).max(2.4),
  readerParagraphSpacing: z.number().min(0).max(2.5),
  readerAlign: z.enum(['left', 'justify']),
  epubFlow: z.enum(['paginated', 'scrolled']),
  epubFontWeight: z.enum(EPUB_FONT_WEIGHTS),
  epubTextScale: z.number().min(0.5).max(3)
}).partial().strict()

export const settingsPatchSchema = z
  .object({
    language: z.enum(['auto', 'en', 'fr', 'es', 'it', 'de']),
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
    epubFontWeight: z.enum(EPUB_FONT_WEIGHTS),
    epubTextScale: z.number().min(0.5).max(3),
    epubBooks: z.record(z.string().regex(/^[1-9][0-9]{0,15}:[0-9]{1,16}$/), epubAppearanceSchema),
    savedViews: z.array(z.object({ id: z.uuid(), name: z.string().trim().min(1).max(120), query: documentQuery })).max(200),
    ocrLanguage: z.string().regex(/^[a-z_]{3,12}(\+[a-z_]{3,12}){0,3}$/),
    ocrQuality: z.enum(['fast', 'balanced', 'high']),
    ocrRetries: z.boolean(),
    ocrMaxMegapixels: z.number().int().min(2).max(16),
    sidebarCollapsed: z.boolean(),
    sidebarWidth: z.number().min(200).max(420),
    recentSearches: z.array(z.string().max(200)).max(12),
    shortcuts: z.partialRecord(z.enum(SHORTCUT_ACTIONS), z.string().max(48).nullable()).refine((overrides) =>
      !hasShortcutConflict(overrides) && Object.entries(overrides).every(([action, binding]) => binding === null || validShortcut(action as ShortcutAction, binding))
    ),
    checkUpdates: z.boolean(),
    scanOptionalTypes: z.array(z.enum(OPTIONAL_SCAN_TYPES)).max(OPTIONAL_SCAN_TYPES.length)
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
            rotation: z.number().int().min(0).max(270).multipleOf(90).optional(),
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
      bottomLeft: z.string().max(64).nullable().optional(),
      bottomRight: z.string().max(64).nullable().optional(),
      rowRatio: z.number().min(0.2).max(0.8).optional(),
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

/** OCR language matching the system language when Shelf bundles it (French and Arabic), else English. */
export function systemOcrLanguage(locale: string): string {
  const lang = locale.toLowerCase().split(/[-_]/)[0]
  return lang === 'fr' ? 'fra' : lang === 'ar' ? 'ara' : 'eng'
}

export function getSettings(): Settings {
  const stored = readKey<Partial<Settings>>('settings') ?? {}
  // First run: recognize scanned text in the system language rather than always English.
  if (stored.ocrLanguage === undefined) {
    let locale = 'en'
    try {
      locale = app.getPreferredSystemLanguages()[0] ?? app.getLocale()
    } catch {
      /* not available before app ready or in tests */
    }
    stored.ocrLanguage = systemOcrLanguage(locale)
  }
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
  applyLanguage(next)
  return next
}

/**
 * 0.11.1 changed the default theme from dark to the system's. Called once at startup: a library that existed before
 * and never stored a theme keeps the dark one it has always shown; a new install stores 'system', so later starts
 * do not mistake it for an older library.
 */
export function settleDefaultTheme(): void {
  const stored = readKey<Partial<Settings>>('settings')
  if (stored?.theme) return
  const libraryExists =
    stored !== null || (getDb().prepare('SELECT EXISTS(SELECT 1 FROM documents) OR EXISTS(SELECT 1 FROM folders) AS e').get() as { e: number }).e === 1
  writeKey('settings', { ...(stored ?? {}), theme: libraryExists ? 'dark' : 'system' })
}

/** Restores every setting to its default. Recent searches and the sidebar layout are kept. */
export function resetSettings(): Settings {
  const current = getSettings()
  const next: Settings = { ...DEFAULT_SETTINGS, recentSearches: current.recentSearches, savedViews: current.savedViews, sidebarCollapsed: current.sidebarCollapsed, sidebarWidth: current.sidebarWidth }
  writeKey('settings', next)
  applyLanguage(next)
  return next
}

/** Applies the interface language to main-process texts (dialogs, error messages). */
export function applyLanguage(settings: Settings = getSettings()): void {
  setLanguage(resolveLanguage(settings.language, systemLocale()))
}

/**
 * The system language as Chromium sees it, which is also the renderer's navigator.language: main-process dialogs
 * and the interface then always agree on the language.
 */
export function systemLocale(): string {
  try {
    return app.getLocale() || 'en'
  } catch {
    return 'en' /* tests */
  }
}

export function getSession(): SessionState | null {
  const s = readKey<SessionState>('session')
  const parsed = sessionSchema.safeParse(s)
  return parsed.success ? parsed.data : null
}

export function setSession(session: SessionState): void {
  writeKey('session', session)
}

export function getStudySessions(): StudySession[] {
  return readKey<StudySession[]>('studySessions') ?? []
}

export function saveStudySession(name: string, layout: SessionState): StudySession {
  const session = { id: randomUUID(), name, layout }
  writeKey('studySessions', [...getStudySessions(), session])
  return session
}

export function deleteStudySession(id: string): void {
  writeKey('studySessions', getStudySessions().filter((session) => session.id !== id))
}
