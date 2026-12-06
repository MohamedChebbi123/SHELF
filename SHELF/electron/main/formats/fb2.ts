// FictionBook (.fb2): the XML e-book format common in Eastern Europe. Sections become headings, poems and
// epigraphs keep their shape, notes link to the notes at the end, and pictures come from the <binary> elements.
import { parseXml } from '../indexer/epub'
import { cleanAuthor, cleanTitle, descriptionFrom, yearFrom } from '../indexer/meta'
import { t as tx } from '../../../shared/i18n'
import { htmlToText } from './html'
import { escapeHtml, FormatError, MAX_TEXT_CHARS, type Converted } from './types'

const local = (n: Node): string => ((n as Element).localName || n.nodeName).replace(/^.*:/, '')
const elements = (el: Element | null | undefined, name?: string): Element[] => {
  const out: Element[] = []
  for (let c = el?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || local(c) === name)) out.push(c as Element)
  return out
}
const first = (el: Element | null | undefined, name: string): Element | undefined => elements(el, name)[0]
const href = (el: Element): string => {
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    if ((a.localName || a.name.replace(/^.*:/, '')) === 'href') return a.value
  }
  return ''
}
const textOf = (el: Element | undefined): string => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

/** Decodes the file using the encoding named in its XML declaration (Russian books are often windows-1251). */
export function decodeXml(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3))
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(200, bytes.byteLength)).toString('latin1')
  const declared = /^<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1]
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder(declared?.toLowerCase() ?? 'utf-8')
  } catch {
    decoder = new TextDecoder('utf-8')
  }
  return decoder.decode(bytes)
}

interface Ctx {
  binaries: Map<string, { type: string; data: string }>
  warnings: string[]
}

function inline(el: Element, ctx: Ctx): string {
  let out = ''
  for (let c = el.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === 3 || c.nodeType === 4) {
      out += escapeHtml(c.nodeValue ?? '')
      continue
    }
    if (c.nodeType !== 1) continue
    const e = c as Element
    const inner = inline(e, ctx)
    switch (local(e)) {
      case 'emphasis':
        out += `<em>${inner}</em>`
        break
      case 'strong':
        out += `<strong>${inner}</strong>`
        break
      case 'strikethrough':
        out += `<s>${inner}</s>`
        break
      case 'sub':
        out += `<sub>${inner}</sub>`
        break
      case 'sup':
        out += `<sup>${inner}</sup>`
        break
      case 'code':
        out += `<code>${inner}</code>`
        break
      case 'a': {
        const h = href(e)
        if (h.startsWith('#')) out += `<a href="${escapeHtml(h)}">${e.getAttribute('type') === 'note' ? `<sup>${inner}</sup>` : inner}</a>`
        else if (/^(https?:|mailto:)/i.test(h)) out += `<a href="${escapeHtml(h)}">${inner}</a>`
        else out += inner
        break
      }
      case 'image':
        out += image(e, ctx)
        break
      default:
        out += inner
    }
  }
  return out
}

