// Rich Text Format (.rtf), read by Shelf's own small parser: paragraphs, headings, bold/italic/underline,
// super/subscript, tables, PNG/JPEG pictures, footnotes (collected at the end) and the \info title and author.
// Text in other code pages (\ansicpg, \fcharset) and Unicode (\uN) is decoded; everything else is skipped.
import { t as tx } from '../../../shared/i18n'
import { cleanAuthor, cleanTitle, descriptionFrom } from '../indexer/meta'
import { htmlToText } from './html'
import { escapeHtml, FormatError, MAX_TEXT_CHARS, type Converted } from './types'

type Sink = 'body' | 'skip' | 'note' | 'pict' | 'fonttbl' | 'stylesheet' | 'info' | `meta:${string}` | 'fldinst'

interface Fmt {
  b: boolean
  i: boolean
  u: boolean
  sup: boolean
  sub: boolean
}

interface State {
  sink: Sink
  fmt: Fmt
  /** Characters to skip after \uN. */
  uc: number
  /** Code page of the current font (\fN). */
  cp: number
  intbl: boolean
  heading: number
  /** Run when the group that changed the destination closes. */
  close?: () => void
}

/** Paragraph styles named like headings, in the languages Shelf speaks. */
const HEADING_STYLE = /^(?:heading|titre|t[ií]tulo|titolo|[üu]berschrift)\s*(\d)\b/i

/** Destinations whose content is never shown. */
const SKIP = new Set([
  'colortbl', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'annotation',
  'atnid', 'atnauthor', 'atndate', 'object', 'nonshppict', 'xe', 'tc', 'txe', 'filetbl', 'listtable', 'listoverridetable',
  'revtbl', 'rsidtbl', 'generator', 'pgdsctbl', 'latentstyles', 'themedata', 'colorschememapping', 'datastore',
  'xmlnstbl', 'mmathPr', 'userprops', 'private', 'picprop', 'blipuid', 'shpinst', 'template', 'operator', 'company',
  'manager', 'category', 'creatim', 'revtim', 'printim', 'buptim', 'hlinkbase', 'bkmkstart', 'bkmkend'
])
/** \* destinations that are shown. */
const STARRED_KEEP = new Set(['shppict'])
const INFO_FIELDS = new Set(['title', 'author', 'subject', 'doccomm', 'keywords'])

/** Windows code page of an RTF \fcharset. */
const CHARSET_CP: Record<number, number> = {
  128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250
}
const decoders = new Map<number, TextDecoder>()
function decoderFor(cp: number): TextDecoder {
  let d = decoders.get(cp)
  if (!d) {
    const label =
      cp === 932 ? 'shift_jis' : cp === 936 ? 'gbk' : cp === 949 ? 'euc-kr' : cp === 950 ? 'big5' : cp === 10000 ? 'macintosh' : `windows-${cp}`
    try {
      d = new TextDecoder(label)
    } catch {
      d = new TextDecoder('windows-1252')
    }
    decoders.set(cp, d)
  }
  return d
}

const fmtKey = (f: Fmt): string => `${+f.b}${+f.i}${+f.u}${+f.sup}${+f.sub}`

