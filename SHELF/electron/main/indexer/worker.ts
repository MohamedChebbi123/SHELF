// Runs in a worker thread: extracts text (and a first-page thumbnail for PDFs) without blocking the main process.
import { parentPort } from 'node:worker_threads'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { existsSync, writeFileSync } from 'node:fs'
import { decodeText, normalizeIndexedText as normalizeSpace } from '../services/text'
import { fingerprintFile } from '../services/fingerprint'
import { EpubError, indexEpub, renderCover } from './epub'
import { convertFile, FormatError, isConverted, type ConvertedType } from '../formats'
import { comicInfoOf, comicPages, displayableImage, imagePageCount, openComic } from '../formats/images'
import type { IndexJob, IndexResult } from './protocol'
import JSZip from 'jszip'
import { cleanAuthor, cleanTitle, descriptionFrom, docxCoreProperties, type DocxProperties } from './meta'

const MAX_CHARS = 6_000_000

/** Heartbeat so the main process can tell a busy worker from a stuck one. */
export function beat(): void {
  parentPort?.postMessage({ kind: 'beat' })
}
const MAX_FILE_BYTES = 300 * 1024 * 1024

type PdfJs = typeof import('pdfjs-dist')
type PdfDoc = Awaited<ReturnType<PdfJs['getDocument']>['promise']>

let pdfjs: PdfJs | null = null
async function loadPdfJs(): Promise<PdfJs> {
  // The legacy build ships the Node-compatible code path.
  pdfjs ??= (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
  return pdfjs
}

async function indexPdf(job: IndexJob, data: Uint8Array): Promise<IndexResult> {
  const lib = await loadPdfJs()
  const base = pathToFileURL(job.pdfjsDir + '/').href
  const task = lib.getDocument({
    data,
    useSystemFonts: false,
    disableFontFace: true,
    standardFontDataUrl: base + 'standard_fonts/',
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    wasmUrl: base + 'wasm/',
    verbosity: 0
  })
  try {
    const doc = await task.promise
    const pages: string[] = []
    let chars = 0
    let truncated = false
    for (let i = 1; i <= doc.numPages; i++) {
      if (chars > MAX_CHARS) {
        truncated = true
        break
      }
      if (i % 10 === 0) beat()
      const page = await doc.getPage(i)
      const tc = await page.getTextContent()
      let text = ''
      for (const item of tc.items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
      }
      text = normalizeSpace(text)
      chars += text.length
      pages.push(text)
      page.cleanup()
    }
    let title: string | null = null
    let author: string | null = null
    let description: string | null = null
    try {
      const info = (await doc.getMetadata()).info as Record<string, unknown> | undefined
      title = cleanTitle(info?.Title)
      author = cleanAuthor(info?.Author)
      description = descriptionFrom(info?.Subject)
    } catch {
      /* metadata is optional */
    }
    const thumb = await renderThumb(doc, job.thumbPath).catch(() => false)
    return { id: job.id, ok: true, pages, pageCount: doc.numPages, title, author, description, thumb, truncated }
  } finally {
    await task.destroy()
  }
}

async function renderThumb(doc: PdfDoc, out: string): Promise<boolean> {
  let canvasLib: typeof import('@napi-rs/canvas')
  try {
    canvasLib = await import('@napi-rs/canvas')
  } catch {
    return false
  }
  const page = await doc.getPage(1)
  const vp0 = page.getViewport({ scale: 1 })
  const scale = Math.min(440 / vp0.width, 640 / vp0.height)
  const vp = page.getViewport({ scale })
  const canvas = canvasLib.createCanvas(Math.max(1, Math.ceil(vp.width)), Math.max(1, Math.ceil(vp.height)))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas: canvas as never, viewport: vp }).promise
  const jpg = await canvas.encode('jpeg', 82)
  await writeFile(out, jpg)
  page.cleanup()
  return true
}

async function indexDocx(job: IndexJob): Promise<IndexResult> {
  const mammoth = await import('mammoth')
  const res = await mammoth.extractRawText({ path: job.path })
  let text = normalizeSpace(res.value)
  const truncated = text.length > MAX_CHARS
  if (truncated) text = text.slice(0, MAX_CHARS)
  const first = text.split('\n').find((l) => l.trim().length > 0)
  const props = await docxProperties(job.path).catch(() => null)
  // The document's own title property when it has a real one, otherwise its first line.
  const title = props?.title ?? (first && first.length < 120 ? first.trim() : null)
  return { id: job.id, ok: true, pages: [text], pageCount: null, ...props, title, thumb: false, truncated }
}

/** Title, author, language and description from a Word file's core properties, when it has them. */
async function docxProperties(path: string): Promise<DocxProperties | null> {
  const core = await (await JSZip.loadAsync(await readFile(path))).file('docProps/core.xml')?.async('string')
  return core ? docxCoreProperties(core) : null
}