function image(el: Element, ctx: Ctx): string {
  const id = href(el).replace(/^#/, '')
  const bin = ctx.binaries.get(id)
  if (!bin) {
    if (id) ctx.warnings.push(`Picture not found: ${id}`)
    return ''
  }
  const alt = el.getAttribute('alt') ?? el.getAttribute('title') ?? ''
  return `<img src="data:${bin.type};base64,${bin.data}" alt="${escapeHtml(alt)}">`
}

/** One block element; `depth` is 1 in the body, 2 in its sections, 3 in theirs… (the heading level of a title). */
function block(el: Element, depth: number, ctx: Ctx): string {
  const id = el.getAttribute('id')
  const idAttr = id ? ` id="${escapeHtml(id)}"` : ''
  switch (local(el)) {
    case 'p':
      return `<p${idAttr}>${inline(el, ctx)}</p>\n`
    case 'empty-line':
      return '<p><br></p>\n'
    case 'subtitle':
      return `<h${Math.min(6, depth + 1)}${idAttr}>${inline(el, ctx)}</h${Math.min(6, depth + 1)}>\n`
    case 'title': {
      const h = Math.min(6, Math.max(1, depth))
      return `<h${h}${idAttr}>${elements(el)
        .map((p) => (local(p) === 'empty-line' ? '' : inline(p, ctx)))
        .filter(Boolean)
        .join('<br>')}</h${h}>\n`
    }
    case 'section':
      return `<section${idAttr}>\n${elements(el)
        .map((c) => block(c, depth + 1, ctx))
        .join('')}</section>\n`
    case 'epigraph':
    case 'cite':
      return `<blockquote${idAttr}>${elements(el)
        .map((c) => (local(c) === 'text-author' ? `<p><em>${inline(c, ctx)}</em></p>` : block(c, depth, ctx)))
        .join('')}</blockquote>\n`
    case 'poem':
      return `<div${idAttr} class="poem">${elements(el)
        .map((c) => {
          if (local(c) === 'stanza') return `<p>${elements(c, 'v').map((v) => inline(v, ctx)).join('<br>')}</p>`
          if (local(c) === 'text-author') return `<p><em>${inline(c, ctx)}</em></p>`
          return block(c, depth, ctx)
        })
        .join('')}</div>\n`
    case 'image':
      return `<p>${image(el, ctx)}</p>\n`
    case 'table':
      return `<table>${elements(el, 'tr')
        .map((tr) => `<tr>${elements(tr).map((td) => `<${local(td) === 'th' ? 'th' : 'td'}>${inline(td, ctx)}</${local(td) === 'th' ? 'th' : 'td'}>`).join('')}</tr>`)
        .join('')}</table>\n`
    case 'annotation':
      return `<blockquote>${elements(el).map((c) => block(c, depth, ctx)).join('')}</blockquote>\n`
    default:
      return elements(el).map((c) => block(c, depth, ctx)).join('')
  }
}

function personName(el: Element): string | null {
  const parts = ['first-name', 'middle-name', 'last-name'].map((n) => textOf(first(el, n))).filter(Boolean)
  return (parts.length ? parts.join(' ') : textOf(first(el, 'nickname'))) || null
}

export async function convertFb2(bytes: Uint8Array): Promise<Converted> {
  const doc = parseXml(decodeXml(bytes))
  const root = doc.documentElement
  if (!root || local(root) !== 'FictionBook') throw new FormatError(tx('This file is not a valid FictionBook (.fb2) book.'))
  const ctx: Ctx = { binaries: new Map(), warnings: [] }
  for (const b of elements(root, 'binary')) {
    const id = b.getAttribute('id')
    if (id) ctx.binaries.set(id, { type: b.getAttribute('content-type') || 'image/jpeg', data: (b.textContent ?? '').replace(/\s+/g, '') })
  }

  const bodies = elements(root, 'body')
  // The main text first; notes and comments (named bodies) after it.
  let html = ''
  for (const body of bodies) {
    const name = body.getAttribute('name')
    if (name) html += '<hr>\n'
    html += elements(body).map((c) => block(c, name ? 2 : 1, ctx)).join('')
  }

  const description = first(root, 'description')
  const info = first(description, 'title-info')
  const publish = first(description, 'publish-info')
  const authors = elements(info, 'author').map(personName).filter((a): a is string => Boolean(a))
  const coverHref = first(first(info, 'coverpage'), 'image')
  const coverBin = coverHref ? ctx.binaries.get(href(coverHref).replace(/^#/, '')) : undefined
  const annotation = first(info, 'annotation')
  const text = (await htmlToText(html)).slice(0, MAX_TEXT_CHARS)
  return {
    html: (coverBin ? `<p>${image(coverHref!, ctx)}</p>\n` : '') + html,
    pages: [text],
    pageCount: null,
    title: cleanTitle(textOf(first(info, 'book-title'))),
    author: cleanAuthor(authors.join(', ')),
    language: textOf(first(info, 'lang')).slice(0, 64) || null,
    publisher: textOf(first(publish, 'publisher')).slice(0, 300) || null,
    year: yearFrom(textOf(first(publish, 'year'))) ?? yearFrom(first(info, 'date')?.getAttribute('value') ?? textOf(first(info, 'date'))),
    description: annotation ? descriptionFrom(elements(annotation).map((p) => textOf(p)).join('\n')) : null,
    cover: coverBin ? Buffer.from(coverBin.data, 'base64') : null,
    warnings: [...new Set(ctx.warnings)].slice(0, 20)
  }
}
