import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, ExternalLink, Highlighter, Link2, Search, Trash2, X } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openDoc } from '@/lib/actions'
import { copyHighlightLink } from '@/lib/readerLinks'
import { cn, displayName, formatDate, plural } from '@/lib/utils'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownCheck, DropdownContent, DropdownLabel, DropdownTrigger } from '@/components/ui/menu'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { NoteEditor } from '@/components/reader/SidePanel'
import { ShelfNoteText } from '@/components/reader/ShelfNoteText'
import { HIGHLIGHT_COLORS, HIGHLIGHT_HEX, pdfHighlightLastPage, type HighlightColor, type HighlightWithDoc } from '@shared/types'
import { t as tx } from '@shared/i18n'

const DATE_RANGES: Array<{ key: string; label: string; days: number | null }> = [
  { key: 'any', label: 'Any time', days: null },
  { key: '7', label: 'Past 7 days', days: 7 },
  { key: '30', label: 'Past 30 days', days: 30 },
  { key: '365', label: 'Past year', days: 365 }
]

function where(h: HighlightWithDoc): string {
  if (!h.page) return ''
  if (h.docType === 'epub') return `Chapter ${h.page}`
  const to = pdfHighlightLastPage(h.location)
  return to ? `Pages ${h.page}–${to}` : `Page ${h.page}`
}

