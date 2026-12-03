// Writes metadata edited in Shelf into the document file itself — only when the user asks.
//
// This is the one feature that changes a user's document, so it is deliberately conservative:
//  - EPUB: only the package document (OPF) inside the archive changes; "mimetype" stays the first, uncompressed entry.
//  - Word: only docProps/core.xml changes.
//  - PDF: an incremental update is appended (a new Info dictionary, a new copy of the XMP metadata stream when the
//    PDF has one, and a cross-reference section). The original bytes are kept unchanged in front of it, so nothing
//    in the document is re-encoded and signatures stay verifiable.
// The new file is built in memory, read back and checked, written next to the original and then swapped in. If any
// step fails, the original is left exactly as it was.
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { renameSync } from 'node:fs'
import { constants as zlibConstants, inflateSync } from 'node:zlib'
import { basename, dirname, join } from 'node:path'
import JSZip from 'jszip'
import { XMLSerializer } from '@xmldom/xmldom'
import { getDb } from '../db/database'
import { trace } from '../diagnostics'
import { byLocal, parseXml } from '../indexer/epub'
import { getDetails, getDocument } from './documents'
import { FILE_WRITABLE_FIELDS, type BulkWriteResult, type DocType, type DocumentMetadata } from '../../../shared/types'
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

/* ---------------------------------------------------------------- PDF: XMP metadata */

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const XMP_NS = 'http://ns.adobe.com/xap/1.0/'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'
const XMLNS = 'http://www.w3.org/2000/xmlns/'

/** XMP properties Shelf writes, as [namespace, local name, container]. */
const XMP_PROPERTY: Partial<Record<Field, [string, string, 'Alt' | 'Seq']>> = {
  title: [DC, 'title', 'Alt'],
  author: [DC, 'creator', 'Seq'],
  description: [DC, 'description', 'Alt']
}

const rdfDescriptions = (rdf: Element): Element[] =>
  Array.from(rdf.childNodes).filter((n): n is Element => n.nodeType === 1 && (n as Element).namespaceURI === RDF && (n as Element).localName === 'Description')

/** Removes a property from an rdf:Description, written either as a child element or as an attribute. */
function removeXmpProperty(desc: Element, ns: string, local: string): void {
  for (const child of Array.from(desc.childNodes)) {
    if (child.nodeType === 1 && (child as Element).namespaceURI === ns && (child as Element).localName === local) desc.removeChild(child)
  }
  if (desc.hasAttributeNS(ns, local)) desc.removeAttributeNS(ns, local)
}

/** The rdf:RDF element of an XMP packet, or a MetadataWriteError. */
function xmpRoot(doc: Document): Element {
  const rdf = byLocal(doc, 'rdf').find((e) => e.namespaceURI === RDF)
  if (!rdf) throw new MetadataWriteError(tx('The structure of this PDF could not be read safely, so Shelf did not change it.'))
  return rdf
}

/** The XMP packet with the given fields replaced and the modification dates set. Other properties are kept. */
export function updateXmp(raw: string, values: MetadataValues, now = new Date()): string {
  const doc = parseXml(raw)
  const rdf = xmpRoot(doc)
  const descs = rdfDescriptions(rdf)
  const date = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const props: [string, string, 'Alt' | 'Seq' | null, string][] = []
  for (const [field, value] of Object.entries(values) as [Field, string][]) {
    const p = XMP_PROPERTY[field]
    if (p) props.push([p[0], p[1], p[2], value])
  }
  props.push([XMP_NS, 'ModifyDate', null, date], [XMP_NS, 'MetadataDate', null, date])
  for (const d of descs) for (const [ns, local] of props) removeXmpProperty(d, ns, local)

  // One new description with Shelf's values (all descriptions of a packet describe the same resource).
  const desc = doc.createElementNS(RDF, `${rdf.prefix ?? 'rdf'}:Description`)
  desc.setAttributeNS(RDF, `${rdf.prefix ?? 'rdf'}:about`, descs[0]?.getAttributeNS(RDF, 'about') ?? '')
  desc.setAttributeNS(XMLNS, 'xmlns:dc', DC)
  desc.setAttributeNS(XMLNS, 'xmlns:xmp', XMP_NS)
  const rdfEl = (local: string): Element => doc.createElementNS(RDF, `${rdf.prefix ?? 'rdf'}:${local}`)
  for (const [ns, local, container, value] of props) {
    const el = doc.createElementNS(ns, `${ns === DC ? 'dc' : 'xmp'}:${local}`)
    if (container) {
      const box = rdfEl(container)
      const li = rdfEl('li')
      if (container === 'Alt') li.setAttributeNS(XML_NS, 'xml:lang', 'x-default')
      li.appendChild(doc.createTextNode(value))
      box.appendChild(li)
      el.appendChild(box)
    } else el.appendChild(doc.createTextNode(value))
    desc.appendChild(el)
  }
  rdf.appendChild(desc)
  return new XMLSerializer().serializeToString(doc as never)
}

