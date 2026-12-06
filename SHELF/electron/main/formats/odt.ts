// OpenDocument text (.odt, LibreOffice Writer): content.xml to HTML, meta.xml for the metadata, and the file's own
// Thumbnails/thumbnail.png as the library thumbnail.
import JSZip from 'jszip'
import { parseXml } from '../indexer/epub'
import { cleanAuthor, docxCoreProperties } from '../indexer/meta'
import { t as tx } from '../../../shared/i18n'
import { htmlToText } from './html'
import { dataUri, escapeHtml, FormatError, imageMime, MAX_TEXT_CHARS, type Converted } from './types'

const local = (n: Node): string => ((n as Element).localName || n.nodeName).replace(/^.*:/, '')
const attr = (el: Element, name: string): string | null => {
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    if ((a.localName || a.name.replace(/^.*:/, '')) === name) return a.value
  }
  return null
}

interface TextStyle {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  sup?: boolean
  sub?: boolean
}

/** Bold, italic, underline and super/subscript of the document's automatic (and named) text styles. */
function readStyles(docs: Document[]): Map<string, TextStyle> {
  const styles = new Map<string, TextStyle>()
  for (const doc of docs) {
    const all = doc.getElementsByTagName('*')
    for (let i = 0; i < all.length; i++) {
      const el = all[i]
      if (local(el) !== 'style') continue
      const name = attr(el, 'name')
      if (!name) continue
      const s: TextStyle = { ...(styles.get(attr(el, 'parent-style-name') ?? '') ?? {}) }
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1 || local(c) !== 'text-properties') continue
        const p = c as Element
        const weight = attr(p, 'font-weight')
        if (weight) s.bold = weight === 'bold' || Number(weight) >= 600
        const fstyle = attr(p, 'font-style')
        if (fstyle) s.italic = fstyle === 'italic' || fstyle === 'oblique'
        const ul = attr(p, 'text-underline-style')
        if (ul) s.underline = ul !== 'none'
        const pos = attr(p, 'text-position')
        if (pos) {
          s.sup = /^(super|[1-9])/.test(pos)
          s.sub = /^(sub|-)/.test(pos)
        }
      }
      styles.set(name, s)
    }
  }
  return styles
}

