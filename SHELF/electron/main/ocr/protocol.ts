import type { OcrLayout, OcrOptions } from '../../../shared/types'

export interface OcrStart {
  type: 'start'
  /** A PDF's scanned pages, or the pages of a picture (one, or several for a TIFF). */
  source: 'pdf' | 'image'
  path: string
  pages: number[]
  language: string
  langPath: string
  pdfjsDir: string
  options?: OcrOptions
  quality?: OcrOptions['quality']
}

export type OcrMessage =
  | { type: 'ready' }
  | { type: 'processing'; page: number }
  | { type: 'page'; page: number; text: string; confidence: number; status?: 'completed' | 'low-confidence' | 'blank' | 'skipped' | 'failed'; layout?: OcrLayout; attempts?: number; error?: string }
  | { type: 'done' }
  | { type: 'error'; message: string }
