import { Fragment, useEffect, useRef, useState } from 'react'
import { Dialog as D } from 'radix-ui'
import { ChevronDown, ChevronRight, CircleHelp, Clock, CornerDownLeft, FileSearch, Folder, Link2, Search, Tag as TagIcon, X } from 'lucide-react'
import { PageTour } from '@/components/help/PageTour'
import { searchTour } from '@/components/help/pageTours'
import { api, errorMessage } from '@/lib/api'
import { openDoc } from '@/lib/actions'
import { copyPassageLink } from '@/lib/readerLinks'
import { Button } from '@/components/ui/button'
import { cn, displayName, plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useUi } from '@/stores/ui'
import { Dropdown, DropdownCheck, DropdownContent, DropdownLabel, DropdownTrigger } from '@/components/ui/menu'
import { Kbd, Spinner } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { DOC_TYPES, DOC_TYPE_LABEL, type AnnotationSearchHit, type DocType, type SearchHit, type SearchPassage, type SearchResponse, type SearchScope } from '@shared/types'
import { t as tx } from '@shared/i18n'

const EMPTY_HITS: SearchHit[] = []
const EMPTY_ANNOTATIONS: AnnotationSearchHit[] = []
const SCOPES: Record<SearchScope, string> = { documents: 'Documents', annotations: 'Notes & highlights', all: 'All' }
const annotationKey = (hit: AnnotationSearchHit): string => `${hit.kind}:${hit.id}`

