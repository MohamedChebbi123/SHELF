import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bookmark as BookmarkIcon,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Highlighter,
  Info,
  Link2,
  ListTree,
  NotebookPen,
  Pencil,
  Plus,
  Trash2,
  X
} from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { copyHighlightLink } from '@/lib/readerLinks'
import { ShelfNoteText } from './ShelfNoteText'
import type { AnnotationTarget, Tab } from '@/stores/tabs'
import { cn, formatDate, timeAgo } from '@/lib/utils'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { EmptyState, Spinner, Tip } from '@/components/ui/misc'
import { DetailsBody } from '@/components/dialogs/DetailsDialog'
import { HIGHLIGHT_COLORS, HIGHLIGHT_HEX, type Bookmark, type DocumentNote, type Highlight, type HighlightColor } from '@shared/types'
import { t as tx } from '@shared/i18n'

export type PanelTab = 'outline' | 'bookmarks' | 'highlights' | 'notes' | 'info'

export function useReaderPanel(intent: Tab['intent']) {
  const [panel, setPanel] = useState<PanelTab | null>(null)
  useEffect(() => {
    if (intent?.annotation) setPanel(intent.annotation.kind === 'note' ? 'notes' : 'highlights')
  }, [intent])
  return [panel, setPanel] as const
}

export interface OutlineEntry {
  title: string
  depth: number
  target: unknown
  page?: number | null
}

interface Props {
  docId: number
  annotationTarget?: AnnotationTarget & { nonce: number }
  tab: PanelTab
  onTab: (t: PanelTab) => void
  onClose: () => void
  outline: OutlineEntry[] | null
  onOutline: (e: OutlineEntry) => void
  bookmarksNonce: number
  onAddBookmark: () => void
  onOpenBookmark: (b: Bookmark) => void
  describeBookmark: (b: Bookmark) => string
  /** Highlights are optional: readers that do not support them omit these. */
  highlights?: Highlight[]
  onOpenHighlight?: (h: Highlight) => void
  onUpdateHighlight?: (id: number, patch: { color?: HighlightColor; note?: string }) => void
  onRemoveHighlight?: (id: number) => void
  describeHighlight?: (h: Highlight) => string
  extraInfo?: ReactNode
}

const TABS: Array<{ id: PanelTab; label: string; icon: ReactNode }> = [
  { id: 'outline', label: 'Contents', icon: <ListTree size={15} /> },
  { id: 'bookmarks', label: 'Bookmarks', icon: <BookmarkIcon size={15} /> },
  { id: 'highlights', label: 'Highlights', icon: <Highlighter size={15} /> },
  { id: 'notes', label: 'Notes', icon: <NotebookPen size={15} /> },
  { id: 'info', label: 'Details', icon: <Info size={15} /> }
]

export function SidePanel(p: Props) {
  const tabs = TABS.filter((t) => t.id !== 'highlights' || p.highlights)
  const title = tx(tabs.find((t) => t.id === p.tab)?.label ?? '')
  return (
    <aside data-shelf="side-panel" className="flex w-[312px] shrink-0 flex-col border-l border-line bg-surface animate-fade-in" aria-label={tx('Reader side panel')}>
      <div className="flex h-10 shrink-0 items-center gap-0.5 border-b border-line px-2" role="tablist">
        {tabs.map((t) => (
          <Tip key={t.id} label={tx(t.label)}>
            <button
              role="tab"
              aria-selected={p.tab === t.id}
              aria-label={tx(t.label)}
              onClick={() => p.onTab(t.id)}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-muted transition-colors hover:bg-hover hover:text-fg',
                p.tab === t.id && 'bg-active text-fg'
              )}
            >
              {t.icon}
              {p.tab === t.id && <span>{tx(t.label)}</span>}
              {t.id === 'highlights' && p.highlights && p.highlights.length > 0 && p.tab !== t.id && (
                <span className="text-2xs tabular-nums text-subtle">{p.highlights.length}</span>
              )}
            </button>
          </Tip>
        ))}
        <div className="flex-1" />
        <button onClick={p.onClose} className="flex size-7 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-fg" aria-label={tx('Close panel')}>
          <X size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel" aria-label={title}>
        {p.tab === 'outline' && <OutlineList outline={p.outline} onSelect={p.onOutline} />}
        {p.tab === 'bookmarks' && (
          <Bookmarks docId={p.docId} nonce={p.bookmarksNonce} onAdd={p.onAddBookmark} onOpen={p.onOpenBookmark} describe={p.describeBookmark} />
        )}
        {p.tab === 'highlights' && p.highlights && (
          <HighlightList
            highlights={p.highlights}
            focus={p.annotationTarget?.kind === 'highlight' ? p.annotationTarget : undefined}
            onOpen={p.onOpenHighlight!}
            onUpdate={p.onUpdateHighlight!}
            onRemove={p.onRemoveHighlight!}
            describe={p.describeHighlight ?? ((h) => (h.page ? tx('Page {page}', { page: h.page }) : ''))}
          />
        )}
        {p.tab === 'notes' && <Notes docId={p.docId} focus={p.annotationTarget?.kind === 'note' ? p.annotationTarget : undefined} />}
        {p.tab === 'info' && (
          <div className="p-4">
            {p.extraInfo}
            <DetailsBody id={p.docId} compact />
          </div>
        )}
      </div>
    </aside>
  )
}

