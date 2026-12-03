// Opt-in, per library folder: a ".shelf.json" file in each directory keeps the tags, favorite flag, edited metadata
// and notes of the documents next to it. The information then travels with the files (another computer, a new
// installation, a lost database), and is plain JSON that other tools can read.
//
// Rules: Shelf's database stays the reference. A sidecar is only *read* for documents that have no Shelf data yet,
// and it is rewritten from the database whenever that data changes. Nothing else in the folder is touched.
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from '../db/database'
import { trace } from '../diagnostics'
import type { SidecarResult } from '../../../shared/types'

export const SIDECAR_NAME = '.shelf.json'
const FORMAT = 'shelf-sidecar'
const MAX_BYTES = 8 * 1024 * 1024

export interface SidecarEntry {
  tags?: string[]
  favorite?: boolean
  title?: string
  author?: string
  publisher?: string
  year?: string
  language?: string
  description?: string
  notes?: string[]
}

interface SidecarFile {
  format: typeof FORMAT
  version: 1
  about: string
  updatedAt: string
  /** Keyed by file name (in this directory). */
  documents: Record<string, SidecarEntry>
}

const ABOUT = 'Written by Shelf (document library). Tags, favorites, edited metadata and notes of the files in this folder.'

const dirOf = (root: string, relDir: string): string => (relDir ? join(root, ...relDir.split('/')) : root)

/* ---------- Reading ---------- */

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

/**
 * Parses a sidecar defensively: unknown fields are ignored, bad values dropped, sizes bounded.
 * Returns null when the text is not a file written by Shelf (another program's ".shelf.json").
 */
export function parseSidecar(text: string): Record<string, SidecarEntry> | null {
  const raw = JSON.parse(text) as Partial<SidecarFile> | null
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT || typeof raw.documents !== 'object' || raw.documents === null) return null
  const out: Record<string, SidecarEntry> = {}
  for (const [name, v] of Object.entries(raw.documents).slice(0, 20_000)) {
    if (!name || name.length > 500 || /[\\/]/.test(name) || typeof v !== 'object' || v === null) continue
    const e = v as Record<string, unknown>
    const entry: SidecarEntry = {}
    if (Array.isArray(e.tags)) {
      const tags = [...new Set(e.tags.map((t) => str(t, 100)).filter((t): t is string => Boolean(t)))].slice(0, 100)
      if (tags.length) entry.tags = tags
    }
    if (e.favorite === true) entry.favorite = true
    for (const k of ['title', 'author', 'publisher'] as const) {
      const s = str(e[k], 500)
      if (s) entry[k] = s
    }
    const lang = str(e.language, 64)
    if (lang) entry.language = lang
    const year = str(e.year, 32)
    if (year) entry.year = year
    const description = str(e.description, 5000)
    if (description) entry.description = description
    if (Array.isArray(e.notes)) {
      const notes = e.notes.map((n) => str(n, 20_000)).filter((n): n is string => Boolean(n)).slice(0, 200)
      if (notes.length) entry.notes = notes
    }
    if (Object.keys(entry).length) out[name] = entry
  }
  return out
}

/**
 * The directory's ".shelf.json": absent, written by Shelf (its entries), or "foreign" — anything Shelf cannot prove
 * it wrote (another program's file, unreadable, unparseable, oversized). A foreign file is never read, rewritten
 * or deleted.
 */
type SidecarState = { kind: 'absent' } | { kind: 'ours'; entries: Record<string, SidecarEntry> } | { kind: 'foreign' }

function readSidecar(dir: string): SidecarState {
  const file = join(dir, SIDECAR_NAME)
  try {
    if (!existsSync(file)) return { kind: 'absent' }
    if (!statSync(file).isFile() || statSync(file).size > MAX_BYTES) return { kind: 'foreign' }
    const entries = parseSidecar(readFileSync(file, 'utf8').replace(/^﻿/, ''))
    return entries ? { kind: 'ours', entries } : { kind: 'foreign' }
  } catch (e) {
    trace(`sidecar read failed ${file}: ${(e as Error).message}`)
    return { kind: 'foreign' }
  }
}

/* ---------- Database <-> entries ---------- */

interface DocRow {
  id: number
  name: string
  favorite: number
  user_title: string | null
  user_author: string | null
  user_publisher: string | null
  user_language: string | null
  user_year: string | null
  user_description: string | null
}

