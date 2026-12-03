// Writes metadata edited in Shelf into the document file itself — only when the user asks, one document at a time.
//
// This is the one feature that changes a user's document, so it is deliberately conservative:
//  - EPUB: only the package document (OPF) inside the archive changes; "mimetype" stays the first, uncompressed entry.
//  - Word: only docProps/core.xml changes.
//  - PDF: an incremental update is appended (a new Info dictionary and cross-reference section). The original bytes
//    are kept unchanged in front of it, so nothing in the document is re-encoded and signatures stay verifiable.
// The new file is built in memory, read back and checked, written next to the original and then swapped in. If any
// step fails, the original is left exactly as it was.
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { renameSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import JSZip from 'jszip'
import { XMLSerializer } from '@xmldom/xmldom'
import { getDb } from '../db/database'
import { trace } from '../diagnostics'
import { byLocal, parseXml } from '../indexer/epub'
import { getDetails, getDocument } from './documents'
import { FILE_WRITABLE_FIELDS, type DocType, type DocumentMetadata } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

type Field = keyof DocumentMetadata
export type MetadataValues = Partial<Record<Field, string>>


const MAX_BYTES = 300 * 1024 * 1024
const DC = 'http://purl.org/dc/elements/1.1/'

/** A problem worded for the user; the file was not changed. */
export class MetadataWriteError extends Error {}

/* ---------------------------------------------------------------- XML (EPUB and Word) */

/** Sets the text of the first DC element `name` under `parent`, creating it when absent. */
function setDc(doc: Document, parent: Element, name: string, value: string): Element {
  const existing = byLocal(parent, name).filter((e) => e.namespaceURI === DC)
  if (existing.length) {
    const el = existing[0]
    while (el.firstChild) el.removeChild(el.firstChild)
    el.appendChild(doc.createTextNode(value))
    return el
  }
  const prefix = parent.lookupPrefix(DC) ?? doc.documentElement.lookupPrefix(DC)
  const el = doc.createElementNS(DC, `${prefix ?? 'dc'}:${name}`)
  if (!prefix) el.setAttribute('xmlns:dc', DC)
  el.appendChild(doc.createTextNode(value))
  parent.appendChild(el)
  return el
}

/** EPUB 3 "refines" metadata (<meta refines="#id">) about an element. */
function refinesOf(metadata: Element, el: Element): Element[] {
  const id = el.getAttribute('id')
  return id ? byLocal(metadata, 'meta').filter((m) => m.getAttribute('refines') === `#${id}`) : []
}

const remove = (el: Element): void => void el.parentNode?.removeChild(el)
const nowIso = (): string => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')

const EPUB_ELEMENT: Record<Field, string> = {
  title: 'title',
  author: 'creator',
  publisher: 'publisher',
  year: 'date',
  language: 'language',
  description: 'description'
}

async function opfPath(zip: JSZip): Promise<string> {
  const container = await zip.file('META-INF/container.xml')?.async('string')
  const path = container ? /full-path\s*=\s*"([^"]+)"/.exec(container)?.[1] : undefined
  if (!path || !zip.file(path)) throw new MetadataWriteError(tx('This EPUB is malformed (package document not found).'))
  return path
}

