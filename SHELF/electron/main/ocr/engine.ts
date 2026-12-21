import { createWorker, OEM, PSM, type Worker } from 'tesseract.js'
import { createRequire } from 'node:module'
import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { OcrBox } from '../../../shared/types'

export interface Recognition {
  text: string
  confidence: number
  words: OcrBox[]
  lines: OcrBox[]
}

/** Request only word and line rows, avoiding the much larger symbol tree. */
export function readTsv(tsv: string): Pick<Recognition, 'words' | 'lines'> {
  const words: OcrBox[] = []
  const lines: OcrBox[] = []
  let line: OcrBox | undefined
  let count = 0
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    if (fields[0] !== '4' && fields[0] !== '5') continue
    const [x, y, w, h, confidence] = fields.slice(6, 11).map(Number)
    if (![x, y, w, h, confidence].every(Number.isFinite) || w <= 0 || h <= 0) continue
    if (fields[0] === '4') {
      line = { x, y, w, h, confidence: 0, text: '' }
      count = 0
      continue
    }
    const text = fields.slice(11).join('\t').trim()
    if (!text) continue
    words.push({ x, y, w, h, confidence, text })
    if (line) {
      if (!count) lines.push(line)
      line.text += count ? ` ${text}` : text
      line.confidence += (confidence - line.confidence) / ++count
    }
  }
  return { lines, words }
}
export interface OcrEngine {
  name: string
  model: string
  recognize(png: Buffer, sparse: boolean): Promise<Recognition>
  close(): Promise<unknown>
}

export async function loadTesseract(language: string, langPath: string): Promise<OcrEngine> {
  const identifiers: string[] = []
  for (const code of language.split('+')) {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(join(langPath, `${code}.traineddata.gz`))) hash.update(chunk)
    identifiers.push(`${code}:${hash.digest('hex').slice(0, 16)}`)
  }
  const version = (createRequire(__filename)('tesseract.js/package.json') as { version: string }).version
  const worker: Worker = await createWorker(language, OEM.LSTM_ONLY, {
    langPath, cacheMethod: 'none', gzip: true, logger: () => undefined, errorHandler: () => undefined
  })
  return {
    name: `Tesseract.js ${version} (LSTM)`,
    model: identifiers.join('+'),
    async recognize(png, sparse) {
      await worker.setParameters({ tessedit_pageseg_mode: sparse ? PSM.SPARSE_TEXT : PSM.AUTO })
      let data: Awaited<ReturnType<Worker['recognize']>>['data']
      try {
        ;({ data } = await worker.recognize(png, {}, { text: true, tsv: true }))
      } catch (error) {
        if (/missing function|abort|unreachable/i.test((error as Error).message)) {
          throw new Error('The OCR model is incompatible with this engine. Install a supported integer-trained language pack.')
        }
        throw error
      }
      return { text: data.text, confidence: data.confidence, ...readTsv(data.tsv ?? '') }
    },
    close: () => worker.terminate()
  }
}
