// What every format converter returns: HTML for the reader, plain text for search, and the file's own metadata.
// The HTML is sanitized again in the renderer (FlowReader), so converters only need to produce reasonable markup.

export interface Converted {
  /** Body HTML for the reader. Pictures inside the file are data: URIs. */
  html: string
  /** Searchable text, one entry per page (slides, sheets); a single entry for flowing documents. */
  pages: string[]
  /** Number of pages when they mean something to the reader (slides, sheets), else null. */
  pageCount: number | null
  title: string | null
  author?: string | null
  language?: string | null
  publisher?: string | null
  year?: string | null
  description?: string | null
  /** Cover picture, used for the library thumbnail. */
  cover?: Uint8Array | null
  /** Relative image paths in `html` point next to the file (saved web pages): served through shelf://asset. */
  assets?: boolean
  /** Things that could not be shown, for the developer console. */
  warnings: string[]
}

/** Raised for files a converter recognises but cannot read; the message is shown to the user. */
export class FormatError extends Error {}

/** Converted text stops here (the indexer's limit too). */
export const MAX_TEXT_CHARS = 6_000_000

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml'
}

/** The MIME type of a picture from its name, or null when Chromium cannot show it (EMF, WMF, TIFF…). */
export function imageMime(name: string): string | null {
  return IMAGE_MIME[name.toLowerCase().replace(/^.*\./, '')] ?? null
}

/** A data: URI for picture bytes, or null for formats the reader cannot show. */
export function dataUri(bytes: Uint8Array, mime: string | null): string | null {
  return mime ? `data:${mime};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}` : null
}

/** Collapses runs of spaces and blank lines, like the rest of the indexer. */
export const normalizeSpace = (s: string): string => s.replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