/** Returns the EPUB with its package metadata updated. */
export async function updateEpub(data: Buffer, values: MetadataValues): Promise<Buffer> {
  const zip = await JSZip.loadAsync(data)
  const names = Object.keys(zip.files)
  if (names[0] !== 'mimetype') throw new MetadataWriteError(tx('This EPUB is not laid out as expected, so Shelf will not modify it.'))
  const encryption = await zip.file('META-INF/encryption.xml')?.async('string')
  if (encryption && /EncryptedData/.test(encryption) && !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(encryption)) {
    throw new MetadataWriteError(tx('This EPUB is protected by DRM and cannot be opened in Shelf.'))
  }
  const path = await opfPath(zip)
  const doc = parseXml(await zip.file(path)!.async('string'))
  const metadata = byLocal(doc, 'metadata')[0]
  if (!metadata) throw new MetadataWriteError(tx('This EPUB is malformed (package document not found).'))

  for (const [field, value] of Object.entries(values) as [Field, string][]) {
    const name = EPUB_ELEMENT[field]
    if (field === 'author') {
      // One author replaces all creators (with their EPUB 3 refinements and the stale EPUB 2 sort key).
      const creators = byLocal(metadata, 'creator').filter((e) => e.namespaceURI === DC)
      for (const extra of creators.slice(1)) {
        refinesOf(metadata, extra).forEach(remove)
        remove(extra)
      }
      if (creators[0]) {
        refinesOf(metadata, creators[0])
          .filter((m) => m.getAttribute('property') === 'file-as')
          .forEach(remove)
        for (const attr of ['opf:file-as', 'file-as']) creators[0].removeAttribute(attr)
      }
    }
    setDc(doc, metadata, name, value)
  }
  // EPUB 3 requires the last-modified date to be updated with the content.
  for (const m of byLocal(metadata, 'meta').filter((e) => e.getAttribute('property') === 'dcterms:modified')) {
    while (m.firstChild) m.removeChild(m.firstChild)
    m.appendChild(doc.createTextNode(nowIso()))
  }

  zip.file(path, new XMLSerializer().serializeToString(doc as unknown as Node))
  // "mimetype" must stay the first entry and be stored uncompressed (re-added under the same name, it keeps its place).
  zip.file('mimetype', await zip.file('mimetype')!.async('nodebuffer'), { compression: 'STORE' })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

const WORD_ELEMENT: Partial<Record<Field, string>> = { title: 'title', author: 'creator', language: 'language', description: 'description' }

/** Returns the Word document with its core properties updated. */
export async function updateDocx(data: Buffer, values: MetadataValues): Promise<Buffer> {
  const zip = await JSZip.loadAsync(data)
  const core = await zip.file('docProps/core.xml')?.async('string')
  if (!core) throw new MetadataWriteError(tx('This Word file has no document properties that Shelf could update.'))
  const doc = parseXml(core)
  const root = doc.documentElement
  if (!root || (root.localName || root.nodeName).replace(/^.*:/, '') !== 'coreProperties') {
    throw new MetadataWriteError(tx('This Word file has no document properties that Shelf could update.'))
  }
  for (const [field, value] of Object.entries(values) as [Field, string][]) {
    const name = WORD_ELEMENT[field]
    if (name) setDc(doc, root, name, value)
  }
  for (const m of byLocal(root, 'modified')) {
    while (m.firstChild) m.removeChild(m.firstChild)
    m.appendChild(doc.createTextNode(nowIso()))
  }
  zip.file('docProps/core.xml', new XMLSerializer().serializeToString(doc as unknown as Node))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

/* ---------------------------------------------------------------- PDF */

/** A PDF text string: literal when plain ASCII, otherwise UTF-16BE with a byte-order mark. */
export function pdfString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, '\\$&')})`
  const le = Buffer.from(s, 'utf16le')
  const be = Buffer.alloc(le.length)
  for (let i = 0; i < le.length; i += 2) {
    be[i] = le[i + 1]
    be[i + 1] = le[i]
  }
  return `<FEFF${be.toString('hex').toUpperCase()}>`
}

/** A PDF name, with characters outside the regular set written as #xx. */
function pdfName(s: string): string {
  return '/' + [...Buffer.from(s, 'utf8')].map((b) => (b > 0x20 && b < 0x7f && !'()<>[]{}/%#'.includes(String.fromCharCode(b)) ? String.fromCharCode(b) : `#${b.toString(16).padStart(2, '0')}`)).join('')
}