/** Title, author and description as an XMP packet states them (x-default or first language; first creator). */
export function readXmp(raw: string): Partial<Record<Field, string | null>> {
  const rdf = xmpRoot(parseXml(raw))
  const out: Partial<Record<Field, string | null>> = {}
  for (const [field, [ns, local]] of Object.entries(XMP_PROPERTY) as [Field, [string, string, string]][]) {
    let value: string | null = null
    for (const d of rdfDescriptions(rdf)) {
      if (d.hasAttributeNS(ns, local)) value = d.getAttributeNS(ns, local)
      const el = Array.from(d.childNodes).find((n): n is Element => n.nodeType === 1 && (n as Element).namespaceURI === ns && (n as Element).localName === local)
      if (!el) continue
      const items = byLocal(el, 'li').filter((li) => li.namespaceURI === RDF)
      const pick = items.find((li) => li.getAttributeNS(XML_NS, 'lang') === 'x-default') ?? items[0]
      value = (pick ?? el).textContent
    }
    out[field] = value
  }
  return out
}

/**
 * The dictionary of object `num gen`, when it is written in the file directly or inside a compressed object stream,
 * and passes `check`. Null when it cannot be found with certainty.
 */
export function findObjectDictionary(data: Buffer, num: number, gen: number, check: (dict: string) => boolean): string | null {
  const s = data.toString('latin1')
  let found: string | null = null
  for (const m of s.matchAll(new RegExp(String.raw`(?:^|[\s>])${num}\s+${gen}\s+obj\b`, 'g'))) {
    const after = m.index + m[0].length
    if (!/^\s*<</.test(s.slice(after, after + 64))) continue
    const dict = readDictionary(s, after)
    if (dict && check(dict)) found = dict // the last definition wins (incremental updates)
  }
  if (found || gen !== 0) return found
  // Compressed objects live in object streams (PDF 1.5+): inflate them and look inside.
  for (const m of s.matchAll(/(?:^|[\s>])\d+\s+0\s+obj\s*<</g)) {
    const dict = readDictionary(s, m.index)
    if (!dict || !/\/Type\s*\/ObjStm\b/.test(dict) || !/\/Filter\s*\/FlateDecode\b/.test(dict) || /\/DecodeParms\b/.test(dict)) continue
    const first = Number(/\/First\s+(\d+)/.exec(dict)?.[1])
    const kw = /stream\r?\n/.exec(s.slice(m.index + dict.length, m.index + dict.length + 64))
    if (!(first >= 0) || !kw) continue
    const start = m.index + dict.length + kw.index + kw[0].length
    const end = s.indexOf('endstream', start)
    if (end < 0) continue
    let text: string
    try {
      text = inflateSync(data.subarray(start, end), { finishFlush: zlibConstants.Z_SYNC_FLUSH }).toString('latin1')
    } catch {
      continue
    }
    const header = text.slice(0, first).trim().split(/\s+/).map(Number)
    for (let i = 0; i + 1 < header.length; i += 2) {
      if (header[i] !== num) continue
      const d = readDictionary(text, first + header[i + 1])
      if (d && check(d)) found = d
    }
  }
  return found
}

const pdfDate = (d: Date): string => `D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`

const PDF_KEY: Partial<Record<Field, string>> = { title: 'Title', author: 'Author', description: 'Subject' }

/**
 * Returns the PDF with an incremental update that replaces its Info dictionary. `existing` is the current Info
 * (as pdf.js reads it); its other entries (Creator, Producer, CreationDate…) are kept. `xmp` is the document's XMP
 * packet (as pdf.js reads it): most readers prefer it over the Info dictionary, so when the catalog has one, a new
 * version of that metadata stream is written too.
 */
