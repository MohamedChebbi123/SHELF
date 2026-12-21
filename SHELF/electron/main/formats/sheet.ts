// Tables: CSV/TSV files and Excel workbooks (.xlsx). Each sheet is shown as an HTML table (the first rows of a
// long sheet) and all its cells are indexed for search, one search page per sheet. Values are shown as stored:
// numbers as numbers, dates as dates; formulas show their last computed value.
import JSZip from 'jszip'
import { getLocale, t as tx } from '../../../shared/i18n'
import { docxCoreProperties } from '../indexer/meta'
import { decodeText, normalizeIndexedText } from '../services/text'
import type { TableReadingTarget } from '../../../shared/types'
import { escapeHtml, FormatError, MAX_TEXT_CHARS, type Converted } from './types'

/** Rows shown per sheet; the rest is still indexed and can be found by search. */
export const MAX_SHOWN_ROWS = 5000
const MAX_COLUMNS = 512

/** An HTML table of the first rows; the first row is the header when `header` is set. */
function tableHtml(rows: string[][], header: boolean, window?: { start: number; position: number }): string {
  if (!rows.length) return ''
  const width = Math.min(MAX_COLUMNS, rows.reduce((w, r) => Math.max(w, r.length), 0))
  const start = window?.start ?? 0
  const shown = rows.slice(start, start + (window ? 501 : MAX_SHOWN_ROWS))
  const cells = (r: string[], tag: 'th' | 'td'): string => {
    let out = ''
    for (let i = 0; i < width; i++) out += `<${tag}>${escapeHtml(r[i] ?? '')}</${tag}>`
    return out
  }
  const head = header ? rows[0] : null
  const body = header && start === 0 ? shown.slice(1) : shown
  let html = window ? `<table data-match-position="${window.position}">` : '<table>'
  if (head) html += `<thead><tr>${cells(head, 'th')}</tr></thead>`
  html += `<tbody>${body.map((r) => `<tr>${cells(r as string[], 'td')}</tr>`).join('')}</tbody></table>`
  if (window) {
    html += `<p><em>${escapeHtml(tx('Showing rows {start}–{end} of {total} around the match.', { start: start + 1, end: start + shown.length, total: rows.length }))}</em></p>`
  } else if (rows.length > MAX_SHOWN_ROWS) {
    html += `<p><em>${escapeHtml(tx('Only the first {shown} of {total} rows are shown. All of them can be found by search.', { shown: MAX_SHOWN_ROWS.toLocaleString(getLocale()), total: rows.length.toLocaleString(getLocale()) }))}</em></p>`
  }
  return html
}

/** Use a bounded window around a match beyond the rows normally rendered. */
function tableWindow(rows: string[][], indexed: string, target?: TableReadingTarget): { start: number; position: number } | undefined {
  if (!target || rows.length <= MAX_SHOWN_ROWS) return undefined
  const offset = Math.floor(normalizeIndexedText(indexed).length * target.position)
  let length = 0
  for (const [i, row] of rows.entries()) {
    const line = normalizeIndexedText(row.filter(Boolean).join(' '))
    if (!line) continue
    length += line.length + 1
    if (length <= offset) continue
    if (i < MAX_SHOWN_ROWS - 100) return undefined
    const start = Math.max(0, i - 250)
    return { start, position: (i - start) / Math.min(rows.length - start, 501) }
  }
  return undefined
}

/** Search text of a table: one line per row, cells separated by spaces; stops at the indexer's limit. */
function tableText(rows: string[][], budget: number): string {
  const lines: string[] = []
  let size = 0
  for (const r of rows) {
    const line = r.filter(Boolean).join(' ')
    if (!line) continue
    size += line.length + 1
    if (size > budget) break
    lines.push(line)
  }
  return lines.join('\n')
}

/* ---------------------------------------------------------------- CSV */

/** The separator used by a CSV file: comma, semicolon (European Excel), tab or pipe, by consistency over the first lines. */
export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 20_000).split(/\r?\n/).filter((l) => l.trim()).slice(0, 20)
  let best = ','
  let bestScore = 0
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map((l) => {
      let n = 0
      let quoted = false
      for (const ch of l) {
        if (ch === '"') quoted = !quoted
        else if (ch === d && !quoted) n++
      }
      return n
    })
    if (!counts.length || counts[0] === 0) continue
    // Most lines with the same number of separators as the first one, weighted by how many there are.
    const same = counts.filter((n) => n === counts[0]).length
    const score = same * 10 + counts[0]
    if (score > bestScore) {
      best = d
      bestScore = score
    }
  }
  return best
}