export function rtfToHtml(src: string): { html: string; info: Record<string, string>; warnings: string[] } {
  if (!src.startsWith('{\\rtf')) throw new FormatError(tx('This file is not a valid RTF document.'))
  let defaultCp = 1252
  const fontCp = new Map<number, number>()
  const headingStyles = new Map<number, number>()
  const info: Record<string, string> = {}
  const warnings: string[] = []
  const notes: string[] = []

  const out: string[] = []
  // The paragraph being built, the table being built (rows of cells), and the open inline formatting.
  let para = ''
  let paraHeading = 0
  let cell: string[] = []
  let cells: string[] = []
  let rows: string[][] = []
  let openKey = '00000'
  let openTags: string[] = []
  let noteText = ''

  let st: State = { sink: 'body', fmt: { b: false, i: false, u: false, sup: false, sub: false }, uc: 1, cp: 1252, intbl: false, heading: 0 }
  const stack: State[] = []
  let bytes: number[] = []
  let skipChars = 0
  let starred = false
  // Destination-specific scratch: font table entry, style sheet entry, picture data, info field text.
  let scratch = ''
  let entryNumber = -1
  let entryCharset = -1
  let pict = { type: '', hex: '' }

  const closeInline = (): void => {
    para += openTags.reverse().join('')
    openTags = []
    openKey = '00000'
  }
  const write = (text: string): void => {
    if (!text) return
    switch (st.sink) {
      case 'body': {
        const key = fmtKey(st.fmt)
        if (key !== openKey) {
          closeInline()
          const f = st.fmt
          const tags: [boolean, string][] = [[f.b, 'strong'], [f.i, 'em'], [f.u, 'u'], [f.sup, 'sup'], [f.sub && !f.sup, 'sub']]
          for (const [on, tag] of tags) {
            if (!on) continue
            para += `<${tag}>`
            openTags.push(`</${tag}>`)
          }
          openKey = key
        }
        para += escapeHtml(text)
        if (paraHeading === 0) paraHeading = st.heading
        return
      }
      case 'note':
        noteText += text
        return
      case 'skip':
      case 'pict':
      case 'fldinst':
        return
      default:
        scratch += text
    }
  }
  const flushBytes = (): void => {
    if (!bytes.length) return
    const text = decoderFor(st.cp || defaultCp).decode(Uint8Array.from(bytes))
    bytes = []
    write(text)
  }
  const flushTable = (): void => {
    if (!rows.length && !cells.length) return
    if (cells.length) rows.push(cells)
    out.push(`<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`)
    rows = []
    cells = []
  }
  const endParagraph = (): void => {
    flushBytes()
    closeInline()
    const html = para.trim()
    if (st.intbl) {
      if (html) cell.push(html)
    } else {
      flushTable()
      if (html) {
        const h = paraHeading || 0
        out.push(h ? `<h${h}>${html}</h${h}>` : `<p>${html}</p>`)
      } else if (out.length && !out[out.length - 1].startsWith('<p><br>')) {
        out.push('<p><br></p>')
      }
    }
    para = ''
    paraHeading = 0
  }
  const endCell = (): void => {
    flushBytes()
    closeInline()
    if (para.trim()) cell.push(para.trim())
    para = ''
    paraHeading = 0
    cells.push(cell.join('<br>'))
    cell = []
  }
  const endRow = (): void => {
    if (cell.length || para.trim()) endCell()
    rows.push(cells)
    cells = []
  }

  const destination = (word: string): boolean => {
    if (st.sink === 'skip') return true
    if (word === 'fonttbl') return enter('fonttbl')
    if (word === 'stylesheet') return enter('stylesheet')
    if (word === 'info') return enter('info')
    if (st.sink === 'info' && INFO_FIELDS.has(word)) {
      scratch = ''
      return enter(`meta:${word}`, () => {
        info[word] = scratch.trim()
      })
    }
    if (word === 'pict') {
      pict = { type: '', hex: '' }
      return enter('pict', () => {
        if (st.sink !== 'body' && st.sink !== 'note') return
        const hex = pict.hex.replace(/[^0-9a-f]/gi, '')
        if (!pict.type || hex.length < 16) {
          if (!pict.type) warnings.push('A picture in a format the reader cannot show was skipped.')
          return
        }
        const b64 = Buffer.from(hex.length % 2 ? hex.slice(0, -1) : hex, 'hex').toString('base64')
        if (st.sink === 'body') {
          flushBytes()
          para += `<img src="data:${pict.type};base64,${b64}" alt="">`
        }
      })
    }
    if (word === 'footnote') {
      flushBytes()
      noteText = ''
      return enter('note', () => {
        notes.push(noteText.trim())
        flushBytes()
        write(`[${notes.length}]`)
      })
    }
    if (word === 'fldinst') return enter('fldinst')
    if (SKIP.has(word) || (starred && !STARRED_KEEP.has(word))) return enter('skip')
    return false
  }
  function enter(sink: Sink, close?: () => void): true {
    flushBytes()
    st.sink = sink
    if (close) st.close = close
    return true
  }

  const control = (word: string, param: number | null): void => {
    const isStar = starred
    if (destination(word)) {
      starred = false
      return
    }
    starred = false
    if (isStar) return
    if (st.sink === 'skip') return
    if (st.sink === 'pict') {
      if (word === 'pngblip') pict.type = 'image/png'
      else if (word === 'jpegblip') pict.type = 'image/jpeg'
      return
    }
    const on = param !== 0
    switch (word) {
      case 'ansicpg':
        if (param) defaultCp = param
        st.cp = defaultCp
        return
      case 'mac':
        defaultCp = 10000
        st.cp = defaultCp
        return
      case 'f':
        if (param === null) return
        if (st.sink === 'fonttbl') entryNumber = param
        else {
          flushBytes()
          st.cp = fontCp.get(param) ?? defaultCp
        }
        return
      case 'fcharset':
        if (st.sink === 'fonttbl' && param !== null) entryCharset = param
        return
      case 's':
        if (st.sink === 'stylesheet') entryNumber = param ?? -1
        else if (st.sink === 'body' && param !== null) {
          st.heading = headingStyles.get(param) ?? 0
        }
        return
      case 'outlinelevel':
        if (st.sink === 'body' && param !== null && param >= 0 && param < 6) st.heading = param + 1
        return
      case 'uc':
        st.uc = Math.max(0, param ?? 1)
        return
      case 'u': {
        flushBytes()
        if (param === null) return
        write(String.fromCharCode(param < 0 ? param + 65536 : param))
        skipChars = st.uc
        return
      }
      case 'par':
      case 'sect':
      case 'page':
        if (st.sink === 'body') endParagraph()
        else if (st.sink === 'note') noteText += '\n'
        return
      case 'line':
        flushBytes()
        if (st.sink === 'body') {
          closeInline()
          para += '<br>'
        } else write('\n')
        return
      case 'cell':
      case 'nestcell':
        if (st.sink === 'body') endCell()
        return
      case 'row':
      case 'nestrow':
        if (st.sink === 'body') endRow()
        return
      case 'intbl':
        st.intbl = true
        return
      case 'pard':
        flushBytes()
        st.intbl = false
        st.heading = 0
        return
      case 'plain':
        flushBytes()
        st.fmt = { b: false, i: false, u: false, sup: false, sub: false }
        return
      case 'b':
        flushBytes()
        st.fmt = { ...st.fmt, b: on }
        return
      case 'i':
        flushBytes()
        st.fmt = { ...st.fmt, i: on }
        return
      case 'ul':
      case 'uld':
      case 'uldb':
      case 'ulw':
        flushBytes()
        st.fmt = { ...st.fmt, u: on }
        return
      case 'ulnone':
        flushBytes()
        st.fmt = { ...st.fmt, u: false }
        return
      case 'super':
        flushBytes()
        st.fmt = { ...st.fmt, sup: on, sub: false }
        return
      case 'sub':
        flushBytes()
        st.fmt = { ...st.fmt, sub: on, sup: false }
        return
      case 'nosupersub':
        flushBytes()
        st.fmt = { ...st.fmt, sub: false, sup: false }
        return
      case 'tab':
        flushBytes()
        write(' ')
        return
      case 'emdash':
        flushBytes()
        return write('—')
      case 'endash':
        flushBytes()
        return write('–')
      case 'bullet':
        flushBytes()
        return write('•')
      case 'lquote':
        flushBytes()
        return write('‘')
      case 'rquote':
        flushBytes()
        return write('’')
      case 'ldblquote':
        flushBytes()
        return write('“')
      case 'rdblquote':
        flushBytes()
        return write('”')
    }
  }

  const n = src.length
  let i = 0
  while (i < n) {
    const ch = src[i]
    if (ch === '{') {
      flushBytes()
      stack.push(st)
      st = { ...st, close: undefined }
      i++
      continue
    }
    if (ch === '}') {
      flushBytes()
      const closing = st
      const sink = closing.sink
      st = stack.pop() ?? st
      // Closers run in the enclosing group's state (a picture is written where its group sits).
      closing.close?.()
      if (sink === 'fonttbl' && entryNumber >= 0) {
        if (entryCharset >= 0 && CHARSET_CP[entryCharset]) fontCp.set(entryNumber, CHARSET_CP[entryCharset])
        entryNumber = -1
        entryCharset = -1
      }
      if (sink === 'stylesheet' && entryNumber >= 0) {
        const m = HEADING_STYLE.exec(scratch.replace(/;\s*$/, '').trim())
        if (m) headingStyles.set(entryNumber, Math.min(6, Math.max(1, Number(m[1]))))
        entryNumber = -1
      }
      if (sink === 'stylesheet' || sink === 'fonttbl') scratch = ''
      skipChars = 0
      starred = false
      i++
      if (!stack.length) break // end of the document
      continue
    }
    if (ch === '\\') {
      const next = src[i + 1]
      if (next === undefined) break
      if (/[a-zA-Z]/.test(next)) {
        let j = i + 1
        while (j < n && /[a-zA-Z]/.test(src[j])) j++
        const word = src.slice(i + 1, j)
        let param: number | null = null
        const m = /^-?\d{1,10}/.exec(src.slice(j, j + 11))
        if (m) {
          param = Number(m[0])
          j += m[0].length
        }
        if (src[j] === ' ') j++
        i = j
        if (word === 'bin' && param && param > 0) {
          i += param // raw binary data: never text
          continue
        }
        if (skipChars > 0 && word !== 'u') {
          // A control word inside \uN's fallback counts as one fallback character.
          skipChars--
          continue
        }
        if (word !== 'u') flushBytes()
        control(word, param)
        continue
      }
      if (next === "'") {
        const hex = src.slice(i + 2, i + 4)
        i += 4
        if (skipChars > 0) {
          skipChars--
          continue
        }
        if (st.sink === 'pict') continue
        const b = parseInt(hex, 16)
        if (!Number.isNaN(b)) bytes.push(b)
        continue
      }
      i += 2
      if (next === '*') {
        starred = true
        continue
      }
      if (skipChars > 0) {
        skipChars--
        continue
      }
      if (next === '\\' || next === '{' || next === '}') bytes.push(next.charCodeAt(0))
      else if (next === '~') {
        flushBytes()
        write('\u00a0')
      } else if (next === '_') {
        flushBytes()
        write('\u2011')
      } else if (next === '\n' || next === '\r') {
        flushBytes()
        control('par', null)
      }
      // "\-" (optional hyphen) and other symbols are dropped.
      continue
    }
    if (ch === '\r' || ch === '\n') {
      i++
      continue
    }
    if (st.sink === 'pict') {
      // Hex picture data: read the whole run at once.
      let j = i
      while (j < n && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}') j++
      pict.hex += src.slice(i, j)
      i = j
      continue
    }
    if (skipChars > 0) {
      skipChars--
      i++
      continue
    }
    bytes.push(ch.charCodeAt(0) & 0xff)
    i++
  }
  st.sink = 'body'
  if (para.trim()) endParagraph()
  flushTable()
  let html = out.join('\n')
  if (notes.length) html += `<hr><ol>${notes.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ol>`
  return { html, info, warnings: [...new Set(warnings)] }
}

export async function convertRtf(bytes: Uint8Array): Promise<Converted> {
  // RTF is 7-bit text; non-ASCII arrives escaped, so reading the bytes as Latin-1 keeps them intact.
  const src = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1').replace(/^\uFEFF|^\xEF\xBB\xBF/, '')
  const { html, info, warnings } = rtfToHtml(src)
  const text = (await htmlToText(html)).slice(0, MAX_TEXT_CHARS)
  const first = text.split('\n').find((l) => l.trim())
  return {
    html,
    pages: [text],
    pageCount: null,
    title: cleanTitle(info.title) ?? (first && first.length < 120 ? first.trim() : null),
    author: cleanAuthor(info.author),
    description: descriptionFrom(info.doccomm || info.subject),
    warnings
  }
}
