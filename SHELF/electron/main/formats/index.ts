// Formats Shelf converts to HTML itself, for both the indexer (text, metadata, cover) and the reader (HTML).
// Each converter is loaded only when a file of its type is read.
import { readFile } from 'node:fs/promises'
import type { DocType, TableReadingTarget } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'
import { FormatError, type Converted } from './types'

export type ConvertedType = 'html' | 'odt' | 'rtf' | 'fb2' | 'csv' | 'xlsx' | 'pptx' | 'mobi'
export const CONVERTED_TYPES: readonly DocType[] = ['html', 'odt', 'rtf', 'fb2', 'csv', 'xlsx', 'pptx', 'mobi']
export const isConverted = (t: DocType): t is ConvertedType => CONVERTED_TYPES.includes(t)

/** Larger files are not converted (the reader would hold several copies of them in memory). */
const MAX_BYTES = 300 * 1024 * 1024

export async function convertFile(path: string, type: ConvertedType, target?: TableReadingTarget): Promise<Converted> {
  const bytes = await readFile(path)
  if (bytes.byteLength > MAX_BYTES) throw new FormatError(tx('This file is too large to open (over 300 MB).'))
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  switch (type) {
    case 'html':
      return (await import('./html')).convertHtml(data)
    case 'odt':
      return (await import('./odt')).convertOdt(data)
    case 'rtf':
      return (await import('./rtf')).convertRtf(data)
    case 'fb2':
      return (await import('./fb2')).convertFb2(data)
    case 'csv':
      return (await import('./sheet')).convertCsv(data, target)
    case 'xlsx':
      return (await import('./sheet')).convertXlsx(data, target)
    case 'pptx':
      return (await import('./pptx')).convertPptx(data)
    case 'mobi':
      return (await import('./mobi')).convertMobi(data)
  }
}

export { FormatError, type Converted }
