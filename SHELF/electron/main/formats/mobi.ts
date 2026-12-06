// Kindle books without DRM (.mobi, .azw3, .azw): the chapters in reading order, with their pictures, title,
// author and cover. KF8 (AZW3, and the newer half of most .mobi files) is read first; older MOBI files fall back to
// the MOBI 6 reader. Books locked with DRM are refused with a sentence: Shelf does not remove DRM.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, isAbsolute } from 'node:path'
import { cleanAuthor, cleanTitle, descriptionFrom, yearFrom } from '../indexer/meta'
import { t as tx } from '../../../shared/i18n'
import { htmlToText } from './html'
import { dataUri, FormatError, imageMime, MAX_TEXT_CHARS, type Converted } from './types'

export type KindleCheck = 'ok' | 'drm' | 'invalid'

/** Reads the Palm database header: a Kindle book is a BOOKMOBI database whose first record says whether it is encrypted. */
export function checkKindle(bytes: Uint8Array): KindleCheck {
  if (bytes.byteLength < 86) return 'invalid'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const kind = new TextDecoder('latin1').decode(bytes.subarray(60, 68))
  if (kind !== 'BOOKMOBI') return 'invalid'
  const records = view.getUint16(76)
  if (!records) return 'invalid'
  const record0 = view.getUint32(78)
  if (record0 + 16 > bytes.byteLength) return 'invalid'
  // PalmDOC header: compression (2), unused (2), text length (4), record count (2), record size (2), encryption (2).
  return view.getUint16(record0 + 12) !== 0 ? 'drm' : 'ok'
}

interface Book {
  getSpine(): { id: string }[]
  loadChapter(id: string): { html: string } | undefined
  getMetadata(): { title?: string; author?: string[]; language?: unknown; publisher?: string; published?: string; description?: string }
  getCoverImage(): string
  destroy(): void
}

async function open(bytes: Uint8Array, dir: string): Promise<Book> {
  const parser = await import('@lingo-reader/mobi-parser')
  // The parser keeps a view on the whole buffer: hand it a copy that starts at byte 0.
  const own = (): Uint8Array => new Uint8Array(bytes)
  try {
    return (await parser.initKf8File(own(), dir)) as unknown as Book
  } catch {
    return (await parser.initMobiFile(own(), dir)) as unknown as Book
  }
}

export async function convertMobi(bytes: Uint8Array): Promise<Converted> {
  const check = checkKindle(bytes)
  if (check === 'drm') throw new FormatError(tx('This Kindle book is protected by DRM and cannot be opened. Shelf only opens Kindle books without DRM.'))
  if (check === 'invalid') throw new FormatError(tx('This file is not a valid Kindle book (.mobi or .azw3).'))

  // The parser writes the book's pictures to a folder; it is a private temporary one, removed afterwards.
  const dir = await mkdtemp(join(tmpdir(), 'shelf-mobi-'))
  try {
    let book: Book
    try {
      book = await open(bytes, dir)
    } catch {
      throw new FormatError(tx('This file is not a valid Kindle book (.mobi or .azw3).'))
    }
    const warnings: string[] = []
    const inside = (p: string): boolean => {
      const rel = relative(dir, p)
      return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel)
    }
    const pictures = new Map<string, string | null>()
    const picture = async (p: string): Promise<string | null> => {
      if (!pictures.has(p)) pictures.set(p, inside(p) ? dataUri(await readFile(p), imageMime(p)) : null)
      return pictures.get(p)!
    }

    let html = ''
    for (const { id } of book.getSpine()) {
      let chapter: string
      try {
        chapter = book.loadChapter(id)?.html ?? ''
      } catch {
        warnings.push(`Chapter not shown: ${id}`)
        continue
      }
      // Pictures saved by the parser become data: URIs; anything else (remote, missing) is dropped.
      const parts = chapter.split(/((?:src|poster)="[^"]*")/)
      for (let i = 1; i < parts.length; i += 2) {
        const [, name, value] = /^(\w+)="([^"]*)"$/.exec(parts[i])!
        if (value.startsWith('data:')) continue
        const uri = await picture(value).catch(() => null)
        if (!uri) warnings.push(`Picture not shown: ${value.slice(-60)}`)
        parts[i] = `${name}="${uri ?? ''}"`
      }
      html += parts.join('') + '\n'
    }
    // Old MOBI files mark page breaks with <mbp:pagebreak>; links to positions in the file do not survive.
    html = html.replace(/<mbp:pagebreak\s*\/?>/gi, '<hr>').replace(/href="filepos:\d+"/g, '')
    const text = (await htmlToText(html)).slice(0, MAX_TEXT_CHARS)
    if (!text.trim() && !html.includes('<img')) throw new FormatError(tx('This Kindle book has no text that can be shown.'))

    const meta = book.getMetadata()
    let cover: Uint8Array | null = null
    try {
      const path = book.getCoverImage()
      if (path && inside(path)) cover = await readFile(path)
    } catch {
      warnings.push('Cover not read')
    }
    book.destroy()
    const language = Array.isArray(meta.language) ? meta.language[0] : meta.language
    return {
      html,
      pages: [text],
      pageCount: null,
      title: cleanTitle(meta.title),
      author: cleanAuthor((meta.author ?? []).join(', ')),
      language: typeof language === 'string' && language ? language.slice(0, 64) : null,
      publisher: meta.publisher?.slice(0, 300) || null,
      year: yearFrom(meta.published),
      description: descriptionFrom(meta.description ? await htmlToText(meta.description) : null),
      cover,
      warnings: [...new Set(warnings)].slice(0, 20)
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