function entryFromDb(d: DocRow): SidecarEntry | null {
  const db = getDb()
  const tags = (
    db
      .prepare('SELECT t.name FROM tags t JOIN document_tags dt ON dt.tag_id = t.id WHERE dt.document_id = ? ORDER BY t.name COLLATE NOCASE')
      .pluck()
      .all(d.id) as string[]
  )
  const notes = db.prepare('SELECT body FROM document_notes WHERE document_id = ? ORDER BY created_at').pluck().all(d.id) as string[]
  const e: SidecarEntry = {}
  if (tags.length) e.tags = tags
  if (d.favorite) e.favorite = true
  if (d.user_title) e.title = d.user_title
  if (d.user_author) e.author = d.user_author
  if (d.user_publisher) e.publisher = d.user_publisher
  if (d.user_language) e.language = d.user_language
  if (d.user_year) e.year = d.user_year
  if (d.user_description) e.description = d.user_description
  if (notes.length) e.notes = notes
  return Object.keys(e).length ? e : null
}

/** True when Shelf holds nothing of its own for the document (only then is a sidecar applied to it). */
function hasNoShelfData(d: DocRow): boolean {
  if (d.favorite || d.user_title || d.user_author || d.user_publisher || d.user_language || d.user_year || d.user_description) return false
  const db = getDb()
  if (db.prepare('SELECT 1 FROM document_tags WHERE document_id = ? LIMIT 1').get(d.id)) return false
  if (db.prepare('SELECT 1 FROM document_notes WHERE document_id = ? LIMIT 1').get(d.id)) return false
  return true
}

function applyEntry(docId: number, e: SidecarEntry): void {
  const db = getDb()
  for (const name of e.tags ?? []) {
    let tagId = db.prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE').pluck().get(name) as number | undefined
    if (tagId === undefined) tagId = Number(db.prepare('INSERT INTO tags (name, color) VALUES (?, NULL)').run(name).lastInsertRowid)
    db.prepare('INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)').run(docId, tagId)
  }
  db.prepare(
    `UPDATE documents SET favorite = ?, user_title = ?, user_author = ?, user_publisher = ?, user_language = ?, user_year = ?,
       user_description = ? WHERE id = ?`
  ).run(e.favorite ? 1 : 0, e.title ?? null, e.author ?? null, e.publisher ?? null, e.language ?? null, e.year ?? null, e.description ?? null, docId)
  const now = Date.now()
  for (const body of e.notes ?? []) {
    db.prepare('INSERT INTO document_notes (document_id, body, created_at, updated_at) VALUES (?, ?, ?, ?)').run(docId, body, now, now)
  }
}

const DOC_COLS = 'id, name, favorite, user_title, user_author, user_publisher, user_language, user_year, user_description'

function folderRoot(folderId: number): { path: string; sidecar: boolean } | null {
  const r = getDb().prepare('SELECT path, sidecar FROM folders WHERE id = ?').get(folderId) as { path: string; sidecar: number } | undefined
  return r ? { path: r.path, sidecar: r.sidecar === 1 } : null
}

function relDirs(folderId: number): string[] {
  return getDb().prepare('SELECT DISTINCT rel_dir FROM documents WHERE folder_id = ?').pluck().all(folderId) as string[]
}

/* ---------- Writing ---------- */

/** Rewrites one directory's sidecar from the database. Returns false when the file could not be written. */
export function writeSidecarDir(folderId: number, relDir: string): boolean {
  const root = folderRoot(folderId)
  if (!root) return true
  const dir = dirOf(root.path, relDir)
  if (!existsSync(dir)) return true
  const file = join(dir, SIDECAR_NAME)
  const docs = getDb()
    .prepare(`SELECT ${DOC_COLS} FROM documents WHERE folder_id = ? AND rel_dir = ? AND missing = 0 ORDER BY name COLLATE NOCASE`)
    .all(folderId, relDir) as DocRow[]
  const known = new Set(docs.map((d) => d.name.toLowerCase()))
  const documents: Record<string, SidecarEntry> = {}
  for (const d of docs) {
    const e = entryFromDb(d)
    if (e) documents[d.name] = e
  }
  const previous = readSidecar(dir)
  if (previous.kind === 'foreign') {
    trace(`sidecar not written: ${file} exists and was not written by Shelf`)
    return false
  }
  // Keep entries for files Shelf does not know (yet) but that are still there.
  for (const [name, e] of Object.entries(previous.kind === 'ours' ? previous.entries : {})) {
    if (!known.has(name.toLowerCase()) && existsSync(join(dir, name))) documents[name] = e
  }
  try {
    if (!Object.keys(documents).length) {
      // Nothing to keep: remove our own file, never create an empty one.
      if (previous.kind === 'ours') rmSync(file, { force: true })
      return true
    }
    const body: SidecarFile = { format: FORMAT, version: 1, about: ABOUT, updatedAt: new Date().toISOString(), documents }
    const text = JSON.stringify(body, null, 2) + '\n'
    if (previous.kind === 'ours' && readFileSync(file, 'utf8').replace(/"updatedAt": "[^"]*"/, '') === text.replace(/"updatedAt": "[^"]*"/, '')) {
      return true // unchanged: do not touch the file (avoids needless sync traffic)
    }
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, text, 'utf8')
    renameSync(tmp, file)
    return true
  } catch (e) {
    trace(`sidecar write failed ${file}: ${(e as Error).message}`)
    try {
      rmSync(`${file}.${process.pid}.tmp`, { force: true })
    } catch {
      /* ignore */
    }
    return false
  }
}

