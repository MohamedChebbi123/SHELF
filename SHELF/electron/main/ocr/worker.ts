import { parentPort } from 'node:worker_threads'
import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas'
import { displayableImage } from '../formats/images'
import { normalizeIndexedText } from '../services/text'
import type { OcrMessage, OcrStart } from './protocol'
import { analyzePdfPage, needsRecognition } from './analyzer'
import { loadTesseract, type OcrEngine, type Recognition } from './engine'
import { QUALITY_DPI, recognitionScore, renderScale } from './quality'
import { deskewAngle, isBlank, preprocess, rasterPixels, rotatedImage } from './preprocess'

type PdfJs = typeof import('pdfjs-dist')
const send = (message: OcrMessage): void => { parentPort?.postMessage(message) }
const free = (canvas: Canvas): void => { canvas.width = 1; canvas.height = 1 }
const MAX_DECODE_PIXELS = 40_000_000

async function recognizePage(engine: OcrEngine, render: (dpi: number) => Promise<Canvas>, job: OcrStart, page: number): Promise<OcrMessage> {
  const started = performance.now()
  const quality = job.options?.quality ?? job.quality ?? 'balanced'
  const base = await render(QUALITY_DPI[quality])
  let extra: Canvas | undefined
  let best: Recognition | undefined
  let score = -Infinity
  let attempts = 0
  const attempt = async (canvas: Canvas, degrees: number, filter?: 'gray' | 'threshold', sparse = false) => {
    const transform = rotatedImage(canvas, degrees)
    let image = transform.image
    if (filter && image === canvas) {
      image = createCanvas(canvas.width, canvas.height)
      image.getContext('2d').drawImage(canvas, 0, 0)
    }
    try {
      if (filter) preprocess(image, filter)
      attempts++
      const result = await engine.recognize(await image.encode('png'), sparse)
      result.text = normalizeIndexedText(result.text)
      const rank = recognitionScore(result.text, result.confidence, job.language)
      if (rank > score) {
        score = rank
        best = { ...result, words: result.words.slice(0, 16000).map(transform.normalize), lines: result.lines.slice(0, 4000).map(transform.normalize) }
      }
      return result
    } finally {
      if (image !== canvas) free(image)
    }
  }
  try {
    if (isBlank(base)) return { type: 'page', page, text: '', confidence: 0, status: 'blank' }
    const initial = await attempt(base, 0)
    if (quality !== 'fast' && job.options?.retries !== false && (!initial.text || initial.confidence < 84 || score < 77)) {
      // Half-turns are inexpensive and common in rotated scans. Keep raw input as a candidate.
      await attempt(base, 180)
      if ((best?.confidence ?? 0) < 85) {
        extra = await render(quality === 'high' ? 400 : 300)
        const angle = deskewAngle(extra)
        await attempt(extra, angle, 'gray', true)
      }
      if ((best?.confidence ?? 0) < 78) await attempt(extra ?? base, 90, 'gray', true)
      if ((best?.confidence ?? 0) < 78) await attempt(extra ?? base, 270, 'gray', true)
      if (quality === 'high' && (best?.confidence ?? 0) < 78) await attempt(extra ?? base, 0, 'threshold', true)
    }
    const result = best!
    const confidence = Math.round(result.confidence)
    if (!result.text) return { type: 'page', page, text: '', confidence, attempts, status: 'failed', error: 'No text recognized on a nonblank page.' }
    return {
      type: 'page', page, text: result.text, confidence, attempts, status: confidence < 67 || score < 68 ? 'low-confidence' : 'completed',
      layout: { width: base.width, height: base.height, words: result.words, lines: result.lines, confidence, language: job.language,
        engine: engine.name, model: engine.model, durationMs: Math.round(performance.now() - started), score }
    }
  } finally {
    free(base)
    if (extra) free(extra)
  }
}

