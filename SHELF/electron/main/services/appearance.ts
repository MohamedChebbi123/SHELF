// Appearance Studio persistence: validated state in the settings table, local background images,
// and plain-text import/export of themes and CSS. Nothing here ever executes user content.
import { app } from 'electron'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { z } from 'zod'
import { getDb } from '../db/database'
import {
  DEFAULT_APPEARANCE,
  MAX_CUSTOM_CSS,
  PRESET_IDS,
  TOKEN_KEYS,
  UNSAFE_VALUE,
  type AppearanceState
} from '../../../shared/appearance'
import { t as tx } from '../../../shared/i18n'

const presetId = z.enum(PRESET_IDS)
const tokenValue = z.union([
  z.number().finite(),
  z.boolean(),
  z
    .string()
    .max(300)
    .refine((v) => !UNSAFE_VALUE.test(v), 'Unsafe token value.')
])
const overrides = z
  .record(z.string(), tokenValue)
  .refine((o) => Object.keys(o).every((k) => TOKEN_KEYS.has(k)), 'Unknown design token.')
  .refine((o) => Object.keys(o).length <= 80, 'Too many tokens.')
const color = z.string().max(64).refine((v) => !UNSAFE_VALUE.test(v), 'Unsafe color.')

export const appearanceSchema = z.object({
  version: z.literal(1),
  active: z.union([z.object({ kind: z.literal('preset'), id: presetId }), z.object({ kind: z.literal('profile'), id: z.string().max(64) })]),
  presetOverrides: z.partialRecord(presetId, overrides),
  profiles: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        name: z.string().trim().min(1).max(80),
        base: presetId,
        overrides,
        createdAt: z.number(),
        updatedAt: z.number()
      })
    )
    .max(50),
  background: z.object({
    kind: z.enum(['theme', 'solid', 'gradient', 'image']),
    color,
    gradient: z.string().max(40),
    image: z
      .string()
      .regex(/^[a-f0-9]{16}\.(png|jpe?g|webp)$/)
      .nullable(),
    fit: z.enum(['cover', 'contain', 'center', 'tile']),
    opacity: z.number().min(0).max(1),
    overlay: z.number().min(0).max(0.95),
    blur: z.number().min(0).max(30)
  }),
  customCss: z.object({
    enabled: z.boolean(),
    css: z.string().max(MAX_CUSTOM_CSS),
    lastGood: z.string().max(MAX_CUSTOM_CSS)
  })
})

export function getAppearance(): AppearanceState {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = 'appearance'").get() as { value: string } | undefined
  if (!row) return DEFAULT_APPEARANCE
  try {
    const parsed = appearanceSchema.safeParse(JSON.parse(row.value))
    // A damaged record never breaks startup: fall back to defaults (the bad value is kept until overwritten).
    return parsed.success ? (parsed.data as AppearanceState) : DEFAULT_APPEARANCE
  } catch {
    return DEFAULT_APPEARANCE
  }
}

export function setAppearance(state: AppearanceState): AppearanceState {
  const valid = appearanceSchema.parse(state) as AppearanceState
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES ('appearance', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(valid))
  // Remove background files that are no longer referenced.
  pruneBackgrounds(valid.background.image)
  return valid
}

/* ---------------------------------------------------------------- backgrounds */

const MAX_IMAGE_BYTES = 12 * 1024 * 1024

export function backgroundsDir(): string {
  const dir = join(app.getPath('userData'), 'backgrounds')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Copies a user-chosen local image into Shelf's own folder and returns its stored name. */
export function importBackground(file: string): string {
  const ext = extname(file).toLowerCase().replace('.jpeg', '.jpg')
  if (!['.png', '.jpg', '.webp'].includes(ext)) throw new Error(tx('Choose a PNG, JPEG or WebP image.'))
  const size = statSync(file).size
  if (size > MAX_IMAGE_BYTES) throw new Error(tx('This image is too large (over 12 MB). Choose a smaller image to keep Shelf fast.'))
  const data = readFileSync(file)
  const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}${ext}`
  const target = join(backgroundsDir(), name)
  if (!existsSync(target)) copyFileSync(file, target)
  return name
}

function pruneBackgrounds(keep: string | null): void {
  try {
    const dir = backgroundsDir()
    for (const f of readdirSync(dir)) if (f !== keep) rmSync(join(dir, f), { force: true })
  } catch {
    /* best effort */
  }
}

export function backgroundFile(name: string): string | null {
  if (!/^[a-f0-9]{16}\.(png|jpe?g|webp)$/.test(name)) return null
  const p = join(backgroundsDir(), name)
  return existsSync(p) ? p : null
}

/* ---------------------------------------------------------------- files */

const MAX_IMPORT_BYTES = 512 * 1024

export function readTextFile(path: string): string {
  if (statSync(path).size > MAX_IMPORT_BYTES) throw new Error(tx('This file is too large (over 512 KB).'))
  return readFileSync(path, 'utf8')
}

export function writeTextFile(path: string, content: string): void {
  writeFileSync(path, content, 'utf8')
}