/** All highlights from every document, searchable and filterable. */
export function HighlightsView() {
  const [items, setItems] = useState<HighlightWithDoc[] | null>(null)
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [docId, setDocId] = useState<number | null>(null)
  const [colors, setColors] = useState<HighlightColor[]>([])
  const [range, setRange] = useState('any')
  const [editing, setEditing] = useState<number | null>(null)
  const [docs, setDocs] = useState<Array<{ id: number; label: string; type: HighlightWithDoc['docType'] }>>([])

  useEffect(() => {
    const t = setTimeout(() => setQuery(text), 180)
    return () => clearTimeout(t)
  }, [text])

  const currentQuery = useCallback(() => {
    const days = DATE_RANGES.find((r) => r.key === range)?.days ?? null
    return {
      text: query || undefined,
      documentId: docId,
      colors: colors.length ? colors : undefined,
      since: days ? Date.now() - days * 86_400_000 : null
    }
  }, [query, docId, colors, range])

  const load = useCallback(() => {
    void api('highlights:query', currentQuery())
      .then(setItems)
      .catch((e) => toast.error(errorMessage(e)))
  }, [currentQuery])

  const [exporting, setExporting] = useState(false)
  const exportShown = async (): Promise<void> => {
    setExporting(true)
    try {
      const file = await api('highlights:export', currentQuery(), { includeNotes: true })
      if (file) toast.success(tx('Exported to {file}', { file: file.split(/[\\/]/).pop() ?? file }))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setExporting(false)
    }
  }

  // The document filter lists every document that has highlights (independent of other filters).
  const loadDocs = useCallback(() => {
    void api('highlights:query', {}).then((all) => {
      const seen = new Map<number, { id: number; label: string; type: HighlightWithDoc['docType'] }>()
      for (const h of all) if (!seen.has(h.documentId)) seen.set(h.documentId, { id: h.documentId, label: displayName({ name: h.docName, title: h.docTitle, type: h.docType }), type: h.docType })
      setDocs([...seen.values()].sort((a, b) => a.label.localeCompare(b.label)))
    })
  }, [])

  useEffect(load, [load])
  useEffect(loadDocs, [loadDocs])
  useEffect(
    () =>
      window.shelf.on('library:changed', ({ scope }) => {
        if (scope.includes('highlights') || scope.includes('documents')) {
          load()
          loadDocs()
        }
      }),
    [load, loadDocs]
  )

  const remove = async (h: HighlightWithDoc): Promise<void> => {
    try {
      await api('highlights:remove', h.id)
      setItems((list) => list?.filter((x) => x.id !== h.id) ?? null)
      toast.info(tx('Highlight deleted'), {
        label: tx('Undo'),
        run: () =>
          void api('highlights:add', { documentId: h.documentId, page: h.page, location: h.location, text: h.text, color: h.color, note: h.note })
            .then(load)
            .catch((e) => toast.error(errorMessage(e)))
      })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const update = async (h: HighlightWithDoc, patch: { color?: HighlightColor; note?: string }): Promise<void> => {
    try {
      const u = await api('highlights:update', h.id, patch)
      setItems((list) => list?.map((x) => (x.id === h.id ? { ...x, ...u } : x)) ?? null)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const filtered = Boolean(query || docId || colors.length || range !== 'any')
  const grouped = useMemo(() => items ?? [], [items])

  return (
    <div className="flex h-full flex-col bg-bg">
      <div data-shelf="page-header" className="shrink-0 px-6 pb-3 pt-5">
        <h1 data-shelf="page-title" className="font-display text-[22px] font-semibold tracking-tight text-fg">{tx('Highlights')}</h1>
        <p className="mt-0.5 text-[12.5px] text-muted">
          {items === null ? tx('Loading…') : filtered ? tx('{count} matching · across PDFs and EPUB books', { count: plural(items.length, 'highlight') }) : tx('{count} · across PDFs and EPUB books', { count: plural(items.length, 'highlight') })}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative w-80 max-w-[45%]">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={tx('Search highlights and notes…')}
              data-tour="highlights-search" aria-label={tx('Search highlights')}
              spellCheck={false}
              className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-8 text-[13px] text-fg outline-none placeholder:text-subtle focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
            />
            {text && (
              <button onClick={() => setText('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle hover:text-fg" aria-label={tx('Clear search')}>
                <X size={14} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-1" data-tour="highlights-color" role="group" aria-label={tx('Filter by color')}>
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c}
                aria-label={tx('Only {color}', { color: tx(c) })}
                aria-pressed={colors.includes(c)}
                onClick={() => setColors(colors.includes(c) ? colors.filter((x) => x !== c) : [...colors, c])}
                className={cn('size-5 rounded-full transition-transform hover:scale-110', colors.includes(c) && 'ring-2 ring-fg/60 ring-offset-2 ring-offset-[var(--surface)]')}
                style={{ background: HIGHLIGHT_HEX[c] }}
              />
            ))}
          </div>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button data-tour="highlights-doc" variant="ghost" active={docId !== null}>
                {docId ? docs.find((d) => d.id === docId)?.label ?? tx('Document') : tx('All documents')}
              </Button>
            </DropdownTrigger>
            <DropdownContent className="max-w-[360px]">
              <DropdownLabel>{tx('Source document')}</DropdownLabel>
              <DropdownCheck checked={docId === null} onCheckedChange={() => setDocId(null)}>
                {tx('All documents')}
              </DropdownCheck>
              {docs.map((d) => (
                <DropdownCheck key={d.id} checked={docId === d.id} onCheckedChange={(v) => setDocId(v ? d.id : null)}>
                  {d.label}
                </DropdownCheck>
              ))}
            </DropdownContent>
          </Dropdown>
          <Dropdown>
            <DropdownTrigger asChild>
              <Button data-tour="highlights-date" variant="ghost" active={range !== 'any'}>
                {tx(DATE_RANGES.find((r) => r.key === range)?.label ?? '')}
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>{tx('Created')}</DropdownLabel>
              {DATE_RANGES.map((r) => (
                <DropdownCheck key={r.key} checked={range === r.key} onCheckedChange={() => setRange(r.key)}>
                  {tx(r.label)}
                </DropdownCheck>
              ))}
            </DropdownContent>
          </Dropdown>
          {filtered && (
            <button
              className="text-xs text-subtle hover:text-fg"
              onClick={() => {
                setText('')
                setDocId(null)
                setColors([])
                setRange('any')
              }}
            >
              {tx('Clear filters')}
            </button>
          )}
          <Button
            data-tour="highlights-export"
            className="ml-auto"
            disabled={exporting || items === null || items.length === 0}
            title={tx('Save the highlights shown here, with their notes and the notes of their documents, as a Markdown file')}
            onClick={() => void exportShown()}
          >
            <Download size={13} /> {exporting ? tx('Exporting…') : tx('Export…')}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-10">
        {items === null ? (
          <div className="flex justify-center pt-16">
            <Spinner className="size-5" />
          </div>
        ) : grouped.length === 0 ? (
          <EmptyState icon={<Highlighter />} title={filtered ? tx('No highlights match') : tx('No highlights yet')}>
            {filtered
              ? tx('Try a different search or clear the filters.')
              : tx('Select text while reading a PDF or EPUB book and pick a color. Your highlights and their notes will be collected here.')}
          </EmptyState>
        ) : (
          <div className="mx-auto max-w-[860px] space-y-2.5 pt-1">
            {grouped.map((h) => (
              <article data-tour="highlight-item" key={h.id} data-shelf="panel" className="group rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
                <div className="flex gap-3">
                  <span className="w-1 shrink-0 rounded-full" style={{ background: HIGHLIGHT_HEX[h.color] }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <blockquote dir="auto" className="select-text whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-fg">{h.text}</blockquote>
                    {editing === h.id ? (
                      <NoteEditor
                        initial={h.note}
                        placeholder={tx('Annotation for this highlight…')}
                        onSave={(v) => {
                          setEditing(null)
                          if (v !== h.note) void update(h, { note: v })
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    ) : (
                      h.note && <p className="mt-2 select-text whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2 text-[13px] leading-relaxed text-muted"><ShelfNoteText text={h.note} /></p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
                      <DocIcon type={h.docType} size={13} />
                      <span className={cn('max-w-[340px] truncate text-muted', h.docMissing && 'line-through')}>
                        {displayName({ name: h.docName, title: h.docTitle, type: h.docType })}
                      </span>
                      {where(h) && <span>· {where(h)}</span>}
                      <span>· {formatDate(h.createdAt)}</span>
                      <div className="ml-auto flex items-center gap-1 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        {HIGHLIGHT_COLORS.map((c) => (
                          <button
                            key={c}
                            aria-label={tx('Change color to {color}', { color: tx(c) })}
                            onClick={() => void update(h, { color: c })}
                            className={cn('size-3.5 rounded-full', h.color === c && 'ring-2 ring-fg/40 ring-offset-1 ring-offset-[var(--surface)]')}
                            style={{ background: HIGHLIGHT_HEX[c] }}
                          />
                        ))}
                        <Button size="sm" variant="ghost" onClick={() => setEditing(h.id)}>
                          {h.note ? tx('Edit note') : tx('Add note')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openDoc({ id: h.documentId, missing: h.docMissing, name: h.docName }, { highlightId: h.id, page: h.page ?? undefined })}
                        >
                          <ExternalLink size={13} /> {tx('Open')}
                        </Button>
                        <Button size="icon-sm" variant="ghost" aria-label={tx('Copy Shelf link')} title={tx('Copy Shelf link')} onClick={() => void copyHighlightLink(h.id)}>
                          <Link2 size={14} />
                        </Button>
                        <Button size="icon-sm" variant="ghost" className="hover:text-danger" onClick={() => void remove(h)} aria-label={tx('Delete highlight')}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
