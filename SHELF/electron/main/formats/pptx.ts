// PowerPoint presentations (.pptx): each slide becomes a section with its title as a heading (so the outline lists
// the slides), its text boxes, bullet lists, tables and pictures, and its speaker notes. Layout, animations and
// themes are not reproduced: this shows what the slides say. Each slide is one search page.
import JSZip from 'jszip'
import { posix } from 'node:path'
import { parseXml } from '../indexer/epub'
import { cleanTitle, docxCoreProperties } from '../indexer/meta'
import { t as tx } from '../../../shared/i18n'
import { htmlToText } from './html'
import { dataUri, escapeHtml, FormatError, imageMime, MAX_TEXT_CHARS, type Converted } from './types'

export const local = (n: Node): string => ((n as Element).localName || n.nodeName).replace(/^.*:/, '')
export const kids = (el: Element | null | undefined, name?: string): Element[] => {
  const out: Element[] = []
  for (let c = el?.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || local(c) === name)) out.push(c as Element)
  return out
}
export const find = (el: Element | null | undefined, ...path: string[]): Element | undefined => {
  let cur: Element | undefined = el ?? undefined
  for (const p of path) cur = kids(cur, p)[0]
  return cur
}
/** An attribute by local name (r:embed, r:id…). */
export const attr = (el: Element | undefined, name: string): string | null => {
  if (!el) return null
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    if ((a.localName || a.name.replace(/^.*:/, '')) === name) return a.value
  }
  return null
}

/** The relationship id of an element (r:id), not its own id attribute. */
export const relId = (el: Element): string | null => {
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    if (a.name.includes(':') && (a.localName || a.name.replace(/^.*:/, '')) === 'id') return a.value
  }
  return null
}

/** Relationship id → target path inside the package, for the part at `partPath`. */
export async function relationships(zip: JSZip, partPath: string): Promise<Map<string, { target: string; type: string }>> {
  const dir = posix.dirname(partPath)
  const relsPath = `${dir}/_rels/${posix.basename(partPath)}.rels`
  const xml = await zip.file(relsPath)?.async('string')
  const map = new Map<string, { target: string; type: string }>()
  if (!xml) return map
  for (const r of kids(parseXml(xml).documentElement, 'Relationship')) {
    const id = r.getAttribute('Id')
    const target = r.getAttribute('Target')
    if (!id || !target || r.getAttribute('TargetMode') === 'External') continue
    map.set(id, { target: target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(dir, target)), type: r.getAttribute('Type') ?? '' })
  }
  return map
}

interface SlideCtx {
  zip: JSZip
  rels: Map<string, { target: string; type: string }>
  warnings: string[]
}

/** Text of a paragraph (<a:p>): runs, fields and line breaks. */
function paragraphHtml(p: Element): string {
  let out = ''
  for (const c of kids(p)) {
    const name = local(c)
    if (name === 'r' || name === 'fld') {
      const t = escapeHtml(find(c, 't')?.textContent ?? '')
      const rPr = find(c, 'rPr')
      const bold = attr(rPr, 'b') === '1'
      const italic = attr(rPr, 'i') === '1'
      out += bold && t.trim() ? `<strong>${italic ? `<em>${t}</em>` : t}</strong>` : italic && t.trim() ? `<em>${t}</em>` : t
    } else if (name === 'br') out += '<br>'
  }
  return out
}

/** A text body: bullet paragraphs become a list, the others paragraphs. */
function textBodyHtml(body: Element | undefined, asList: boolean): string {
  const paras = kids(body, 'p')
    .map((p) => ({ html: paragraphHtml(p), bullet: !find(p, 'pPr', 'buNone') && asList }))
    .filter((p) => p.html.replace(/<br>/g, '').trim())
  let out = ''
  let open = false
  for (const p of paras) {
    if (p.bullet && !open) {
      out += '<ul>'
      open = true
    } else if (!p.bullet && open) {
      out += '</ul>'
      open = false
    }
    out += p.bullet ? `<li>${p.html}</li>` : `<p>${p.html}</p>`
  }
  if (open) out += '</ul>'
  return out
}

async function pictureHtml(el: Element, ctx: SlideCtx): Promise<string> {
  const blip = find(el, 'blipFill', 'blip')
  const rel = ctx.rels.get(attr(blip, 'embed') ?? '')
  const file = rel ? ctx.zip.file(rel.target) : null
  const src = file ? dataUri(await file.async('uint8array'), imageMime(rel!.target)) : null
  if (!src) {
    if (rel) ctx.warnings.push(`Picture not shown: ${rel.target}`)
    return ''
  }
  const alt = attr(find(el, 'nvPicPr', 'cNvPr'), 'descr') ?? ''
  return `<p><img src="${src}" alt="${escapeHtml(alt)}"></p>`
}

function tableHtml(tbl: Element): string {
  const rows = kids(tbl, 'tr').map(
    (tr) =>
      `<tr>${kids(tr, 'tc')
        .filter((tc) => attr(tc, 'hMerge') !== '1' && attr(tc, 'vMerge') !== '1')
        .map((tc) => {
          const span = Number(attr(tc, 'gridSpan')) || 1
          const inner = kids(find(tc, 'txBody'), 'p').map(paragraphHtml).filter((h) => h.trim()).join('<br>')
          return `<td${span > 1 ? ` colspan="${Math.min(span, 100)}"` : ''}>${inner}</td>`
        })
        .join('')}</tr>`
  )
  return `<table>${rows.join('')}</table>`
}