/** RFC 4180 parsing: quoted fields may contain separators, quotes ("") and line breaks. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0
  const n = text.length
  while (i < n) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      i++
    } else if (ch === delimiter) {
      row.push(field)
      field = ''
      i++
    } else if (ch === '\n' || ch === '\r') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1
    } else {
      field += ch
      i++
    }
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  // Blank lines are not rows.
  return rows.filter((r) => r.length > 1 || r[0] !== '')
}

export async function convertCsv(bytes: Uint8Array, target?: TableReadingTarget): Promise<Converted> {
  const { text } = decodeText(bytes)
  const rows = parseCsv(text)
  const header = rows.length > 1 && rows[0].every((c) => c.trim() !== '' && Number.isNaN(Number(c)))
  const textIndex = tableText(rows, MAX_TEXT_CHARS)
  return {
    html: rows.length ? tableHtml(rows, header, tableWindow(rows, textIndex, target)) : '',
    pages: [textIndex],
    pageCount: null,
    title: null,
    warnings: []
  }
}

/* ---------------------------------------------------------------- Excel (.xlsx) */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** XML text: entities, and the _xHHHH_ escapes Excel uses for control characters. */
function xmlText(s: string): string {
  return s
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
      }
      return ENTITY[e] ?? m
    })
    .replace(/_x([\da-f]{4})_/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
}
/** The text of <t> elements (rich text runs are joined; phonetic runs are skipped). */
const runsText = (xml: string): string =>
  xmlText([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''))

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]

/** Built-in number formats that are dates or times. */
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Which cell styles show their number as a date (built-in date formats, or custom ones with d/m/y/h/s). */
function dateStyles(stylesXml: string): boolean[] {
  const custom = new Map<number, string>()
  for (const m of stylesXml.matchAll(/<(?:\w+:)?numFmt\b([^>]*)\/?>/g)) {
    const id = Number(attr(m[1], 'numFmtId'))
    const code = xmlText(attr(m[1], 'formatCode') ?? '')
    if (!Number.isNaN(id)) custom.set(id, code)
  }
  const cellXfs = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(stylesXml)?.[1] ?? ''
  return [...cellXfs.matchAll(/<(?:\w+:)?xf\b([^>]*)/g)].map((m) => {
    const id = Number(attr(m[1], 'numFmtId') ?? 0)
    if (DATE_FORMAT_IDS.has(id)) return true
    const code = custom.get(id)
    // Drop quoted text, [colours]/[conditions] and escaped characters before looking for date letters.
    return Boolean(code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')))
  })
}

/** A date serial as text: "2024-03-01", or with the time when it has one. 1904-based workbooks are supported. */
export function excelDate(serial: number, date1904 = false): string {
  // 1900 system: serial 25569 is 1970-01-01 (Excel's fictitious 29 Feb 1900 is before it and does not matter here).
  const ms = Math.round((serial - (date1904 ? 24107 : 25569)) * 86_400_000)
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return String(serial)
  const iso = d.toISOString()
  const time = iso.slice(11, 19)
  if (serial < 1) return time // a time of day only
  return time === '00:00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time.replace(/:00$/, '')}`
}

const numberText = (v: string): string => {
  const n = Number(v)
  if (!Number.isFinite(n)) return v
  return Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(12)))
}

