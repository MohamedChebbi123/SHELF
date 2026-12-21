// Exports highlights and document notes as a Markdown file that reads well as plain text too
// (Obsidian, Notion, Word, any text editor).
import { pdfHighlightLastPage, type DocType, type DocumentNote, type HighlightWithDoc } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'

export interface ExportDocument {
  id: number
  name: string
  title: string | null
  type: DocType
  author?: string | null
}

const COLOR_LABEL: Record<string, string> = { yellow: 'Yellow', blue: 'Blue', green: 'Green', pink: 'Pink' }

const docLabel = (d: { name: string; title: string | null }): string => (d.title?.trim() ? d.title.trim() : d.name.replace(/\.[^.]+$/, ''))
function where(type: DocType, page: number | null, location: string): string {
  if (!page) return ''
  if (type === 'epub') return `Chapter ${page}`
  const to = pdfHighlightLastPage(location)
  return to ? `Pages ${page}–${to}` : `Page ${page}`
}
const day = (ts: number): string => new Date(ts).toISOString().slice(0, 10)

/** Prefixes every line so multi-line text stays inside one Markdown block quote. */
const quote = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .map((l) => (l.trim() ? `> ${l}` : '>'))
    .join('\n')

/**
 * Builds the export. Documents appear in the order given; inside a document, highlights follow the reading
 * order (page, then the order they were made).
 */
export function highlightsToMarkdown(
  docs: ExportDocument[],
  highlights: HighlightWithDoc[],
  notes: DocumentNote[],
  opts: { title?: string; exportedAt?: number; links?: ReadonlyMap<number, string> } = {}
): string {
  const exportedAt = opts.exportedAt ?? Date.now()
  const out: string[] = []
  const total = highlights.length
  out.push(`# ${opts.title ?? 'Highlights and notes'}`)
  out.push('')
  out.push(`_Exported from Shelf on ${day(exportedAt)} · ${total} highlight${total === 1 ? '' : 's'}, ${notes.length} note${notes.length === 1 ? '' : 's'}_`)

  for (const doc of docs) {
    const hs = highlights
      .filter((h) => h.documentId === doc.id)
      .sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.createdAt - b.createdAt)
    const ns = notes.filter((n) => n.documentId === doc.id).sort((a, b) => a.createdAt - b.createdAt)
    if (!hs.length && !ns.length) continue

    out.push('', '---', '', `## ${docLabel(doc)}`, '')
    const meta = [doc.author?.trim() ? `by ${doc.author.trim()}` : '', doc.name].filter(Boolean)
    out.push(`_${meta.join(' · ')}_`)

    if (ns.length) {
      out.push('', '### Notes')
      for (const n of ns) out.push('', n.body.replace(/\r\n?/g, '\n').trim(), '', `<sub>${day(n.updatedAt)}</sub>`)
    }
    if (hs.length) {
      out.push('', '### Highlights')
      for (const h of hs) {
        out.push('', quote(h.text))
        const info = [where(doc.type, h.page, h.location), COLOR_LABEL[h.color] ?? h.color, day(h.createdAt)].filter(Boolean).join(' · ')
        out.push('', `<sub>${info}</sub>`)
        const link = opts.links?.get(h.id)
        if (link) out.push('', `[${tx('Open in Shelf')}](${link})`)
        if (h.note.trim()) out.push('', `**Note:** ${h.note.replace(/\r\n?/g, '\n').trim()}`)
      }
    }
  }
  out.push('')
  return out.join('\n')
}

/** A file name that is safe on Windows, macOS and Linux. */
export function safeFileName(name: string, fallback = 'Highlights'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 100)
  return cleaned || fallback
}
