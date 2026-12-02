// OCR worker thread: renders one PDF page at a time and recognizes it with Tesseract (WebAssembly, fully offline).
// Only the current page image is in memory; results are streamed back page by page.
import { parentPort } from 'node:worker_threads'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import type { OcrMessage, OcrStart } from './protocol'

type PdfJs = typeof import('pdfjs-dist')
const send = (m: OcrMessage): void => parentPort?.postMessage(m)

/** Render resolution for recognition (~200 dpi), capped to keep memory bounded on large pages. */
const TARGET_DPI = 200
const MAX_SIDE = 3400

async function run(job: OcrStart): Promise<void> {
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
  const { createCanvas } = await import('@napi-rs/canvas')
  const { createWorker, OEM } = await import('tesseract.js')
  const base = pathToFileURL(job.pdfjsDir + '/').href
  const data = await readFile(job.path)
  const task = pdfjs.getDocument({
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    standardFontDataUrl: base + 'standard_fonts/',
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    wasmUrl: base + 'wasm/',
    verbosity: 0
  })
  // Language data is read from a local folder only; caching and downloads are disabled.
  const tess = await createWorker(job.language, OEM.LSTM_ONLY, {
    langPath: job.langPath,
    cacheMethod: 'none',
    gzip: true,
    logger: () => undefined,
    errorHandler: () => undefined
  })
  try {
    const doc = await task.promise
    send({ type: 'ready' })
    for (const n of job.pages) {
      if (n < 1 || n > doc.numPages) continue
      const page = await doc.getPage(n)
      const vp1 = page.getViewport({ scale: 1 })
      const scale = Math.min(TARGET_DPI / 72, MAX_SIDE / Math.max(vp1.width, vp1.height))
      const vp = page.getViewport({ scale })
      const canvas = createCanvas(Math.max(1, Math.ceil(vp.width)), Math.max(1, Math.ceil(vp.height)))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas: canvas as never, viewport: vp }).promise
      const png = await canvas.encode('png')
      page.cleanup()
      const { data: result } = await tess.recognize(png)
      const text = result.text.replace(/[ \t\f\v ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
      send({ type: 'page', page: n, text, confidence: Math.round(result.confidence) })
    }
    send({ type: 'done' })
  } finally {
    await tess.terminate().catch(() => undefined)
    await task.destroy().catch(() => undefined)
  }
}

parentPort?.once('message', (job: OcrStart) => {
  run(job).catch((e: unknown) => {
    const err = e as { name?: string; message?: string }
    const message =
      err?.name === 'PasswordException'
        ? 'This PDF is password-protected.'
        : err?.name === 'InvalidPDFException'
          ? 'The PDF file appears to be corrupted or invalid.'
          : /traineddata|language/i.test(err?.message ?? '')
            ? `The OCR language data could not be loaded (${err?.message}).`
            : err?.message || String(e)
    send({ type: 'error', message })
  })
})