/** The shapes of a slide (or group) in their order; the title placeholder is returned separately. */
async function shapes(tree: Element | undefined, ctx: SlideCtx, out: { title: string; body: string[] }): Promise<void> {
  for (const el of kids(tree)) {
    switch (local(el)) {
      case 'sp': {
        const ph = find(el, 'nvSpPr', 'nvPr', 'ph')
        const phType = attr(ph, 'type')
        const body = find(el, 'txBody')
        if (phType === 'title' || phType === 'ctrTitle') {
          const title = kids(body, 'p').map(paragraphHtml).filter((h) => h.trim()).join(' ')
          if (title && !out.title) out.title = title
          else if (title) out.body.push(`<p><strong>${title}</strong></p>`)
          break
        }
        if (phType === 'sldNum' || phType === 'dt' || phType === 'ftr') break // slide number, date, footer
        // Body placeholders (and outline text) are bullet lists; free text boxes are paragraphs.
        const html = textBodyHtml(body, Boolean(ph) && (phType === null || phType === 'body' || phType === 'obj'))
        if (html) out.body.push(html)
        break
      }
      case 'pic':
        out.body.push(await pictureHtml(el, ctx))
        break
      case 'graphicFrame': {
        const tbl = find(el, 'graphic', 'graphicData', 'tbl')
        if (tbl) out.body.push(tableHtml(tbl))
        break
      }
      case 'grpSp':
        await shapes(el, ctx, out)
        break
    }
  }
}

/** Speaker notes: the notes page's body placeholder. */
async function notesHtml(zip: JSZip, path: string): Promise<string> {
  const xml = await zip.file(path)?.async('string')
  if (!xml) return ''
  const tree = find(parseXml(xml).documentElement, 'cSld', 'spTree')
  const parts: string[] = []
  for (const sp of kids(tree, 'sp')) {
    if (attr(find(sp, 'nvSpPr', 'nvPr', 'ph'), 'type') !== 'body') continue
    const html = textBodyHtml(find(sp, 'txBody'), false)
    if (html) parts.push(html)
  }
  return parts.join('')
}

export async function convertPptx(bytes: Uint8Array): Promise<Converted> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new FormatError(tx('This presentation appears to be corrupted or is not a valid .pptx file.'))
  }
  const presentation = await zip.file('ppt/presentation.xml')?.async('string')
  if (!presentation) throw new FormatError(tx('This presentation appears to be corrupted or is not a valid .pptx file.'))
  const presRels = await relationships(zip, 'ppt/presentation.xml')
  const slideIds = kids(find(parseXml(presentation).documentElement, 'sldIdLst'), 'sldId')
  const warnings: string[] = []
  const pages: string[] = []
  let html = ''
  let firstTitle: string | null = null
  let budget = MAX_TEXT_CHARS
  let n = 0
  for (const sid of slideIds) {
    const path = presRels.get(relId(sid) ?? '')?.target
    const xml = path ? await zip.file(path)?.async('string') : undefined
    if (!path || !xml) continue
    const root = parseXml(xml).documentElement
    if (root.getAttribute('show') === '0') continue // hidden slide
    n++
    const ctx: SlideCtx = { zip, rels: await relationships(zip, path), warnings }
    const out = { title: '', body: [] as string[] }
    await shapes(find(root, 'cSld', 'spTree'), ctx, out)
    const notesRel = [...ctx.rels.values()].find((r) => r.type.endsWith('/notesSlide'))
    const notes = notesRel ? await notesHtml(zip, notesRel.target) : ''
    const heading = out.title ? `${n}. ${out.title}` : escapeHtml(tx('Slide {n}', { n }))
    let slide = `<section>\n<h2>${heading}</h2>\n${out.body.filter(Boolean).join('\n')}\n`
    if (notes) slide += `<blockquote><p><em>${escapeHtml(tx('Speaker notes'))}</em></p>${notes}</blockquote>\n`
    slide += '</section>\n<hr>\n'
    html += slide
    const text = (await htmlToText(slide)).slice(0, budget)
    budget = Math.max(0, budget - text.length)
    pages.push(text)
    if (!firstTitle && out.title) firstTitle = (await htmlToText(out.title)).trim()
  }
  if (!n) throw new FormatError(tx('This presentation has no slides.'))
  const core = await zip.file('docProps/core.xml')?.async('string')
  const props = core ? docxCoreProperties(core) : null
  const thumbnail = (await zip.file('docProps/thumbnail.jpeg')?.async('uint8array')) ?? null
  return {
    html: html.replace(/<hr>\n$/, ''),
    pages,
    pageCount: n,
    title: props?.title ?? cleanTitle(firstTitle),
    author: props?.author,
    language: props?.language,
    description: props?.description,
    cover: thumbnail,
    warnings: [...new Set(warnings)].slice(0, 20)
  }
}