/** The dictionary that starts at the first "<<" at or after `from` (strings, hex strings and comments skipped). */
export function readDictionary(s: string, from: number): string | null {
  const start = s.indexOf('<<', from)
  if (start < 0) return null
  let depth = 0
  for (let j = start; j < s.length; j++) {
    const c = s[j]
    if (c === '(') {
      let d = 1
      for (j++; j < s.length && d > 0; j++) {
        if (s[j] === '\\') j++
        else if (s[j] === '(') d++
        else if (s[j] === ')') d--
      }
      j--
    } else if (c === '%') {
      while (j < s.length && s[j] !== '\n' && s[j] !== '\r') j++
    } else if (c === '<') {
      if (s[j + 1] === '<') {
        depth++
        j++
      } else {
        const end = s.indexOf('>', j)
        if (end < 0) return null
        j = end
      }
    } else if (c === '>' && s[j + 1] === '>') {
      depth--
      j++
      if (depth === 0) return s.slice(start, j + 1)
    }
  }
  return null
}

interface PdfTrailer {
  /** Offset of the last cross-reference section (the "startxref" value). */
  prev: number
  /** The last section is a cross-reference stream (PDF 1.5+) rather than a classic table. */
  stream: boolean
  root: string
  size: number
  id: string | null
}

/** Reads the last trailer. Throws when the structure is not what a PDF writer must produce. */
export function readTrailer(data: Buffer): PdfTrailer {
  const unreadable = (): MetadataWriteError => new MetadataWriteError(tx('The structure of this PDF could not be read safely, so Shelf did not change it.'))
  const tail = data.subarray(Math.max(0, data.length - 4096)).toString('latin1')
  const sx = [...tail.matchAll(/startxref\s+(\d+)/g)].at(-1)
  if (!sx) throw unreadable()
  const prev = Number(sx[1])
  if (!(prev > 0 && prev < data.length)) throw unreadable()
  const at = data.subarray(prev, prev + 64).toString('latin1')
  let dict: string | null
  let stream: boolean
  if (/^\s*xref\b/.test(at)) {
    const t = data.indexOf('trailer', prev, 'latin1')
    if (t < 0) throw unreadable()
    dict = readDictionary(data.subarray(t, t + 65536).toString('latin1'), 0)
    stream = false
  } else if (/^\s*\d+\s+\d+\s+obj\b/.test(at)) {
    dict = readDictionary(data.subarray(prev, prev + 65536).toString('latin1'), 0)
    stream = true
    if (dict && !/\/Type\s*\/XRef\b/.test(dict)) throw unreadable()
  } else throw unreadable()
  if (!dict) throw unreadable()
  if (/\/Encrypt\b/.test(dict)) throw new MetadataWriteError(tx('This PDF is encrypted, so Shelf cannot write metadata into it.'))
  const root = /\/Root\s+(\d+\s+\d+\s+R)\b/.exec(dict)?.[1]
  const size = Number(/\/Size\s+(\d+)/.exec(dict)?.[1])
  if (!root || !(size > 0)) throw unreadable()
  const id = /\/ID\s*(\[[^\]]*\])/.exec(dict)?.[1] ?? null
  return { prev, stream, root, size, id }
}

const pdfDate = (d: Date): string => `D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`

const PDF_KEY: Partial<Record<Field, string>> = { title: 'Title', author: 'Author', description: 'Subject' }

/**
 * Returns the PDF with an incremental update that replaces its Info dictionary. `existing` is the current Info
 * (as pdf.js reads it); its other entries (Creator, Producer, CreationDate…) are kept.
 */
