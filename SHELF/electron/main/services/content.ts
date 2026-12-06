// Loads document content for the reader. Files are only ever resolved by library id, never by renderer-supplied path.
import { readFile, access } from 'node:fs/promises'
import { getDb } from '../db/database'
import { notifyChanged } from '../events'
import { decodeText } from './text'
import { convertFile, isConverted } from '../formats'
import type { DocContent, DocType } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

const MAX_READ_BYTES = 1024 * 1024 * 1024

async function resolveDoc(id: number): Promise<{ path: string; type: DocType }> {
  const row = getDb().prepare('SELECT path, type, missing FROM documents WHERE id = ?').get(id) as
    | { path: string; type: DocType; missing: number }
    | undefined
  if (!row) throw new Error(tx('Document not found in the library.'))
  try {
    await access(row.path)
    if (row.missing) {
      getDb().prepare('UPDATE documents SET missing = 0 WHERE id = ?').run(id)
      notifyChanged(['documents'])
    }
  } catch {
    if (!row.missing) {
      getDb().prepare('UPDATE documents SET missing = 1 WHERE id = ?').run(id)
      notifyChanged(['documents'], true)
    }
    throw new Error(tx('This file is no longer available at its original location. You can relink it or remove it from the library.'))
  }
  return { path: row.path, type: row.type }
}

function friendly(e: unknown): Error {
  const err = e as { code?: string; message?: string }
  if (err.code === 'EACCES' || err.code === 'EPERM') return new Error('Shelf does not have permission to read this file.')
  if (err.code === 'EBUSY') return new Error('The file is locked by another program.')
  return e instanceof Error ? e : new Error(String(e))
}

export async function readPdfData(id: number): Promise<Uint8Array> {
  const { path, type } = await resolveDoc(id)
  if (type !== 'pdf') throw new Error(tx('Not a PDF document.'))
  try {
    const buf = await readFile(path)
    if (buf.byteLength === 0) throw new Error(tx('This PDF file is empty.'))
    if (buf.byteLength > MAX_READ_BYTES) throw new Error(tx('This PDF is too large to open (over 1 GB).'))
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  } catch (e) {
    throw friendly(e)
  }
}

export async function readEpubData(id: number): Promise<Uint8Array> {
  const { path, type } = await resolveDoc(id)
  if (type !== 'epub') throw new Error(tx('Not an EPUB book.'))
  try {
    const buf = await readFile(path)
    if (buf.byteLength === 0) throw new Error(tx('This EPUB file is empty.'))
    if (buf.byteLength > MAX_READ_BYTES) throw new Error(tx('This EPUB is too large to open (over 1 GB).'))
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  } catch (e) {
    throw friendly(e)
  }
}

export async function readContent(id: number): Promise<DocContent> {
  const { path, type } = await resolveDoc(id)
  try {
    if (type === 'docx') {
      const mammoth = await import('mammoth')
      const res = await mammoth.convertToHtml(
        { path },
        {
          // Images become data: URIs (allowed by the CSP); HTML is sanitized again in the renderer.
          ignoreEmptyParagraphs: true
        }
      )
      return {
        kind: 'html',
        html: res.value,
        warnings: res.messages.filter((m) => m.type === 'warning').map((m) => m.message).slice(0, 5)
      }
    }
    if (isConverted(type)) {
      const c = await convertFile(path, type)
      return { kind: 'html', html: c.html, warnings: c.warnings.slice(0, 5), assets: c.assets }
    }
    if (type === 'txt' || type === 'md') {
      const buf = await readFile(path)
      if (buf.byteLength > 64 * 1024 * 1024) throw new Error(tx('This text file is too large to display (over 64 MB).'))
      const { text, encoding } = decodeText(buf)
      return type === 'md' ? { kind: 'markdown', text } : { kind: 'text', text, encoding }
    }
    throw new Error(tx('Use the PDF reader for this document.'))
  } catch (e) {
    const msg = (e as Error).message ?? ''
    if (type === 'docx' && /end of central directory|zip|Could not find file in options/i.test(msg)) {
      throw new Error(tx('This Word document appears to be corrupted or is not a valid .docx file.'))
    }
    throw friendly(e)
  }
}
