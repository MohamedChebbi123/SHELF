import type { DocType } from '../../../shared/types'

export interface IndexJob {
  id: number
  path: string
  type: DocType
  thumbPath: string
  pdfjsDir: string
}

export type IndexResult =
  | {
      id: number
      ok: true
      pages: string[]
      pageCount: number | null
      title: string | null
      /** EPUB package metadata. */
      author?: string | null
      language?: string | null
      publisher?: string | null
      /** Publication year ("1862") and description/subject, when the file has them. */
      year?: string | null
      description?: string | null
      thumb: boolean
      truncated: boolean
      /** Content fingerprint (see services/fingerprint), set by the worker for every readable file. */
      fingerprint?: string | null
    }
  | { id: number; ok: false; error: string }

/** Progress heartbeat sent by the worker while it is busy. */
export interface WorkerBeat {
  kind: 'beat'
}

export type WorkerMessage = IndexResult | WorkerBeat