export function updatePdf(data: Buffer, values: MetadataValues, existing: Record<string, unknown>, now = new Date()): Buffer {
  const trailer = readTrailer(data)
  const info: Record<string, string> = {}
  for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'Trapped']) {
    if (typeof existing[k] === 'string' && existing[k]) info[k] = existing[k] as string
  }
  const custom = existing.Custom
  if (custom && typeof custom === 'object') {
    for (const [k, v] of Object.entries(custom as Record<string, unknown>)) if (typeof v === 'string' && !(k in info)) info[k] = v
  }
  for (const [field, value] of Object.entries(values) as [Field, string][]) {
    const key = PDF_KEY[field]
    if (key) info[key] = value
  }
  info.ModDate = pdfDate(now)

  const entries = Object.entries(info).map(([k, v]) => (k === 'Trapped' ? `/Trapped /${v.replace(/[^A-Za-z]/g, '') || 'Unknown'}` : `${pdfName(k)} ${pdfString(v)}`))
  const n = trailer.size
  const eol = data[data.length - 1] === 0x0a || data[data.length - 1] === 0x0d ? '' : '\n'
  const infoOffset = data.length + eol.length
  const infoObj = `${n} 0 obj\n<< ${entries.join(' ')} >>\nendobj\n`
  const xrefOffset = infoOffset + Buffer.byteLength(infoObj, 'latin1')
  const id = trailer.id ? ` /ID ${trailer.id}` : ''
  let tail: Buffer
  if (!trailer.stream) {
    const entry = `${String(infoOffset).padStart(10, '0')} 00000 n\r\n`
    tail = Buffer.from(
      `xref\n${n} 1\n${entry}trailer\n<< /Size ${n + 1} /Root ${trailer.root} /Info ${n} 0 R /Prev ${trailer.prev}${id} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      'latin1'
    )
  } else {
    // A cross-reference stream (object n + 1) listing the Info object and itself: type 1, 4-byte offset, 2-byte generation.
    const rows = Buffer.alloc(14)
    rows.writeUInt8(1, 0)
    rows.writeUInt32BE(infoOffset, 1)
    rows.writeUInt8(1, 7)
    rows.writeUInt32BE(xrefOffset, 8)
    tail = Buffer.concat([
      Buffer.from(
        `${n + 1} 0 obj\n<< /Type /XRef /Size ${n + 2} /Index [${n} 2] /W [1 4 2] /Root ${trailer.root} /Info ${n} 0 R /Prev ${trailer.prev}${id} /Length 14 >>\nstream\n`,
        'latin1'
      ),
      rows,
      Buffer.from(`\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF\n`, 'latin1')
    ])
  }
  return Buffer.concat([data, Buffer.from(eol + infoObj, 'latin1'), tail])
}

type PdfJs = typeof import('pdfjs-dist')
let pdfjs: PdfJs | null = null

/** Page count and Info dictionary as pdf.js reads them (the same library that renders and indexes the PDF). */
export async function readPdfInfo(data: Buffer): Promise<{ pages: number; info: Record<string, unknown> }> {
  pdfjs ??= (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
  const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0, useSystemFonts: false, disableFontFace: true })
  try {
    const doc = await task.promise
    const info = ((await doc.getMetadata()).info ?? {}) as Record<string, unknown>
    return { pages: doc.numPages, info }
  } catch (e) {
    if ((e as { name?: string }).name === 'PasswordException') throw new MetadataWriteError(tx('This PDF is encrypted, so Shelf cannot write metadata into it.'))
    throw new MetadataWriteError(tx('The structure of this PDF could not be read safely, so Shelf did not change it.'))
  } finally {
    await task.destroy()
  }
}

/* ---------------------------------------------------------------- checking the result */

/** Reads the metadata back from the new file and compares it with what was written. Throws on any difference. */
export async function verifyWritten(type: DocType, original: Buffer, updated: Buffer, values: MetadataValues): Promise<void> {
  const fail = (): never => {
    throw new MetadataWriteError(tx('Shelf could not confirm that the new file is correct, so the original was kept unchanged.'))
  }
  const read: Partial<Record<Field, string | null>> = {}
  if (type === 'pdf') {
    const before = await readPdfInfo(original)
    const after = await readPdfInfo(updated)
    if (after.pages !== before.pages) fail()
    for (const [field, key] of Object.entries(PDF_KEY) as [Field, string][]) read[field] = (after.info[key] as string | undefined) ?? null
  } else {
    const zip = await JSZip.loadAsync(updated).catch(fail)
    const before = await JSZip.loadAsync(original)
    if (Object.keys(zip.files).join('\n') !== Object.keys(before.files).join('\n')) fail()
    const xml = type === 'epub' ? await zip.file(await opfPath(zip))!.async('string') : await zip.file('docProps/core.xml')?.async('string')
    if (!xml) return fail()
    const doc = parseXml(xml)
    const map = type === 'epub' ? EPUB_ELEMENT : WORD_ELEMENT
    for (const [field, name] of Object.entries(map) as [Field, string][]) {
      read[field] = byLocal(doc, name).find((e) => e.namespaceURI === DC)?.textContent ?? null
    }
    if (type === 'epub') {
      // The first local file header must be "mimetype", stored (method 0).
      if (updated.toString('latin1', 30, 38) !== 'mimetype' || updated.readUInt16LE(8) !== 0) fail()
      if (byLocal(doc, 'creator').filter((e) => e.namespaceURI === DC).length > 1 && 'author' in values) fail()
    }
  }
  for (const [field, value] of Object.entries(values) as [Field, string][]) if (read[field] !== value) fail()
}

/* ---------------------------------------------------------------- the operation */

/** The fields that would be written for this document: edited in Shelf and supported by its format. */
export function pendingFields(id: number): MetadataValues {
  const details = getDetails(id)
  const out: MetadataValues = {}
  for (const f of FILE_WRITABLE_FIELDS[details.document.type] ?? []) {
    const v = details.userMetadata[f]
    if (v !== null) out[f] = v
  }
  return out
}

/**
 * Writes the document's edited metadata into its file. Afterwards the written values are the file's own values,
 * so the edits are cleared in Shelf (the document no longer shows "edited" for them).
 */
export async function writeMetadataToFile(id: number): Promise<Field[]> {
  const doc = getDocument(id)
  if (doc.missing) throw new MetadataWriteError(tx('This file is no longer at its original location.'))
  if (!FILE_WRITABLE_FIELDS[doc.type]) throw new MetadataWriteError(tx('Shelf can only write metadata into PDF, EPUB and Word files.'))
  const values = pendingFields(id)
  const fields = Object.keys(values) as Field[]
  if (!fields.length) throw new MetadataWriteError(tx('There are no edited fields to write into this file.'))

  const before = await stat(doc.path)
  if (before.size > MAX_BYTES) throw new MetadataWriteError(tx('This file is too large for Shelf to rewrite safely.'))
  const original = await readFile(doc.path)
  let updated: Buffer
  try {
    updated =
      doc.type === 'epub'
        ? await updateEpub(original, values)
        : doc.type === 'docx'
          ? await updateDocx(original, values)
          : updatePdf(original, values, (await readPdfInfo(original)).info)
  } catch (e) {
    if (e instanceof MetadataWriteError) throw e
    trace(`metadata write: could not build ${doc.path}: ${(e as Error).message}`)
    throw new MetadataWriteError(tx('Shelf could not update this file. It was not changed.'))
  }
  await verifyWritten(doc.type, original, updated, values)

  // Never replace a file that changed while it was being processed.
  const now = await stat(doc.path)
  if (now.size !== before.size || now.mtimeMs !== before.mtimeMs) {
    throw new MetadataWriteError(tx('The file changed while Shelf was working on it. Nothing was written; try again.'))
  }
  const tmp = join(dirname(doc.path), `.${basename(doc.path)}.shelf-${process.pid}.tmp`)
  try {
    await writeFile(tmp, updated, { flag: 'wx' })
    renameSync(tmp, doc.path)
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined)
    trace(`metadata write: could not replace ${doc.path}: ${(e as Error).message}`)
    throw new MetadataWriteError(tx('Could not replace the file. Is it open in another program, or read-only?'))
  }
  trace(`metadata written into ${doc.path}: ${fields.join(', ')}`)

  // The file now holds these values: record them as the file's own and drop the edits.
  const db = getDb()
  db.transaction(() => {
    for (const f of fields) db.prepare(`UPDATE documents SET ${f} = ?, user_${f} = NULL WHERE id = ?`).run(values[f], id)
  })()
  return fields
}
