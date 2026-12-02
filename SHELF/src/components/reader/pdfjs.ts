import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const base = (p: string): string => new URL(p, document.baseURI).href

export function loadPdf(data: Uint8Array) {
  return pdfjs.getDocument({
    data,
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

export async function loadOutline(pdf: PDFDocumentProxy): Promise<OutlineNode[]> {
  const raw = await pdf.getOutline()
  if (!raw) return []
  const resolve = async (dest: unknown): Promise<number | null> => {
    try {
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : (dest as unknown[] | null)
      if (!explicit || !explicit[0]) return null
      const ref = explicit[0]
      if (typeof ref === 'number') return ref + 1
      return (await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0])) + 1
    } catch {
      return null
    }
  }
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