function OutlineList({ outline, onSelect }: { outline: OutlineEntry[] | null; onSelect: (e: OutlineEntry) => void }) {
  if (outline === null)
    return (
      <div className="flex justify-center p-6">
        <Spinner />
      </div>
    )
  if (outline.length === 0)
    return (
      <div className="h-64">
        <EmptyState icon={<ChevronRight />} title={tx('No table of contents')}>
          {tx('This document has no outline or headings.')}
        </EmptyState>
      </div>
    )
  return (
    <div className="py-2">
      {outline.map((e, i) => (
        <button
          key={i}
          onClick={() => onSelect(e)}
          style={{ paddingLeft: 12 + e.depth * 14 }}
          className={cn(
            'flex w-full items-baseline gap-2 py-1 pr-3 text-left text-[12.5px] leading-snug hover:bg-hover',
            e.depth === 0 ? 'font-medium text-fg' : 'text-muted hover:text-fg'
          )}
        >
          <span className="min-w-0 flex-1">{e.title}</span>
          {e.page ? <span className="shrink-0 text-2xs tabular-nums text-subtle">{e.page}</span> : null}
        </button>
      ))}
    </div>
  )
}

function Bookmarks({
  docId,
  nonce,
  onAdd,
  onOpen,
  describe
}: {
  docId: number
  nonce: number
  onAdd: () => void
  onOpen: (b: Bookmark) => void
  describe: (b: Bookmark) => string
}) {
  const [list, setList] = useState<Bookmark[] | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const load = useCallback(() => {
    void api('bookmarks:list', docId)
      .then(setList)
      .catch((e) => toast.error(errorMessage(e)))
  }, [docId])
  useEffect(load, [load, nonce])

  if (!list)
    return (
      <div className="flex justify-center p-6">
        <Spinner />
      </div>
    )
  return (
    <div className="p-2">
      <Button variant="ghost" size="sm" className="mb-1 w-full justify-start" onClick={onAdd}>
        <Plus size={14} /> {tx('Bookmark current position')}
      </Button>
      {list.length === 0 && <p className="px-2 py-6 text-center text-[12.5px] text-subtle">{tx('No bookmarks yet.')}</p>}
      {list.map((b) => (
        <div key={b.id} className="group flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-hover">
          <BookmarkIcon size={14} className="mt-0.5 shrink-0 text-accent" />
          {editing === b.id ? (
            <RenameField
              initial={b.label}
              onDone={(label) => {
                setEditing(null)
                if (label !== null && label !== b.label)
                  void api('bookmarks:rename', b.id, label)
                    .then(load)
                    .catch((e) => toast.error(errorMessage(e)))
              }}
            />
          ) : (
            <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(b)}>
              <p className="truncate text-[12.5px] text-fg">{b.label || describe(b)}</p>
              <p className="text-2xs text-subtle">
                {describe(b)} · {timeAgo(b.createdAt)}
              </p>
            </button>
          )}
          {editing !== b.id && (
            <div className="flex shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
              <button onClick={() => setEditing(b.id)} className="flex size-6 items-center justify-center rounded text-subtle hover:text-fg" aria-label={tx('Rename bookmark')}>
                <Pencil size={12} />
              </button>
              <button
                onClick={() =>
                  void api('bookmarks:remove', b.id)
                    .then(load)
                    .catch((e) => toast.error(errorMessage(e)))
                }
                className="flex size-6 items-center justify-center rounded text-subtle hover:text-danger"
                aria-label={tx('Delete bookmark')}
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

type AnnotationFocus = { id: number; nonce: number }

function useAnnotationScroll(focus?: AnnotationFocus) {
  const nonce = focus?.nonce
  return useCallback((node: HTMLDivElement | null) => {
    if (node && nonce !== undefined) node.scrollIntoView({ block: 'nearest' })
  }, [nonce])
}

function HighlightList({
  highlights,
  focus,
  onOpen,
  onUpdate,
  onRemove,
  describe
}: {
  highlights: Highlight[]
  focus?: AnnotationFocus
  onOpen: (h: Highlight) => void
  onUpdate: (id: number, patch: { color?: HighlightColor; note?: string }) => void
  onRemove: (id: number) => void
  describe: (h: Highlight) => string
}) {
  const [cursor, setCursor] = useState(-1)
  const [editing, setEditing] = useState<number | null>(null)
  const [filter, setFilter] = useState<HighlightColor | null>(null)
  const shown = filter ? highlights.filter((h) => h.color === filter || h.id === focus?.id) : highlights
  const scrollToTarget = useAnnotationScroll(focus)

  const go = (dir: 1 | -1): void => {
    if (!shown.length) return
    const next = cursor === -1 ? (dir === 1 ? 0 : shown.length - 1) : (cursor + dir + shown.length) % shown.length
    setCursor(next)
    onOpen(shown[next])
  }

  if (!highlights.length)
    return (
      <div className="h-72">
        <EmptyState icon={<Highlighter />} title={tx('No highlights yet')}>
          {tx('Select text in the document, then pick a color to highlight it.')}
        </EmptyState>
      </div>
    )
  return (
    <div className="p-2">
      <div className="mb-1 flex items-center gap-1 px-1">
        {HIGHLIGHT_COLORS.map((c) => (
          <button
            key={c}
            onClick={() => setFilter(filter === c ? null : c)}
            aria-label={tx('Show {color} highlights', { color: tx(c) })}
            aria-pressed={filter === c}
            className={cn('size-4 rounded-full ring-offset-2 ring-offset-[var(--surface)]', filter === c && 'ring-2 ring-fg/50')}
            style={{ background: HIGHLIGHT_HEX[c] }}
          />
        ))}
        <span className="ml-1 text-2xs text-subtle">{shown.length}</span>
        <div className="flex-1" />
        <Tip label={tx('Previous highlight')}>
          <button onClick={() => go(-1)} className="flex size-6 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg" aria-label={tx('Previous highlight')}>
            <ChevronUp size={14} />
          </button>
        </Tip>
        <Tip label={tx('Next highlight')}>
          <button onClick={() => go(1)} className="flex size-6 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg" aria-label={tx('Next highlight')}>
            <ChevronDown size={14} />
          </button>
        </Tip>
      </div>
      {shown.map((h, i) => (
        <div key={h.id} ref={h.id === focus?.id ? scrollToTarget : undefined} aria-current={h.id === focus?.id || undefined}
          className={cn('group rounded-md px-2 py-2 hover:bg-hover', i === cursor && 'bg-hover', h.id === focus?.id && 'bg-accent-soft ring-1 ring-inset ring-accent/40')}>
          <button
            className="flex w-full gap-2 text-left"
            onClick={() => {
              setCursor(i)
              onOpen(h)
            }}
          >
            <span className="mt-0.5 w-[3px] shrink-0 self-stretch rounded-full" style={{ background: HIGHLIGHT_HEX[h.color] }} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-4 select-text text-[12.5px] leading-snug text-fg">{h.text}</span>
              {h.note && editing !== h.id && <span className="mt-1 block whitespace-pre-wrap text-xs italic text-muted">{h.note}</span>}
              <span className="mt-1 block text-2xs text-subtle">
                {describe(h)} · {formatDate(h.createdAt)}
              </span>
            </span>
          </button>
          {editing === h.id ? (
            <NoteEditor
              initial={h.note}
              placeholder={tx('Annotation for this highlight…')}
              onSave={(v) => {
                setEditing(null)
                if (v !== h.note) onUpdate(h.id, { note: v })
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <div className="mt-1 flex items-center gap-1 pl-[11px] opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c}
                  aria-label={tx('Change color to {color}', { color: tx(c) })}
                  onClick={() => onUpdate(h.id, { color: c })}
                  className={cn('size-3 rounded-full', h.color === c && 'ring-2 ring-fg/40 ring-offset-1 ring-offset-[var(--surface)]')}
                  style={{ background: HIGHLIGHT_HEX[c] }}
                />
              ))}
              <div className="flex-1" />
              <button onClick={() => setEditing(h.id)} className="rounded px-1.5 text-2xs text-muted hover:text-fg">
                {h.note ? tx('Edit note') : tx('Add note')}
              </button>
              <button onClick={() => void copyHighlightLink(h.id)} className="flex size-5 items-center justify-center rounded text-subtle hover:text-fg" aria-label={tx('Copy Shelf link')} title={tx('Copy Shelf link')}>
                <Link2 size={12} />
              </button>
              <button onClick={() => onRemove(h.id)} className="flex size-5 items-center justify-center rounded text-subtle hover:text-danger" aria-label={tx('Delete highlight')}>
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function Notes({ docId, focus }: { docId: number; focus?: AnnotationFocus }) {
  const [notes, setNotes] = useState<DocumentNote[] | null>(null)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const load = useCallback(() => {
    void api('notes:list', docId)
      .then(setNotes)
      .catch((e) => toast.error(errorMessage(e)))
  }, [docId])
  useEffect(load, [load])
  useEffect(() => window.shelf.on('library:changed', ({ scope }) => {
    if (scope.includes('notes')) load()
  }), [load])
  const scrollToTarget = useAnnotationScroll(focus)

  const add = async (): Promise<void> => {
    if (!draft.trim()) return
    try {
      await api('notes:add', docId, draft.trim())
      setDraft('')
      load()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="p-3">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            void add()
          }
        }}
        placeholder={tx('Write a note about this document…')}
        rows={3}
        aria-label={tx('New note')}
        className="w-full resize-y rounded-md border border-line bg-bg p-2 text-[12.5px] leading-snug text-fg outline-none placeholder:text-subtle focus:border-accent/60"
      />
      <div className="mt-1 flex items-center justify-between">
        <span className="text-2xs text-subtle">{tx('Ctrl+Enter to save')}</span>
        <Button size="sm" variant="primary" disabled={!draft.trim()} onClick={() => void add()}>
          {tx('Add note')}
        </Button>
      </div>
      <div className="mt-3 space-y-2">
        {notes === null && <Spinner />}
        {notes?.length === 0 && <p className="py-4 text-center text-[12.5px] text-subtle">{tx('No notes for this document yet.')}</p>}
        {notes?.map((n) => (
          <div key={n.id} ref={n.id === focus?.id ? scrollToTarget : undefined} aria-current={n.id === focus?.id || undefined}
            className={cn('group rounded-md border border-line bg-bg/60 p-2.5', n.id === focus?.id && 'border-accent/60 bg-accent-soft')}>
            {editing === n.id ? (
              <NoteEditor
                initial={n.body}
                placeholder={tx('Note')}
                onSave={(v) => {
                  setEditing(null)
                  if (v && v !== n.body)
                    void api('notes:update', n.id, v)
                      .then(load)
                      .catch((e) => toast.error(errorMessage(e)))
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <p className="select-text whitespace-pre-wrap text-[12.5px] leading-relaxed text-fg"><ShelfNoteText text={n.body} /></p>
            )}
            <div className="mt-1.5 flex items-center gap-1 text-2xs text-subtle">
              <span>{n.updatedAt !== n.createdAt ? tx('Edited {when}', { when: timeAgo(n.updatedAt) }) : timeAgo(n.createdAt)}</span>
              <div className="flex-1" />
              {editing !== n.id && (
                <span className="flex opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  <button onClick={() => setEditing(n.id)} className="flex size-5 items-center justify-center rounded hover:text-fg" aria-label={tx('Edit note')}>
                    <Pencil size={11} />
                  </button>
                  <button
                    onClick={() =>
                      useUi.getState().askConfirm({
                        title: tx('Delete this note?'),
                        message: tx('The note will be permanently removed.'),
                        confirmLabel: tx('Delete'),
                        danger: true,
                        onConfirm: async () => {
                          await api('notes:remove', n.id)
                          load()
                        }
                      })
                    }
                    className="flex size-5 items-center justify-center rounded hover:text-danger"
                    aria-label={tx('Delete note')}
                  >
                    <Trash2 size={11} />
                  </button>
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function NoteEditor({ initial, placeholder, onSave, onCancel }: { initial: string; placeholder: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial)
  return (
    <div className="mt-1.5">
      <textarea
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            onSave(v.trim())
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          }
        }}
        placeholder={placeholder}
        rows={3}
        className="w-full resize-y rounded-md border border-accent/50 bg-surface p-2 text-[12.5px] leading-snug text-fg outline-none placeholder:text-subtle"
      />
      <div className="mt-1 flex justify-end gap-1">
        <button onClick={onCancel} className="rounded px-2 py-0.5 text-xs text-muted hover:text-fg">
          {tx('Cancel')}
        </button>
        <button onClick={() => onSave(v.trim())} className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-fg hover:bg-accent-strong">
          {tx('Save')}
        </button>
      </div>
    </div>
  )
}

function RenameField({ initial, onDone }: { initial: string; onDone: (v: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])
  return (
    <input
      ref={ref}
      autoFocus
      defaultValue={initial}
      maxLength={200}
      onBlur={(e) => onDone(e.currentTarget.value.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(e.currentTarget.value.trim())
        if (e.key === 'Escape') onDone(null)
      }}
      className="h-6 min-w-0 flex-1 rounded border border-accent/60 bg-surface px-1.5 text-[12.5px] text-fg outline-none"
    />
  )
}
