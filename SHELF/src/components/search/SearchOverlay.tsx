import { Fragment, useEffect, useRef, useState } from 'react'
import { Dialog as D } from 'radix-ui'
import { Clock, CornerDownLeft, FileSearch, Folder, Search, Tag as TagIcon, X } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openDoc } from '@/lib/actions'
import { cn, displayName, plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useUi } from '@/stores/ui'
import { Dropdown, DropdownCheck, DropdownContent, DropdownLabel, DropdownTrigger } from '@/components/ui/menu'
import { Kbd, Spinner } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { DOC_TYPES, DOC_TYPE_LABEL, type DocType, type SearchHit } from '@shared/types'
import { t as tx } from '@shared/i18n'

function matchLocation(type: DocType, n: number): string {
  if (type === 'epub') return tx('ch. {n}', { n })
  if (type === 'pptx') return tx('slide {n}', { n })
  if (type === 'xlsx') return tx('sheet {n}', { n })
  return tx('p. {n}', { n })
}

/** Renders an FTS snippet, turning \u0002…\u0003 markers into highlighted spans (no HTML injection). */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0002[^\u0003]*\u0003)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('\u0002') ? (
          <mark key={i} className="rounded-sm bg-accent-soft px-0.5 text-fg">
            {p.slice(1, -1)}
          </mark>
        ) : (
          <Fragment key={i}>{p.replace(/\s+/g, ' ')}</Fragment>
        )
      )}
    </>
  )
}

