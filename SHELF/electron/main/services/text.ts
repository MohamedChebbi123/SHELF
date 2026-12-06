import type { DocType } from '../../../shared/types'

// Text decoding with BOM detection and a Windows-1252 fallback for legacy files.
export function decodeText(buf: Uint8Array): { text: string; encoding: string } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(buf.subarray(3)), encoding: 'UTF-8 (BOM)' }
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buf.subarray(2)), encoding: 'UTF-16 LE' }
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buf.subarray(2)), encoding: 'UTF-16 BE' }
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buf), encoding: 'Windows-1252' }
  }
}

/** File extensions Shelf reads, and the type each one is stored as. */
export const SUPPORTED_EXT: Record<string, DocType> = {
  '.pdf': 'pdf',
  '.epub': 'epub',
  '.docx': 'docx',
  '.txt': 'txt',
  '.md': 'md',
  '.markdown': 'md',
  '.html': 'html',
  '.htm': 'html',
  '.xhtml': 'html',
  '.odt': 'odt',
  '.rtf': 'rtf'
}

/** Extensions (without the dot) for file dialogs: all of them, or those of one type. */
export function extensionsFor(type?: DocType): string[] {
  return Object.entries(SUPPORTED_EXT)
    .filter(([, t]) => !type || t === type)
    .map(([ext]) => ext.slice(1))
}
