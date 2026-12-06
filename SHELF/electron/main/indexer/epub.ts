// EPUB indexing: package metadata, per-chapter text (for search) and a cover thumbnail.
// Rendering is done by epub.js in the renderer; this only reads the container for the index.
import { readFile, writeFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { parentPort } from 'node:worker_threads'
import JSZip from 'jszip'
import { DOMParser } from '@xmldom/xmldom'
import type { IndexJob, IndexResult } from './protocol'
import { descriptionFrom, yearFrom } from './meta'

const MAX_CHARS = 6_000_000
const BLOCK = new Set(['p', 'div', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'section', 'article', 'dd', 'dt', 'td', 'th'])
// Font obfuscation is not DRM — books using it are still readable.
const FONT_OBFUSCATION = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/

export class EpubError extends Error {}

export function parseXml(xml: string, mime = 'application/xml'): Document {
  const silent = { warning: () => undefined, error: () => undefined, fatalError: () => undefined }
  return new DOMParser({ errorHandler: silent }).parseFromString(xml, mime) as unknown as Document
}

/** Elements by local name, ignoring namespace prefixes (dc:title, opf:meta …). */
export function byLocal(root: Document | Element, name: string): Element[] {
  const all = root.getElementsByTagName('*')
  const out: Element[] = []
  for (let i = 0; i < all.length; i++) {
    const el = all[i]
    const local = (el.localName || el.nodeName).replace(/^.*:/, '').toLowerCase()
    if (local === name) out.push(el)
  }
  return out
}

const textOf = (el: Element | undefined): string | null => {
  const t = el?.textContent?.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, 300) : null
}

function htmlToText(xhtml: string): string {
  const doc = parseXml(xhtml, 'application/xhtml+xml')
  const body = byLocal(doc, 'body')[0]
  if (!body) {
    // Malformed markup: fall back to tag stripping.
    return xhtml.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  }
  let out = ''
  const walk = (n: Node): void => {
    if (n.nodeType === 3) {
      out += (n as Text).data
      return
    }
    if (n.nodeType !== 1) return
    const name = ((n as Element).localName || n.nodeName).toLowerCase()
    if (name === 'script' || name === 'style') return
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c)
    if (BLOCK.has(name)) out += '\n'
  }
  walk(body)
  return out
}

const normalize = (s: string): string => s.replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()

async function zipText(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path) ?? zip.file(decodeURIComponent(path))
  return f ? f.async('string') : null
}

export async function indexEpub(job: IndexJob): Promise<IndexResult> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(await readFile(job.path))
  } catch {
    throw new EpubError('This EPUB file is damaged or is not a valid EPUB archive.')
  }

  const container = await zipText(zip, 'META-INF/container.xml')
  if (!container) throw new EpubError('This EPUB is malformed (missing META-INF/container.xml).')
  const rootfile = byLocal(parseXml(container), 'rootfile')[0]?.getAttribute('full-path')
  if (!rootfile) throw new EpubError('This EPUB is malformed (no package document declared).')

  const encryption = await zipText(zip, 'META-INF/encryption.xml')
  if (encryption) {
    const methods = byLocal(parseXml(encryption), 'encryptionmethod').map((m) => m.getAttribute('Algorithm') ?? '')
    if (methods.some((m) => !FONT_OBFUSCATION.test(m))) {
      throw new EpubError('This EPUB is protected by DRM and cannot be opened in Shelf.')
    }
  }

  const opfXml = await zipText(zip, rootfile)
  if (!opfXml) throw new EpubError('This EPUB is malformed (package document not found).')
  const opf = parseXml(opfXml)
  const base = posix.dirname(rootfile) === '.' ? '' : posix.dirname(rootfile)
  const resolve = (href: string): string => posix.normalize(posix.join(base, href.split('#')[0]))

  const metaEl = byLocal(opf, 'metadata')[0]
  const title = textOf(metaEl ? byLocal(metaEl, 'title')[0] : undefined)
  const author = metaEl
    ? byLocal(metaEl, 'creator')
        .map((c) => textOf(c))
        .filter(Boolean)
        .slice(0, 3)
        .join(', ') || null
    : null
  const language = textOf(metaEl ? byLocal(metaEl, 'language')[0] : undefined)
  const publisher = textOf(metaEl ? byLocal(metaEl, 'publisher')[0] : undefined)
  const year = yearFrom(metaEl ? byLocal(metaEl, 'date')[0]?.textContent : undefined)
  const description = descriptionFrom(metaEl ? byLocal(metaEl, 'description')[0]?.textContent : undefined)

  const manifest = new Map<string, { href: string; type: string; props: string }>()
  for (const item of byLocal(opf, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (id && href) manifest.set(id, { href: resolve(href), type: item.getAttribute('media-type') ?? '', props: item.getAttribute('properties') ?? '' })
  }
  const spine = byLocal(opf, 'itemref')
    .map((r) => manifest.get(r.getAttribute('idref') ?? ''))
    .filter((m): m is { href: string; type: string; props: string } => Boolean(m))
  if (!spine.length) throw new EpubError('This EPUB has no readable chapters.')

  // Chapter text: one search "page" per spine item, so results can open the right chapter.
  const pages: string[] = []
  let chars = 0
  let truncated = false
  for (const [n, item] of spine.entries()) {
    if (n % 10 === 9) parentPort?.postMessage({ kind: 'beat' })
    if (chars > MAX_CHARS) {
      truncated = true
      pages.push('')
      continue
    }
    const xhtml = await zipText(zip, item.href)
    const text = xhtml ? normalize(htmlToText(xhtml)) : ''
    chars += text.length
    pages.push(text)
  }

  // Cover: EPUB 3 "cover-image" property, EPUB 2 <meta name="cover">, or an image named like a cover.
  let coverHref: string | undefined
  for (const m of manifest.values()) if (m.props.split(/\s+/).includes('cover-image')) coverHref = m.href
  if (!coverHref) {
    const metaCover = byLocal(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content')
    if (metaCover) coverHref = manifest.get(metaCover)?.href
  }
  if (!coverHref) {
    for (const [id, m] of manifest) if (m.type.startsWith('image/') && /cover/i.test(id + m.href)) coverHref = m.href
  }
  let thumb = false
  if (coverHref) {
    const f = zip.file(coverHref) ?? zip.file(decodeURIComponent(coverHref))
    if (f) thumb = await renderCover(await f.async('nodebuffer'), job.thumbPath).catch(() => false)
  }

  return { id: job.id, ok: true, pages, pageCount: spine.length, title, author, language, publisher, year, description, thumb, truncated }
}

/** Writes a cover picture as the library thumbnail (JPEG, at most 440×640). */
export async function renderCover(image: Buffer, out: string): Promise<boolean> {
  const canvasLib = await import('@napi-rs/canvas')
  const img = await canvasLib.loadImage(image)
  if (!img.width || !img.height) return false
  const scale = Math.min(440 / img.width, 640 / img.height, 1)
  const w = Math.max(1, Math.round(img.width * scale))
  const h = Math.max(1, Math.round(img.height * scale))
  const canvas = canvasLib.createCanvas(w, h)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  await writeFile(out, await canvas.encode('jpeg', 84))
  return true
}