export function updatePdf(data: Buffer, values: MetadataValues, existing: Record<string, unknown>, now = new Date(), xmp: string | null = null): Buffer {
  const trailer = readTrailer(data)
  let xmpObject: { num: number; gen: number; body: Buffer } | null = null
  if (xmp) {
    const [rootNum, rootGen] = trailer.root.split(/\s+/).map(Number)
    const catalog = findObjectDictionary(data, rootNum, rootGen, (d) => /\/Type\s*\/Catalog\b/.test(d))
    const ref = catalog && /\/Metadata\s+(\d+)\s+(\d+)\s+R\b/.exec(catalog)
    if (!ref) throw new MetadataWriteError(tx('The structure of this PDF could not be read safely, so Shelf did not change it.'))
    xmpObject = { num: Number(ref[1]), gen: Number(ref[2]), body: Buffer.from(updateXmp(xmp, values, now), 'utf8') }
  }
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
  const infoObj = Buffer.from(`${eol}${n} 0 obj\n<< ${entries.join(' ')} >>\nendobj\n`, 'latin1')
  const objects: Buffer[] = [infoObj]
  const entriesOut: { num: number; gen: number; offset: number }[] = [{ num: n, gen: 0, offset: infoOffset }]
  if (xmpObject) {
    const { num, gen, body } = xmpObject
    entriesOut.push({ num, gen, offset: data.length + infoObj.length })
    objects.push(
      Buffer.concat([
        Buffer.from(`${num} ${gen} obj\n<< /Type /Metadata /Subtype /XML /Length ${body.length} >>\nstream\n`, 'latin1'),
        body,
        Buffer.from('\nendstream\nendobj\n', 'latin1')
      ])
    )
  }
  entriesOut.sort((a, b) => a.num - b.num)
  const xrefOffset = data.length + objects.reduce((sum, o) => sum + o.length, 0)
  const id = trailer.id ? ` /ID ${trailer.id}` : ''
  let tail: Buffer
  if (!trailer.stream) {
    const sections = entriesOut.map((e) => `${e.num} 1\n${String(e.offset).padStart(10, '0')} ${String(e.gen).padStart(5, '0')} n\r\n`).join('')
    tail = Buffer.from(
      `xref\n${sections}trailer\n<< /Size ${n + 1} /Root ${trailer.root} /Info ${n} 0 R /Prev ${trailer.prev}${id} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
      'latin1'
    )
  } else {
    // A cross-reference stream (object n + 1) listing the new objects and itself: type 1, 4-byte offset, 2-byte generation.
    const all = [...entriesOut, { num: n + 1, gen: 0, offset: xrefOffset }]
    const rows = Buffer.alloc(all.length * 7)
    all.forEach((e, i) => {
      rows.writeUInt8(1, i * 7)
      rows.writeUInt32BE(e.offset, i * 7 + 1)
      rows.writeUInt16BE(e.gen, i * 7 + 5)
    })
    const index = all.map((e) => `${e.num} 1`).join(' ')
    tail = Buffer.concat([
      Buffer.from(
        `${n + 1} 0 obj\n<< /Type /XRef /Size ${n + 2} /Index [${index}] /W [1 4 2] /Root ${trailer.root} /Info ${n} 0 R /Prev ${trailer.prev}${id} /Length ${rows.length} >>\nstream\n`,
        'latin1'
      ),
      rows,
      Buffer.from(`\nendstream\nendobj\nstartxref\n${xrefOffset}\n%%EOF\n`, 'latin1')
    ])
  }
  return Buffer.concat([data, ...objects, tail])
}

type PdfJs = typeof import('pdfjs-dist')
let pdfjs: PdfJs | null = null

/** Page count and Info dictionary as pdf.js reads them (the same library that renders and indexes the PDF). */
export async function readPdfInfo(data: Buffer): Promise<{ pages: number; info: Record<string, unknown>; xmp: string | null }> {
  pdfjs ??= (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfJs
  const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0, useSystemFonts: false, disableFontFace: true })
  try {
    const doc = await task.promise
    const meta = await doc.getMetadata()
    const info = (meta.info ?? {}) as Record<string, unknown>
    const xmp = (meta.metadata?.getRaw() as string | undefined) ?? null
    return { pages: doc.numPages, info, xmp }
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
    // When the PDF has XMP metadata, it must say the same as the Info dictionary.
    if (before.xmp !== null) {
      if (after.xmp === null) fail()
      const xmp = readXmp(after.xmp!)
      for (const [field, value] of Object.entries(values) as [Field, string][]) if (field in XMP_PROPERTY && xmp[field] !== value) fail()
    }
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
          : await readPdfInfo(original).then(({ info, xmp }) => updatePdf(original, values, info, new Date(), xmp))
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

/** Writes edited metadata into each file, one after the other; a failure leaves that file unchanged and goes on. */
export async function writeMetadataToFiles(ids: number[]): Promise<BulkWriteResult> {
  const result: BulkWriteResult = { written: [], skipped: 0, failed: [] }
  for (const id of ids) {
    let doc
    try {
      doc = getDocument(id)
    } catch {
      result.skipped++
      continue
    }
    if (doc.missing || !FILE_WRITABLE_FIELDS[doc.type] || !Object.keys(pendingFields(id)).length) {
      result.skipped++
      continue
    }
    try {
      await writeMetadataToFile(id)
      result.written.push(id)
    } catch (e) {
      result.failed.push({ id, name: doc.name, message: e instanceof MetadataWriteError ? e.message : tx('Shelf could not update this file. It was not changed.') })
    }
  }
  return result
}
