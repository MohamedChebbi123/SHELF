export interface OcrStart {
  type: 'start'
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
