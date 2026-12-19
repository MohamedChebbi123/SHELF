import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const base = (p: string): string => new URL(p, document.baseURI).href

export function loadPdf(data: Uint8Array, password?: string) {
  return pdfjs.getDocument({
    data,
    password,
    cMapUrl: base('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: base('pdfjs/standard_fonts/'),
    wasmUrl: base('pdfjs/wasm/'),
    enableXfa: false
  })
}

/** Page text built with the same rule the text layer uses (item strings + '\n' at line ends). */
export async function pageText(page: PDFPageProxy): Promise<string> {
  const tc = await page.getTextContent()
  let text = ''
  for (const item of tc.items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
  return text
}

export interface OutlineNode {
  title: string
  page: number | null
  children: OutlineNode[]
}

/** The 1-based page a destination (named or explicit) points to, or null. */
export async function destinationPage(pdf: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  try {
    const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : (dest as unknown[] | null)
    if (!Array.isArray(explicit) || !explicit[0]) return null
    const ref = explicit[0]
    if (typeof ref === 'number') return ref + 1
    return (await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0])) + 1
  } catch {
    return null
  }
}

/** A link on a page: a web/email address or a place in the document. Position in fractions of the page size. */
export interface PageLink {
  left: number
  top: number
  width: number
  height: number
  url: string | null
  /** Destination inside the document (resolved when clicked). */
  dest: unknown
  /** Named navigation actions: NextPage, PrevPage, FirstPage, LastPage. */
  action: string | null
}

export async function pageLinks(page: PDFPageProxy, rotation = 0): Promise<PageLink[]> {
  const vp = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 })
  const annots = (await page.getAnnotations({ intent: 'display' })) as Array<{
    subtype?: string
    rect?: number[]
    url?: string
    unsafeUrl?: string
    dest?: unknown
    action?: string
  }>
  const out: PageLink[] = []
  for (const a of annots) {
    if (a.subtype !== 'Link' || !a.rect) continue
    const url = a.url ?? a.unsafeUrl ?? null
    if (!url && !a.dest && !a.action) continue
    const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1]) as number[]
    const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3]) as number[]
    const left = Math.min(x1, x2) / vp.width
    const top = Math.min(y1, y2) / vp.height
    const width = Math.abs(x2 - x1) / vp.width
    const height = Math.abs(y2 - y1) / vp.height
    if (!(width > 0 && height > 0)) continue
    out.push({ left, top, width, height, url, dest: a.dest ?? null, action: a.action ?? null })
  }
  return out
}

export async function loadOutline(pdf: PDFDocumentProxy): Promise<OutlineNode[]> {
  const raw = await pdf.getOutline()
  if (!raw) return []
  const resolve = (dest: unknown): Promise<number | null> => destinationPage(pdf, dest)
  const walk = async (items: typeof raw, depth: number): Promise<OutlineNode[]> =>
    Promise.all(
      items.map(async (it) => ({
        title: it.title || 'Untitled',
        page: await resolve(it.dest),
        children: depth < 4 && it.items?.length ? await walk(it.items, depth + 1) : []
      }))
    )
  return walk(raw, 0)
}

export { pdfjs }
export type { PDFDocumentProxy, PDFPageProxy }