function matchLocation(type: DocType, n: number): string {
  if (type === 'epub') return tx('ch. {n}', { n })
  if (type === 'pptx') return tx('slide {n}', { n })
  if (type === 'xlsx') return tx('sheet {n}', { n })
  if (type !== 'pdf' && type !== 'image' && type !== 'cbz') return tx('Text match')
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
  const [showTips, setShowTips] = useState(false)
  const folders = useApp((s) => s.folders)
  const tags = useApp((s) => s.tags)
  const recent = useApp((s) => s.settings.recentSearches)
  // Reopening after a result was opened brings back the same query, filters and selected result.
  const last = restore ? useUi.getState().lastSearch : null
  const [q, setQ] = useState(initial)
  const [types, setTypes] = useState<DocType[]>(last?.types ?? [])
  const [folderId, setFolderId] = useState<number | null>(last?.folderId ?? null)
  const [tagIds, setTagIds] = useState<number[]>(last?.tagIds ?? [])
  const [scope, setScope] = useState<SearchScope>(last?.scope ?? 'documents')
  const [annotationRevision, setAnnotationRevision] = useState(0)
  const restoreActive = useRef<number | null>(last?.active ?? null)
  const restoreKey = useRef(last?.activeKey)
  const queryKey = JSON.stringify([q.trim(), types, folderId, tagIds, scope])
  const [result, setResult] = useState<(SearchResponse & { key: string }) | null>(null)
  const hits = result?.key === queryKey ? result.hits : EMPTY_HITS
  const annotations = result?.key === queryKey ? result.annotations ?? EMPTY_ANNOTATIONS : EMPTY_ANNOTATIONS
  const total = hits.length + annotations.length
  const [took, setTook] = useState<number | null>(null)
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState(last?.expandedDocId ?? null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scope === 'documents') return
    return window.shelf.on('library:changed', ({ scope: changes }) => {
      if (changes.some((change) => change === 'notes' || change === 'highlights' || change === 'documents')) setAnnotationRevision((revision) => revision + 1)
    })
  }, [scope])

  useEffect(() => {
    const query = q.trim()
    if (!query) {
      setResult(null)
      setTook(null)
      setSuggestion(null)
      setBusy(false)
      return
    }
    let alive = true
    setBusy(true)
    const t = setTimeout(async () => {
      try {
        const res = await api('search:query', { q: query, types, folderId, tagIds, scope, limit: 80 })
        if (!alive) return
        setResult({ ...res, key: queryKey })
        setTook(res.tookMs)
        setSuggestion(res.annotations?.length ? null : res.suggestion ?? null)
        // First results after reopening: select the result that was opened last time.
        const keys = [...res.hits.map((hit) => `document:${hit.document.id}`), ...(res.annotations ?? []).map(annotationKey)]
        const exact = restoreKey.current ? keys.indexOf(restoreKey.current) : -1
        setActive(exact >= 0 ? exact : Math.min(restoreActive.current ?? 0, Math.max(0, keys.length - 1)))
        restoreActive.current = null
        restoreKey.current = undefined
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
  }, [q, types, folderId, tagIds, queryKey, scope, annotationRevision])

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active, hits, annotations])

  const remember = (documentId: number, index: number, key: string): void => {
    const query = q.trim()
    const next = [query, ...recent.filter((r) => r.toLowerCase() !== query.toLowerCase())].slice(0, 8)
    void useApp.getState().updateSettings({ recentSearches: next })
    const prev = useUi.getState().lastSearch
    const sameSearch = prev && JSON.stringify([prev.q, prev.types, prev.folderId, prev.tagIds, prev.scope ?? 'documents']) === queryKey
    useUi.getState().setLastSearch({
      q: query,
      types,
      folderId,
      tagIds,
      scope,
      active: index,
      activeKey: key,
      expandedDocId: expanded,
      docIds: [...new Set([...(sameSearch ? prev.docIds : []), documentId])]
    })
    onClose()
  }

  const choose = (hit: SearchHit, newTab = false, passage?: SearchPassage): void => {
    const query = q.trim()
    remember(hit.document.id, Math.max(0, hits.indexOf(hit)), `document:${hit.document.id}`)
    // In the reader, look for the exact phrase, or else the first term the index actually matched.
    const run = hit.snippet ? /\u0002[^\u0003]+\u0003(?:\s+\u0002[^\u0003]+\u0003)*/.exec(hit.snippet)?.[0] : undefined
    const matched = run?.replace(/[\u0002\u0003]/g, '')
    const contentQuery = hit.snippet ? (/^".+"$/.test(query) ? query.slice(1, -1) : matched ?? query.split(/\s+/)[0]) : undefined
    openDoc(hit.document, { newTab, search: contentQuery, page: hit.page ?? undefined, passage })
  }

  const chooseAnnotation = (hit: AnnotationSearchHit, newTab = false): void => {
    remember(hit.document.id, hits.length + annotations.indexOf(hit), annotationKey(hit))
    openDoc(hit.document, {
      newTab,
      page: hit.page ?? undefined,
      highlightId: hit.kind === 'highlight' ? hit.id : undefined,
      annotation: hit.kind === 'note' || hit.commentSnippet ? { kind: hit.kind, id: hit.id } : undefined
    })
  }

  const toggleType = (t: DocType): void => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        {busy ? <Spinner className="size-[18px]" /> : <Search size={18} className="text-subtle" />}
        <input
          data-tour="search-query"
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setExpanded(null) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.max(0, Math.min(total - 1, a + 1)))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if (e.key === 'Enter' && active < total) {
              e.preventDefault()
              if (hits[active]) choose(hits[active], e.ctrlKey)
              else chooseAnnotation(annotations[active - hits.length], e.ctrlKey)
            }
          }}
          placeholder={scope === 'annotations' ? tx('Search notes and highlights…') : scope === 'all'
            ? tx('Search documents, notes, and highlights…') : tx('Search names and contents of all documents…')}
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-subtle"
        />
        {q && (
          <button onClick={() => setQ('')} className="text-subtle hover:text-fg" aria-label={tx('Clear')}>
            <X size={16} />
          </button>
        )}
        <button type="button" onClick={() => setShowTips(true)} aria-haspopup="dialog"
          aria-label={tx('Search tips')} title={tx('Search tips')}
          className="shrink-0 rounded-md p-1.5 text-muted hover:bg-hover hover:text-fg">
          <CircleHelp size={16} />
        </button>
      </div>
      <div className="flex shrink-0 gap-1 border-b border-line px-4 py-2">
        {(Object.keys(SCOPES) as SearchScope[]).map((value) => (
          <Button key={value} size="sm" variant="ghost" active={scope === value} aria-pressed={scope === value}
            onClick={() => { setScope(value); setActive(0) }}>{tx(SCOPES[value])}</Button>
        ))}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
        {DOC_TYPES.map((t) => (
          <button
            key={t}
            data-tour="search-types"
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
            <button data-tour="search-folder" className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs', folderId ? 'border-accent/60 bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg')}>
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
              <button data-tour="search-tags" className={cn('inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs', tagIds.length ? 'border-accent/60 bg-accent-soft text-fg' : 'border-line text-muted hover:text-fg')}>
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
        {took !== null && result?.key === queryKey && q.trim() && (
          <span className="text-2xs text-subtle">
            {plural(total, 'result')} · {took} ms
          </span>
        )}
      </div>

      {showTips && <PageTour steps={searchTour} onClose={() => setShowTips(false)} />}
      <div ref={listRef} data-tour="search-results" className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {!q.trim() ? (
          <div className="p-3">
            {recent.length > 0 && (
              <>
                <p className="mb-1.5 px-1 text-2xs font-semibold uppercase tracking-wider text-subtle">{tx('Recent searches')}</p>
                {recent.map((r) => (
                  <button key={r} data-tour="search-recent" onClick={() => setQ(r)} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-muted hover:bg-hover hover:text-fg">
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
        ) : total === 0 && !busy ? (
          <div className="flex flex-col items-center py-14 text-center">
            <FileSearch size={22} className="text-subtle" />
            <p className="mt-3 text-[13px] text-fg">{scope === 'annotations' ? tx('No matching notes or highlights') : scope === 'all'
              ? tx('No results') : tx('No documents found for “{query}”', { query: q.trim() })}</p>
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
            {scope !== 'annotations' && <p className="mt-1 text-xs text-subtle">{tx('Scanned PDFs without a text layer can’t be searched.')}</p>}
          </div>
        ) : (
          <>
          {scope === 'all' && hits.length > 0 && <ResultHeading label={SCOPES.documents} />}
          {hits.map((h, i) => (
            <div key={h.document.id} data-idx={i}>
              <button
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
              {h.snippet && !h.document.missing && (
                <div className="mb-2 ml-9 mr-2">
                  <Button variant="ghost" size="sm" data-tour="search-passages" aria-expanded={expanded === h.document.id}
                    aria-controls={expanded === h.document.id ? `passages-${h.document.id}` : undefined}
                    onClick={() => setExpanded(expanded === h.document.id ? null : h.document.id)}>
                    {expanded === h.document.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {tx('Matching passages')}
                  </Button>
                  {expanded === h.document.id && (
                    <Passages key={`${h.document.id}:${q.trim()}`} hit={h} query={q.trim()} onOpen={(passage, newTab) => choose(h, newTab, passage)} />
                  )}
                </div>
              )}
            </div>
          ))}
          {annotations.map((hit, i) => {
            const index = hits.length + i
            return (
              <Fragment key={annotationKey(hit)}>
                {annotations[i - 1]?.kind !== hit.kind && <ResultHeading label={hit.kind === 'note' ? 'Notes' : 'Highlights'} />}
                <button data-idx={index} type="button" onMouseMove={() => setActive(index)} onClick={(event) => chooseAnnotation(hit, event.ctrlKey)}
                  className={cn('flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left', index === active && 'bg-hover')}>
                  <DocIcon type={hit.document.type} size={18} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={cn('min-w-0 truncate text-[13.5px] font-medium text-fg', hit.document.missing && 'line-through')}>{displayName(hit.document)}</span>
                      <span className="shrink-0 rounded bg-surface-3 px-1.5 text-xs text-muted">
                        {tx(hit.kind === 'note' ? 'Note' : hit.commentSnippet && !hit.snippet ? 'Highlight comment' : 'Highlight')}
                      </span>
                      {hit.page && <span className="ml-auto shrink-0 text-2xs text-subtle">{matchLocation(hit.document.type, hit.page)}</span>}
                    </span>
                    {hit.snippet && <span dir="auto" className="mt-1 line-clamp-2 text-[12.5px] text-muted"><Snippet text={hit.snippet} /></span>}
                    {hit.commentSnippet && <span dir="auto" className="mt-1 line-clamp-2 text-[12.5px] text-muted">
                      {hit.snippet && <span className="mr-1 font-medium">{tx('Highlight comment')}</span>}
                      <Snippet text={hit.commentSnippet} />
                    </span>}
                  </span>
                  {index === active && <CornerDownLeft size={14} className="mt-1 shrink-0 text-subtle" />}
                </button>
              </Fragment>
            )
          })}
          </>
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

function ResultHeading({ label }: { label: string }) {
  return <h2 className="px-3 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wide text-subtle">{tx(label)}</h2>
}

function Passages({ hit, query, onOpen }: { hit: SearchHit; query: string; onOpen: (passage: SearchPassage, newTab: boolean) => void }) {
  const documentId = hit.document.id
  const [passages, setPassages] = useState<SearchPassage[]>([])
  const [offset, setOffset] = useState<number | null>(0)
  const [requested, setRequested] = useState(0)
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    let alive = true
    setBusy(true)
    setError(false)
    void api('search:passages', documentId, query, requested).then((result) => {
      if (!alive) return
      setPassages((items) => [...items.slice(0, requested), ...result.passages])
      setOffset(result.nextOffset)
    }).catch(() => {
      if (alive) setError(true)
    }).finally(() => {
      if (alive) setBusy(false)
    })
    return () => { alive = false }
  }, [documentId, query, requested, retry])

  return (
    <div id={`passages-${documentId}`} className="ml-2 border-l border-line pl-2" aria-busy={busy}>
      {passages.map((passage, i) => (
        <div key={i} className="flex items-start gap-1 rounded-md hover:bg-hover">
          <button type="button" className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left"
            onClick={(event) => onOpen(passage, event.ctrlKey)}>
            <span className="block text-xs font-medium text-fg">
              {matchLocation(hit.document.type, passage.page)} {passage.ocr && <span className="text-accent">{tx('OCR')}</span>}
            </span>
            <span className="line-clamp-2 text-[12.5px] text-muted" dir="auto"><Snippet text={passage.snippet} /></span>
          </button>
          <Button variant="ghost" size="icon-sm" className="mt-1" data-tour="search-passage-link" aria-label={tx('Copy Shelf link')} title={tx('Copy Shelf link')}
            onClick={() => void copyPassageLink(documentId, passage)}><Link2 size={15} /></Button>
        </div>
      ))}
      {busy ? <Spinner className="m-2 size-4" /> : error ? (
        <div role="status" className="flex items-center gap-2 px-2 text-xs text-muted">
          {tx('Could not load passages.')}
          <Button variant="ghost" size="sm" onClick={() => setRetry(retry + 1)}>{tx('Try again')}</Button>
        </div>
      ) : offset !== null ? (
        <Button variant="ghost" size="sm" onClick={() => setRequested(offset)}>{tx('More matches')}</Button>
      ) : !passages.length ? <p className="px-2 py-1 text-xs text-muted">{tx('No matching passages are available.')}</p> : null}
    </div>
  )
}