/** Formats converted by Shelf itself (formats/): the same conversion the reader uses. */
async function indexConverted(job: IndexJob, type: ConvertedType): Promise<IndexResult> {
  const c = await convertFile(job.path, type)
  let chars = 0
  let truncated = false
  const pages: string[] = []
  for (const p of c.pages) {
    if (chars >= MAX_CHARS) {
      truncated = true
      break
    }
    const text = normalizeSpace(p).slice(0, MAX_CHARS - chars)
    if (text.length < p.length && chars + text.length >= MAX_CHARS) truncated = true
    chars += text.length
    pages.push(text)
  }
  const thumb = c.cover ? await renderCover(Buffer.from(c.cover), job.thumbPath).catch(() => false) : false
  const { title = null, author, language, publisher, year, description } = c
  return { id: job.id, ok: true, pages, pageCount: c.pageCount, title, author, language, publisher, year, description, thumb, truncated }
}

/** Pictures: no text until the user runs OCR; the picture itself is the thumbnail. */
async function indexImage(job: IndexJob, data: Uint8Array): Promise<IndexResult> {
  const pageCount = await imagePageCount(data)
  const first = await displayableImage(data, 0)
  const thumb = await renderCover(Buffer.from(first.data), job.thumbPath).catch(() => false)
  return { id: job.id, ok: true, pages: [], pageCount, title: null, thumb, truncated: false }
}

/** Comic archives: the first page is the cover; ComicInfo.xml, when present, gives title, writer and summary. */
async function indexComic(job: IndexJob, data: Uint8Array): Promise<IndexResult> {
  const zip = await openComic(data)
  const pages = comicPages(zip)
  if (!pages.length) throw new FormatError('This comic archive contains no pictures.')
  const cover = await zip.file(pages[0])!.async('nodebuffer')
  const thumb = await renderCover(cover, job.thumbPath).catch(() => false)
  const info = await comicInfoOf(zip).catch(() => null)
  return { id: job.id, ok: true, pages: [], pageCount: pages.length, title: info?.title ?? null, ...(info ?? {}), thumb, truncated: false }
}

function indexPlain(job: IndexJob, data: Uint8Array): IndexResult {
  let { text } = decodeText(data)
  const truncated = text.length > MAX_CHARS
  if (truncated) text = text.slice(0, MAX_CHARS)
  let title: string | null = null
  if (job.type === 'md') {
    const m = /^#\s+(.+)$/m.exec(text)
    title = m ? m[1].replace(/[*_`]/g, '').trim().slice(0, 200) : null
  }
  return { id: job.id, ok: true, pages: [normalizeSpace(text)], pageCount: null, title, thumb: false, truncated }
}

function describe(e: unknown): string {
  if (e instanceof EpubError || e instanceof FormatError) return e.message
  const err = e as { name?: string; message?: string; code?: string }
  if (err?.name === 'PasswordException') return 'Password-protected PDF — text could not be extracted.'
  if (err?.name === 'InvalidPDFException') return 'The PDF file appears to be corrupted or invalid.'
  if (err?.code === 'ENOENT') return 'File not found.'
  if (err?.code === 'EACCES' || err?.code === 'EPERM') return 'Permission denied.'
  if (err?.code === 'EBUSY') return 'The file is locked by another program.'
  if (/end of central directory|zip/i.test(err?.message ?? '')) return 'The Word document appears to be corrupted or invalid.'
  return err?.message?.slice(0, 300) || 'Unknown error'
}

async function run(job: IndexJob): Promise<IndexResult> {
  try {
    if (job.type === 'video') {
      return { id: job.id, ok: true, pages: [], pageCount: null, title: null, thumb: false, truncated: false }
    }
    if (job.type === 'docx') return await indexDocx(job)
    if (job.type === 'epub') return await indexEpub(job)
    if (isConverted(job.type)) return await indexConverted(job, job.type)
    const buf = await readFile(job.path)
    if (buf.byteLength > MAX_FILE_BYTES) return { id: job.id, ok: false, error: 'File is too large to index (over 300 MB).' }
    const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    if (job.type === 'pdf') return await indexPdf(job, data)
    if (job.type === 'image') return await indexImage(job, data)
    if (job.type === 'cbz') return await indexComic(job, data)
    return indexPlain(job, buf)
  } catch (e) {
    return { id: job.id, ok: false, error: describe(e) }
  }
}

// Test hook: SHELF_TEST_STALL_ONCE=<marker file> makes the first worker go silent, to exercise the stall watchdog.
const stallMarker = process.env['SHELF_TEST_STALL_ONCE']
parentPort?.on('message', async (job: IndexJob) => {
  if (stallMarker && !existsSync(stallMarker)) {
    writeFileSync(stallMarker, 'stalled')
    return
  }
  beat()
  const result = await run(job)
  if (result.ok) result.fingerprint = fingerprintFile(job.path)
  parentPort?.postMessage(result)
})