export function SearchOverlay() {
  const { open, query: initial, restore } = useUi((s) => s.search)
  const close = useUi((s) => s.closeSearch)
  return (
    <D.Root open={open} onOpenChange={(o) => !o && close()}>
      <D.Portal>
        <D.Overlay data-shelf="overlay" className="fixed inset-0 z-50 bg-black/40 animate-fade-in" />
        <D.Content
          data-shelf="palette"
          aria-describedby={undefined}
          className="fixed left-1/2 top-[9%] z-50 flex max-h-[78vh] w-[720px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line-strong bg-elevated shadow-pop animate-pop-in outline-none"
        >
          <D.Title className="sr-only">{tx('Search documents')}</D.Title>
          {open && <SearchBody initial={initial} restore={restore} onClose={close} />}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

function SearchBody({ initial, restore, onClose }: { initial: string; restore: boolean; onClose: () => void }) {
  const folders = useApp((s) => s.folders)
  const tags = useApp((s) => s.tags)
  const recent = useApp((s) => s.settings.recentSearches)
  // Reopening after a result was opened brings back the same query, filters and selected result.
  const last = restore ? useUi.getState().lastSearch : null
  const [q, setQ] = useState(initial)
  const [types, setTypes] = useState<DocType[]>(last?.types ?? [])
  const [folderId, setFolderId] = useState<number | null>(last?.folderId ?? null)
  const [tagIds, setTagIds] = useState<number[]>(last?.tagIds ?? [])
  const restoreActive = useRef<number | null>(last?.active ?? null)
  const [hits, setHits] = useState<SearchHit[]>([])
  const [took, setTook] = useState<number | null>(null)
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const query = q.trim()
    if (!query) {
      setHits([])
      setTook(null)
      setSuggestion(null)
      return
    }
    let alive = true
    setBusy(true)
    const t = setTimeout(async () => {
      try {
        const res = await api('search:query', { q: query, types, folderId, tagIds, limit: 80 })
        if (!alive) return
        setHits(res.hits)
        setTook(res.tookMs)
        setSuggestion(res.suggestion ?? null)
        // First results after reopening: select the result that was opened last time.
        setActive(restoreActive.current !== null ? Math.min(restoreActive.current, Math.max(0, res.hits.length - 1)) : 0)
        restoreActive.current = null
      } catch (e) {
        if (alive) useUi.getState().toast('error', tx('Search failed: {error}', { error: errorMessage(e) }))
      } finally {
        if (alive) setBusy(false)
      }
    }, 170)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q, types, folderId, tagIds])

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = (hit: SearchHit, newTab = false): void => {
    const query = q.trim()
    const next = [query, ...recent.filter((r) => r.toLowerCase() !== query.toLowerCase())].slice(0, 8)
    void useApp.getState().updateSettings({ recentSearches: next })
    const prev = useUi.getState().lastSearch
    const sameSearch = prev?.q === query
    useUi.getState().setLastSearch({
      q: query,
      types,
      folderId,
      tagIds,
      active: Math.max(0, hits.indexOf(hit)),
      docIds: [...new Set([...(sameSearch ? prev.docIds : []), hit.document.id])]
    })
    onClose()
    // In the reader, look for the exact phrase, or else the first term the index actually matched.
    const run = hit.snippet ? /\u0002[^\u0003]+\u0003(?:\s+\u0002[^\u0003]+\u0003)*/.exec(hit.snippet)?.[0] : undefined
    const matched = run?.replace(/[\u0002\u0003]/g, '')
    const contentQuery = hit.snippet ? (/^".+"$/.test(query) ? query.slice(1, -1) : matched ?? query.split(/\s+/)[0]) : undefined
    openDoc(hit.document, { newTab, search: contentQuery, page: hit.page ?? undefined })
  }

  const toggleType = (t: DocType): void => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        {busy ? <Spinner className="size-[18px]" /> : <Search size={18} className="text-subtle" />}
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(hits.length - 1, a + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if (e.key === 'Enter' && hits[active]) {
              e.preventDefault()
              choose(hits[active], e.ctrlKey)
            }
          }}
          placeholder={tx('Search names and contents of all documents…')}
          spellCheck={false}
          className="h-full flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-subtle"
        />
        {q && (
          <button onClick={() => setQ('')} className="text-subtle hover:text-fg" aria-label={tx('Clear')}>
            <X size={16} />
          </button>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
        {DOC_TYPES.map((t) => (
          <button
            key={t}
            onClick={() => toggleType(t)}
            className={cn(
              'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
              types.includes(t) ? 'border-accent/60 bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg'
            )}
          >
            <DocIcon type={t} size={12} /> {tx(DOC_TYPE_LABEL[t])}
          </button>
        ))}
        <div className="mx-1 h-4 w-px bg-line-strong" />
        <Dropdown>
          <DropdownTrigger asChild>
            <button className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs', folderId ? 'border-accent/60 bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg')}>
              <Folder size={12} /> {folderId ? folders.find((f) => f.id === folderId)?.name : tx('All folders')}
            </button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownCheck checked={folderId === null} onCheckedChange={() => setFolderId(null)}>
              {tx('All folders')}
            </DropdownCheck>
            {folders.map((f) => (
              <DropdownCheck key={f.id} checked={folderId === f.id} onCheckedChange={(v) => setFolderId(v ? f.id : null)}>
                {f.name}
              </DropdownCheck>
            ))}
          </DropdownContent>
        </Dropdown>
        {tags.length > 0 && (
          <Dropdown>
            <DropdownTrigger asChild>
              <button className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs', tagIds.length ? 'border-accent/60 bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg')}>
                <TagIcon size={12} /> {tagIds.length ? plural(tagIds.length, 'tag') : tx('Any tag')}
              </button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>{tx('Documents with all of')}</DropdownLabel>
              {tags.map((t) => (
                <DropdownCheck key={t.id} checked={tagIds.includes(t.id)} onCheckedChange={(v) => setTagIds(v ? [...tagIds, t.id] : tagIds.filter((x) => x !== t.id))}>
                  {t.name}
                </DropdownCheck>
              ))}
            </DropdownContent>
          </Dropdown>
        )}
        <div className="flex-1" />
        {took !== null && q.trim() && (
          <span className="text-2xs text-subtle">
            {plural(hits.length, 'result')} · {took} ms
          </span>
        )}
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {!q.trim() ? (
          <div className="p-3">
            {recent.length > 0 && (
              <>
                <p className="mb-1.5 px-1 text-2xs font-semibold uppercase tracking-wider text-subtle">{tx('Recent searches')}</p>
                {recent.map((r) => (
                  <button key={r} onClick={() => setQ(r)} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-muted hover:bg-hover hover:text-fg">
                    <Clock size={14} className="text-subtle" /> {r}
                  </button>
                ))}
              </>
            )}
            <p className={cn('px-1 text-[12.5px] leading-relaxed text-subtle', recent.length > 0 && 'mt-4')}>
              {tx('Search looks inside PDFs, Word, text and Markdown files — not just file names. Use quotes for an exact phrase, e.g.')}{' '}
              <span className="text-muted">{tx('"container networking"')}</span>. {tx('Accents and capitalization are ignored.')}{' '}
              {tx('Plural and feminine forms are found too (cheval finds chevaux), except inside quotes.')}{' '}
              {tx('Narrow results with author:hugo, year:1850-1870 or lang:fr.')}
            </p>
          </div>
        ) : hits.length === 0 && !busy ? (
          <div className="flex flex-col items-center py-14 text-center">
            <FileSearch size={22} className="text-subtle" />
            <p className="mt-3 text-[13px] text-fg">{tx('No documents found for “{query}”', { query: q.trim() })}</p>
            {suggestion && (
              <p className="mt-2 text-[13px] text-muted">
                {tx('Did you mean {query}?')
                  .split(/(\{query\})/)
                  .map((part, i) =>
                    part === '{query}' ? (
                      <button key={i} onClick={() => setQ(suggestion)} className="font-medium text-accent underline-offset-2 hover:underline">
                        {suggestion}
                      </button>
                    ) : (
                      <Fragment key={i}>{part}</Fragment>
                    )
                  )}
              </p>
            )}
            <p className="mt-1 text-xs text-subtle">{tx('Scanned PDFs without a text layer can’t be searched.')}</p>
          </div>
        ) : (
          hits.map((h, i) => (
            <button
              key={h.document.id}
              data-idx={i}
              onMouseMove={() => setActive(i)}
              onClick={(e) => choose(h, e.ctrlKey)}
              className={cn('flex w-full gap-3 rounded-lg px-3 py-2.5 text-left', i === active && 'bg-hover')}
            >
              <DocIcon type={h.document.type} size={18} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className={cn('truncate text-[13.5px] font-medium', h.document.missing ? 'text-subtle line-through' : 'text-fg')}>{displayName(h.document)}</span>
                  {h.nameMatch && <span className="shrink-0 rounded bg-surface-3 px-1 text-[10px] font-medium text-muted">{tx('name')}</span>}
                  {h.ocr && (
                    <span className="shrink-0 rounded bg-accent-soft px-1 text-[10px] font-medium text-accent" title={tx('Found in text recognized with OCR')}>
                      {tx('OCR')}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-2xs text-subtle">
                    {h.page ? matchLocation(h.document.type, h.page) : ''}
                    {h.matchCount > 1 ? ` · ${plural(h.matchCount, h.document.type === 'pdf' ? 'page' : 'match', h.document.type === 'pdf' ? 'pages' : 'matches')}` : ''}
                  </span>
                </div>
                <p className="truncate text-2xs text-subtle">{[h.document.folderName, h.document.relDir.replaceAll('/', ' › ')].filter(Boolean).join(' › ') || h.document.path}</p>
                {h.snippet && (
                  <p dir="auto" className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">
                    <Snippet text={h.snippet} />
                  </p>
                )}
              </div>
              {i === active && <CornerDownLeft size={14} className="mt-1 shrink-0 text-subtle" />}
            </button>
          ))
        )}
      </div>
      <div className="flex h-9 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line px-4 text-2xs text-subtle">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> {tx('navigate')}
        </span>
        <span>
          <Kbd>{tx('Enter')}</Kbd> {tx('open')}
        </span>
        <span>
          <Kbd>{tx('Ctrl Enter')}</Kbd> {tx('new tab')}
        </span>
        <span>
          <Kbd>{tx('Esc')}</Kbd> {tx('close')}
        </span>
        <span>
          <Kbd>{tx('Ctrl Shift F')}</Kbd> {tx('back to these results')}
        </span>
        <span className="ml-auto min-w-0 truncate">{tx('On this computer only.')}</span>
      </div>
    </>
  )
}