const LINK = /^(https?:|mailto:|#)/i

interface Ctx {
  zip: JSZip
  styles: Map<string, TextStyle>
  notes: string[]
  warnings: string[]
}

function wrapStyle(html: string, style: TextStyle | undefined): string {
  if (!style || !html) return html
  if (style.bold) html = `<strong>${html}</strong>`
  if (style.italic) html = `<em>${html}</em>`
  if (style.underline) html = `<u>${html}</u>`
  if (style.sup) html = `<sup>${html}</sup>`
  else if (style.sub) html = `<sub>${html}</sub>`
  return html
}

async function children(el: Node, ctx: Ctx): Promise<string> {
  let out = ''
  for (let c = el.firstChild; c; c = c.nextSibling) out += await node(c, ctx)
  return out
}

async function node(n: Node, ctx: Ctx): Promise<string> {
  if (n.nodeType === 3) return escapeHtml(n.nodeValue ?? '')
  if (n.nodeType !== 1) return ''
  const el = n as Element
  const style = ctx.styles.get(attr(el, 'style-name') ?? '')
  switch (local(el)) {
    case 'h': {
      const level = Math.min(6, Math.max(1, Number(attr(el, 'outline-level')) || 1))
      return `<h${level}>${await children(el, ctx)}</h${level}>\n`
    }
    case 'p': {
      const inner = await children(el, ctx)
      return `<p>${wrapStyle(inner, style) || '<br>'}</p>\n`
    }
    case 'span':
      return wrapStyle(await children(el, ctx), style)
    case 'a': {
      const href = attr(el, 'href') ?? ''
      const inner = await children(el, ctx)
      return LINK.test(href) ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner
    }
    case 'line-break':
      return '<br>'
    case 'tab':
      return ' '
    case 's':
      return ' '.repeat(Math.min(100, Math.max(1, Number(attr(el, 'c')) || 1)))
    case 'list':
      return `<ul>${await children(el, ctx)}</ul>\n`
    case 'list-item':
    case 'list-header':
      return `<li>${await children(el, ctx)}</li>`
    case 'table':
      return `<table>${await children(el, ctx)}</table>\n`
    case 'table-row':
      return `<tr>${await children(el, ctx)}</tr>`
    case 'table-cell': {
      const span = Number(attr(el, 'number-columns-spanned')) || 1
      return `<td${span > 1 ? ` colspan="${Math.min(span, 1000)}"` : ''}>${await children(el, ctx)}</td>`
    }
    case 'covered-table-cell':
      return ''
    case 'note': {
      // Footnotes and endnotes: a number in the text, the note itself at the end.
      let body = ''
      let mark = ''
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue
        if (local(c) === 'note-citation') mark = (c.textContent ?? '').trim()
        if (local(c) === 'note-body') body = await children(c, ctx)
      }
      ctx.notes.push(`<li>${body}</li>`)
      return `<sup>${escapeHtml(mark || String(ctx.notes.length))}</sup>`
    }
    case 'image': {
      const href = attr(el, 'href') ?? ''
      const file = href && !/^[a-z]+:/i.test(href) ? ctx.zip.file(href.replace(/^\.\//, '')) : null
      const src = file ? dataUri(await file.async('uint8array'), imageMime(href)) : null
      if (!src) {
        if (href) ctx.warnings.push(`Picture not shown: ${href}`)
        return ''
      }
      const frame = el.parentNode as Element | null
      let alt = ''
      for (let c = frame?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && local(c) === 'title') alt = c.textContent ?? ''
      return `<img src="${src}" alt="${escapeHtml(alt)}">`
    }
    case 'frame': {
      // A frame holds one picture (the first that the reader can show) or a text box.
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 1 && local(c) === 'image') {
          const img = await node(c, ctx)
          if (img) return img
        }
      }
      for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && local(c) === 'text-box') return children(c, ctx)
      return ''
    }
    // Never shown: change tracking, comments, form controls, field declarations, page-layout bits.
    case 'tracked-changes':
    case 'annotation':
    case 'annotation-end':
    case 'forms':
    case 'sequence-decls':
    case 'variable-decls':
    case 'user-field-decls':
    case 'soft-page-break':
    case 'bookmark':
    case 'bookmark-start':
    case 'bookmark-end':
    case 'title':
    case 'desc':
      return ''
    default:
      return children(el, ctx)
  }
}

export async function convertOdt(bytes: Uint8Array): Promise<Converted> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new FormatError(tx('This OpenDocument file appears to be corrupted or is not a valid .odt file.'))
  }
  const contentXml = await zip.file('content.xml')?.async('string')
  if (!contentXml) throw new FormatError(tx('This OpenDocument file appears to be corrupted or is not a valid .odt file.'))
  const mime = (await zip.file('mimetype')?.async('string'))?.trim()
  if (mime && mime !== 'application/vnd.oasis.opendocument.text' && mime !== 'application/vnd.oasis.opendocument.text-template') {
    throw new FormatError(tx('This is not an OpenDocument text file.'))
  }
  const content = parseXml(contentXml)
  const stylesXml = await zip.file('styles.xml')?.async('string')
  const ctx: Ctx = {
    zip,
    styles: readStyles(stylesXml ? [parseXml(stylesXml), content] : [content]),
    notes: [],
    warnings: []
  }
  const body = content.getElementsByTagName('office:text')[0] ?? content.documentElement
  let html = await children(body, ctx)
  if (ctx.notes.length) html += `<hr><ol>${ctx.notes.join('')}</ol>`

  const metaXml = (await zip.file('meta.xml')?.async('string')) ?? ''
  const props = docxCoreProperties(metaXml)
  const initial = /<meta:initial-creator>([\s\S]*?)<\/meta:initial-creator>/.exec(metaXml)?.[1]
  const thumbnail = await zip.file('Thumbnails/thumbnail.png')?.async('uint8array')
  const text = (await htmlToText(html)).slice(0, MAX_TEXT_CHARS)
  const first = text.split('\n').find((l) => l.trim())
  return {
    html,
    pages: [text],
    pageCount: null,
    title: props.title ?? (first && first.length < 120 ? first.trim() : null),
    author: cleanAuthor(initial) ?? props.author,
    language: props.language,
    description: props.description,
    cover: thumbnail ?? null,
    warnings: ctx.warnings.slice(0, 20)
  }
}
