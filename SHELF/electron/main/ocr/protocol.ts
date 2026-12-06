export interface OcrStart {
  type: 'start'
  /** A PDF's scanned pages, or the pages of a picture (one, or several for a TIFF). */
  source: 'pdf' | 'image'
  path: string
  pages: number[]
  language: string
  langPath: string
  pdfjsDir: string
}

export type OcrMessage =
  | { type: 'ready' }
  | { type: 'page'; page: number; text: string; confidence: number }
  | { type: 'done' }
  | { type: 'error'; message: string }
