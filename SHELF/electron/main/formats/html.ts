// Saved web pages (.html, .htm) and the HTML helpers the other converters share (text for search).
// Scripts never run: the page is reduced to its body markup here and sanitized again in the renderer, and remote
// pictures are never loaded. Pictures saved next to the page ("Page_files/…") are served through shelf://asset.
import type { ChildNode, Element } from 'domhandler'
import { decodeText } from '../services/text'
import { cleanAuthor, cleanTitle, descriptionFrom } from '../indexer/meta'
import { MAX_TEXT_CHARS, normalizeSpace, type Converted } from './types'

type Html = typeof import('htmlparser2')
let lib: Html | null = null
/** htmlparser2 is an ES module: loaded on first use. */
export async function htmlparser(): Promise<Html> {
  lib ??= await import('htmlparser2')
  return lib
}

const BLOCK = new Set([
  'p', 'div', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'section', 'article', 'header',
  'footer', 'aside', 'nav', 'main', 'figure', 'figcaption', 'dd', 'dt', 'ul', 'ol', 'dl', 'table', 'hr', 'address'
])
const CELL = new Set(['td', 'th'])
/** Never shown and never searched. */
const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'head', 'title', 'svg', 'math', 'iframe', 'object', 'canvas'])

/** Plain text of parsed HTML nodes: one line per block element; table cells are separated by spaces. */
export function nodesText(nodes: ChildNode[]): string {
  const out: string[] = []
  let size = 0
  const walk = (list: ChildNode[]): void => {
    for (const n of list) {
      if (size > MAX_TEXT_CHARS) return
      if (n.type === 'text') {
        out.push(n.data)
        size += n.data.length
      } else if (n.type === 'tag' || n.type === 'script' || n.type === 'style') {
        const name = (n as Element).name.toLowerCase()
        if (HIDDEN.has(name)) continue
        const block = BLOCK.has(name)
        if (block) out.push('\n')
        walk((n as Element).children)
        if (CELL.has(name)) out.push('\t')
        if (block) out.push('\n')
      }
    }
  }
  walk(nodes)
  return normalizeSpace(out.join('')).replace(/\n{2,}/g, '\n')
}

/** Plain text of an HTML fragment (for search). */
export async function htmlToText(html: string): Promise<string> {
  const { parseDocument } = await htmlparser()
  return nodesText(parseDocument(html).children)
}

/** The page's declared character set, when the bytes name one the browser engine knows. */
function declaredCharset(bytes: Uint8Array): string | null {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 4096)).toString('latin1')
  const m = /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)
  if (!m) return null
  try {
    return new TextDecoder(m[1].toLowerCase()).encoding
  } catch {
    return null
  }
}

/** Decodes a web page: a byte-order mark first, then the page's <meta charset>, then UTF-8 / Windows-1252. */
export function decodeHtml(bytes: Uint8Array): string {
  const bom = bytes[0] === 0xef || bytes[0] === 0xff || bytes[0] === 0xfe
  const charset = bom ? null : declaredCharset(bytes)
  if (charset && charset !== 'utf-8') return new TextDecoder(charset).decode(bytes)
  return decodeText(bytes).text
}

export async function convertHtml(bytes: Uint8Array): Promise<Converted> {
  const { parseDocument, DomUtils } = await htmlparser()
  const doc = parseDocument(decodeHtml(bytes), { lowerCaseTags: true, lowerCaseAttributeNames: true })
  const find = (name: string): Element | null => DomUtils.findOne((e) => e.name === name, doc.children, true)
  const meta = (key: string): string | undefined =>
    DomUtils.findOne((e) => e.name === 'meta' && [e.attribs.name, e.attribs.property].some((v) => v?.toLowerCase() === key), doc.children, true)
      ?.attribs.content
  const titleEl = find('title')
  const title = cleanTitle(titleEl ? DomUtils.textContent(titleEl) : undefined) ?? cleanTitle(meta('og:title'))
  const language = find('html')?.attribs.lang?.trim().slice(0, 64) || null
  const author = cleanAuthor(meta('author'))
  const description = descriptionFrom(meta('description') ?? meta('og:description'))
  const body = find('body')
  const root: ChildNode[] = body ? body.children : doc.children
  // Drop what can never be shown before serializing (the renderer would remove it anyway).
  for (const el of DomUtils.findAll((e) => HIDDEN.has(e.name) || e.name === 'link' || e.name === 'meta' || e.name === 'base', root)) {
    DomUtils.removeElement(el)
  }
  const html = root.map((n) => DomUtils.getOuterHTML(n, { decodeEntities: false })).join('')
  const text = nodesText(root)
  return {
    html,
    pages: [text.slice(0, MAX_TEXT_CHARS)],
    pageCount: null,
    title,
    author,
    language,
    description,
    assets: true,
    warnings: []
  }
}