/** Column number (0-based) of a cell reference such as "AB12". */
function column(ref: string | undefined, fallback: number): number {
  const letters = ref ? /^[A-Z]+/i.exec(ref)?.[0] : undefined
  if (!letters) return fallback
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

interface SheetData {
  name: string
  rows: string[][]
}

function readSheet(xml: string, shared: string[], dates: boolean[], date1904: boolean): string[][] {
  const rows: string[][] = []
  const data = /<(?:\w+:)?sheetData\b[^>]*>([\s\S]*?)<\/(?:\w+:)?sheetData>/.exec(xml)?.[1] ?? ''
  let nextRow = 0
  for (const rm of data.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const r = Number(attr(rm[1], 'r')) || nextRow + 1
    nextRow = r
    const cells: string[] = []
    let nextCol = 0
    for (const cm of (rm[2] ?? '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const col = column(attr(cm[1], 'r'), nextCol)
      nextCol = col + 1
      if (col >= MAX_COLUMNS) continue
      const type = attr(cm[1], 't') ?? 'n'
      const inner = cm[2] ?? ''
      const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1]
      let text = ''
      if (type === 's') text = shared[Number(v)] ?? ''
      else if (type === 'inlineStr') text = runsText(/<(?:\w+:)?is>([\s\S]*?)<\/(?:\w+:)?is>/.exec(inner)?.[1] ?? '')
      else if (type === 'b') text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : ''
      else if (type === 'str' || type === 'e') text = xmlText(v ?? '')
      else if (v !== undefined) {
        const style = Number(attr(cm[1], 's') ?? 0)
        text = dates[style] && Number.isFinite(Number(v)) ? excelDate(Number(v), date1904) : numberText(v)
      }
      cells[col] = text
    }
    // Empty rows in between are kept, so the table looks like the sheet.
    while (rows.length < r - 1 && rows.length < 1_000_000) rows.push([])
    rows[r - 1] = Array.from(cells, (c) => c ?? '')
  }
  // Trailing empty rows are not shown.
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop()
  return rows
}

function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = `xl/${target}`.split('/')
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p !== '.') out.push(p)
  }
  return out.join('/')
}

export async function readWorkbook(bytes: Uint8Array): Promise<{ sheets: SheetData[]; core: string | null }> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new FormatError(tx('This Excel workbook appears to be corrupted or is not a valid .xlsx file.'))
  }
  const read = (name: string): Promise<string> | undefined => zip.file(name)?.async('string')
  const workbook = await read('xl/workbook.xml')
  if (!workbook) throw new FormatError(tx('This Excel workbook appears to be corrupted or is not a valid .xlsx file.'))
  const rels = (await read('xl/_rels/workbook.xml.rels')) ?? ''
  const targets = new Map<string, string>()
  for (const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], 'Id')
    const target = attr(m[1], 'Target')
    if (id && target) targets.set(id, resolveTarget(xmlText(target)))
  }
  const shared = [...((await read('xl/sharedStrings.xml')) ?? '').matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => runsText(m[1]))
  const dates = dateStyles((await read('xl/styles.xml')) ?? '')
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(1|true)"/.test(workbook)
  const sheets: SheetData[] = []
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    if (/\bstate="(hidden|veryHidden)"/.test(m[1])) continue
    const rid = /\br:id="([^"]+)"|\bid="([^"]+)"/.exec(m[1])
    const path = targets.get(rid?.[1] ?? rid?.[2] ?? '')
    const xml = path ? await read(path) : undefined
    if (!xml) continue // a chart sheet or a missing part
    sheets.push({ name: xmlText(attr(m[1], 'name') ?? ''), rows: readSheet(xml, shared, dates, date1904) })
  }
  return { sheets, core: (await read('docProps/core.xml')) ?? null }
}

export async function convertXlsx(bytes: Uint8Array, target?: TableReadingTarget): Promise<Converted> {
  const { sheets, core } = await readWorkbook(bytes)
  if (!sheets.length) throw new FormatError(tx('This workbook has no sheets that can be shown.'))
  let budget = MAX_TEXT_CHARS
  const pages: string[] = []
  let html = ''
  for (const [i, s] of sheets.entries()) {
    // Sheets are separate sections, so the outline lists them.
    const text = tableText(s.rows, budget)
    const window = target?.page === i + 1 ? tableWindow(s.rows, text, target) : undefined
    html += `<h2>${escapeHtml(s.name)}</h2>\n${s.rows.length ? tableHtml(s.rows, false, window) : `<p><em>${escapeHtml(tx('This sheet is empty.'))}</em></p>`}\n`
    budget = Math.max(0, budget - text.length)
    pages.push(text)
  }
  const props = core ? docxCoreProperties(core) : null
  return { html, pages, pageCount: sheets.length, title: props?.title ?? null, author: props?.author, language: props?.language, description: props?.description, warnings: [] }
}