/* ---------- Folder-level operations ---------- */

/** Applies existing sidecars to the folder's documents that have no Shelf data yet. */
export function importSidecars(folderId: number): number {
  const root = folderRoot(folderId)
  if (!root) return 0
  const db = getDb()
  let imported = 0
  for (const relDir of relDirs(folderId)) {
    const state = readSidecar(dirOf(root.path, relDir))
    if (state.kind !== 'ours') continue
    const entries = state.entries
    const docs = db.prepare(`SELECT ${DOC_COLS} FROM documents WHERE folder_id = ? AND rel_dir = ?`).all(folderId, relDir) as DocRow[]
    const byName = new Map(docs.map((d) => [d.name.toLowerCase(), d]))
    db.transaction(() => {
      for (const [name, e] of Object.entries(entries)) {
        const d = byName.get(name.toLowerCase())
        if (d && hasNoShelfData(d)) {
          applyEntry(d.id, e)
          imported++
        }
      }
    })()
  }
  if (imported) trace(`sidecar: imported ${imported} document(s) for folder ${folderId}`)
  return imported
}

export function writeAllSidecars(folderId: number): { written: number; failed: number } {
  let written = 0
  let failed = 0
  for (const relDir of relDirs(folderId)) {
    if (writeSidecarDir(folderId, relDir)) written++
    else failed++
  }
  return { written, failed }
}

/** Turns the option on (import existing files, then write) or off (existing files are left as they are). */
export function setFolderSidecar(folderId: number, enabled: boolean): SidecarResult {
  getDb().prepare('UPDATE folders SET sidecar = ? WHERE id = ?').run(enabled ? 1 : 0, folderId)
  if (!enabled) return { imported: 0, written: 0, failed: 0 }
  const imported = importSidecars(folderId)
  const { failed } = writeAllSidecars(folderId)
  const root = folderRoot(folderId)
  const written = root ? relDirs(folderId).filter((d) => readSidecar(dirOf(root.path, d)).kind === 'ours').length : 0
  return { imported, written, failed }
}

/* ---------- Change tracking ---------- */

const dirty = new Map<number, Set<string>>()
let timer: NodeJS.Timeout | null = null

/** Schedules a rewrite of the sidecars of these documents' directories (only in folders with the option on). */
export function markDocsDirty(docIds: number[]): void {
  if (!docIds.length) return
  const db = getDb()
  const stmt = db.prepare('SELECT d.folder_id, d.rel_dir FROM documents d JOIN folders f ON f.id = d.folder_id WHERE d.id = ? AND f.sidecar = 1')
  for (const id of docIds.slice(0, 100_000)) {
    const r = stmt.get(id) as { folder_id: number; rel_dir: string } | undefined
    if (!r) continue
    if (!dirty.has(r.folder_id)) dirty.set(r.folder_id, new Set())
    dirty.get(r.folder_id)!.add(r.rel_dir)
  }
  if (dirty.size && !timer) timer = setTimeout(flushSidecars, 1500)
}

export function docsWithTag(tagId: number): number[] {
  return getDb().prepare('SELECT document_id FROM document_tags WHERE tag_id = ?').pluck().all(tagId) as number[]
}

export function docOfNote(noteId: number): number | null {
  return (getDb().prepare('SELECT document_id FROM document_notes WHERE id = ?').pluck().get(noteId) as number | undefined) ?? null
}

export function flushSidecars(): void {
  if (timer) clearTimeout(timer)
  timer = null
  const work = [...dirty.entries()]
  dirty.clear()
  for (const [folderId, dirs] of work) for (const d of dirs) writeSidecarDir(folderId, d)
}