async function run(job: OcrStart): Promise<void> {
  const metadata = await stat(job.path)
  if (metadata.size > 300 * 1024 * 1024) throw new Error('The file is too large for OCR (over 300 MB).')
  const data = await readFile(job.path)
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  const pixels = 1_000_000 * (job.options?.maxMegapixels ?? 10)
  let engine: OcrEngine | undefined
  let task: ReturnType<PdfJs['getDocument']> | undefined
  try {
    if (job.source === 'pdf') {
      const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
      const base = pathToFileURL(job.pdfjsDir + '/').href
      task = pdfjs.getDocument({ data: bytes, standardFontDataUrl: base + 'standard_fonts/', cMapUrl: base + 'cmaps/',
        cMapPacked: true, wasmUrl: base + 'wasm/', verbosity: 0, maxImageSize: 40_000_000 })
    }
    const pdf = await task?.promise
    send({ type: 'ready' })
    for (const n of job.pages) {
      send({ type: 'processing', page: n })
      const before = await stat(job.path).catch(() => null)
      if (!before || before.mtimeMs !== metadata.mtimeMs || before.size !== metadata.size) throw new Error('The file changed during OCR. Refresh the library and try again.')
      let release: (() => void) | undefined
      try {
        let render: (dpi: number) => Promise<Canvas>
        if (pdf) {
          const page = await pdf.getPage(n)
          release = () => { page.cleanup() }
          if (job.options?.mode !== 'force' && job.options?.mode !== 'retry' && !needsRecognition(await analyzePdfPage(page))) {
            send({ type: 'page', page: n, text: '', confidence: 0, status: 'skipped' })
            continue
          }
          render = async (dpi) => {
            const base = page.getViewport({ scale: 1 })
            const vp = page.getViewport({ scale: renderScale(base.width, base.height, dpi / 72, pixels) })
            const canvas = createCanvas(Math.max(1, Math.floor(vp.width)), Math.max(1, Math.floor(vp.height)))
            try {
              await page.render({ canvas, viewport: vp, background: '#fff' } as never).promise
              return canvas
            } catch (error) {
              free(canvas)
              throw error
            }
          }
        } else {
          if ((rasterPixels(bytes) ?? 0) > MAX_DECODE_PIXELS) throw new Error('The image exceeds the OCR decode limit (40 megapixels).')
          const page = await displayableImage(bytes, n - 1, MAX_DECODE_PIXELS)
          const img = await loadImage(Buffer.from(page.data))
          render = async (dpi) => {
            const desired = Math.max(1, Math.min(dpi / 150, 1300 / Math.max(img.width, img.height)))
            const scale = renderScale(img.width, img.height, desired, pixels)
            const canvas = createCanvas(Math.max(1, Math.floor(img.width * scale)), Math.max(1, Math.floor(img.height * scale)))
            const ctx = canvas.getContext('2d')
            ctx.fillStyle = '#fff'
            ctx.fillRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
            return canvas
          }
        }
        // Initialize once, only if this document has a page that needs recognition.
        engine ??= await loadTesseract(job.language, job.langPath)
        const result = await recognizePage(engine, render, job, n)
        const after = await stat(job.path).catch(() => null)
        if (!after || after.mtimeMs !== metadata.mtimeMs || after.size !== metadata.size) throw new Error('The file changed during OCR. Refresh the library and try again.')
        send(result)
      } catch (error) {
        const message = (error as Error).message
        if (/file changed|traineddata|language data|model is incompatible/i.test(message)) throw error
        send({ type: 'page', page: n, text: '', confidence: 0, status: 'failed', error: message.startsWith('The image exceeds the OCR decode limit')
          ? message : 'Could not render or recognize this page. Retry it or try a lower quality preset.' })
      } finally {
        release?.()
      }
    }
  } finally {
    await engine?.close().catch(() => undefined)
    await task?.destroy().catch(() => undefined)
  }
  send({ type: 'done' })
}

parentPort?.once('message', (job: OcrStart) => {
  run(job).catch((error: { name?: string; message?: string }) => send({
    type: 'error',
    message: error.name === 'PasswordException' ? 'This PDF is password-protected.'
      : error.name === 'InvalidPDFException' ? 'The PDF file appears to be corrupted or invalid.'
      : error.message?.startsWith('The OCR model is incompatible') ? error.message
      : /traineddata|language/i.test(error.message ?? '') ? 'The OCR language data could not be loaded. Reinstall the language pack and retry.'
      : error.message?.startsWith('The file') ? error.message
      : 'The OCR engine stopped unexpectedly.'
  }))
})
