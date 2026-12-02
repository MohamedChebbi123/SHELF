import { useEffect, useMemo, useRef, useState } from 'react'
import { Columns2, FileSearch, X } from 'lucide-react'
import { api } from '@/lib/api'
import { cn, displayName, timeAgo } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import { useTabs, type SplitSide } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { DocIcon } from '@/components/shared/DocIcon'
import { ReaderHost } from './ReaderHost'
import { PaneContext, TAB_MIME } from './pane'
import type { DocumentRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'


/** Two documents side by side with a draggable divider; the focused pane receives keyboard shortcuts. */
export function SplitView() {
  const split = useTabs((s) => s.split)!
  const activeId = useTabs((s) => s.activeId)
  const root = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)

  // Clicks inside an EPUB (an iframe) never reach this document: detect focus moving into a pane's iframe.
  useEffect(() => {
    const onBlur = (): void => {
      setTimeout(() => {
        const el = document.activeElement
        if (!(el instanceof HTMLIFrameElement)) return
        const pane = el.closest<HTMLElement>('[data-split-pane]')?.dataset.tabId
        if (pane && pane !== useTabs.getState().activeId) useTabs.getState().activate(pane)
      }, 0)
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  const startResize = (e: React.PointerEvent): void => {
    e.preventDefault()
    const el = root.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    setDragging(true)
    const move = (ev: PointerEvent): void => useTabs.getState().setSplitRatio((ev.clientX - rect.left) / rect.width)
    const up = (): void => {
      setDragging(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const pane = (side: SplitSide) => {
    const tabId = split[side]
    const focused = tabId !== null && tabId === activeId
    return (
      <div
        data-split-pane={side}
        data-tab-id={tabId ?? ''}
        data-focused={focused}
        className="relative flex min-w-0 flex-col"
        style={{ flexBasis: `${(side === 'left' ? split.ratio : 1 - split.ratio) * 100}%` }}
        onPointerDownCapture={() => {
          if (tabId && tabId !== useTabs.getState().activeId) useTabs.getState().activate(tabId)
        }}
      >
        {/* Focus marker: a thin accent line above the pane that receives keyboard shortcuts. */}
        <div className={cn('pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 transition-colors', focused ? 'bg-accent' : 'bg-transparent')} aria-hidden />
        <PaneContext.Provider value={side}>
          <div className="relative min-h-0 flex-1">{tabId ? <ReaderHost tabId={tabId} /> : <SplitPicker side={side} />}</div>
        </PaneContext.Provider>
      </div>
    )
  }

  return (
    <div ref={root} data-shelf="split-view" className={cn('flex h-full', dragging && 'cursor-col-resize select-none [&_iframe]:pointer-events-none')}>
      {pane('left')}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={tx('Resize split view')}
        tabIndex={0}
        onPointerDown={startResize}
        onDoubleClick={() => useTabs.getState().setSplitRatio(0.5)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') useTabs.getState().setSplitRatio(split.ratio - 0.05)
          if (e.key === 'ArrowRight') useTabs.getState().setSplitRatio(split.ratio + 0.05)
        }}
        title={tx('Drag to resize · double-click to make both sides equal')}
        className="group relative z-30 w-[5px] shrink-0 cursor-col-resize bg-line outline-none hover:bg-accent/60 focus-visible:bg-accent"
      >
        <div className="absolute inset-y-0 -left-1 -right-1" />
      </div>
      {pane('right')}
    </div>
  )
}

/** Shown in an empty split side: choose an open tab, a recent document or search the library. */
function SplitPicker({ side }: { side: SplitSide }) {
  const tabs = useTabs((s) => s.tabs)
  const split = useTabs((s) => s.split)
  const cache = useLibrary((s) => s.cache)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<DocumentRecord[]>([])
  const otherId = split?.[side === 'left' ? 'right' : 'left'] ?? null

  useEffect(() => {
    let alive = true
    const t = setTimeout(
      () => {
        void api('docs:query', q.trim() ? { nav: 'all', text: q.trim(), sort: 'name-asc' } : { nav: 'recent', sort: 'opened' })
          .then((docs) => alive && setResults(docs.filter((d) => !d.missing).slice(0, 40)))
          .catch(() => alive && setResults([]))
      },
      q ? 150 : 0
    )
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q])

  const openTabs = useMemo(() => tabs.filter((t) => t.id !== otherId).map((t) => cache.get(t.docId)).filter((d): d is DocumentRecord => Boolean(d)), [tabs, otherId, cache])
  const otherDocId = tabs.find((t) => t.id === otherId)?.docId
  const choose = (docId: number): void => useTabs.getState().fillSplit(docId, side)

  return (
    <div className="flex h-full flex-col bg-bg" data-shelf="split-picker">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Columns2 size={16} className="text-accent" />
        <p className="flex-1 text-[13px] font-medium text-fg">Choose a document for the {side} side</p>
        <Button size="icon-sm" variant="ghost" aria-label={tx('Close this side')} title={tx('Close this side')} onClick={() => useTabs.getState().closePane(side)}>
          <X size={15} />
        </Button>
      </div>
      <div className="px-4 pt-3">
        <div className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 focus-within:border-accent/60">
          <FileSearch size={15} className="text-subtle" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx('Search your library by name…')}
            aria-label={tx('Search documents for the split view')}
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-subtle"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-2">
        {!q && openTabs.length > 0 && (
          <>
            <p className="px-2 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-subtle">{tx('Open tabs')}</p>
            {openTabs.map((d) => (
              <PickerRow key={`t${d.id}`} doc={d} onChoose={choose} />
            ))}
          </>
        )}
        <p className="px-2 pb-1 pt-3 text-2xs font-semibold uppercase tracking-wider text-subtle">{q ? tx('Matching documents') : tx('Recently opened')}</p>
        {results.filter((d) => d.id !== otherDocId && (q || !openTabs.some((o) => o.id === d.id))).length === 0 ? (
          <p className="px-2 py-3 text-xs text-subtle">{q ? tx('No documents match.') : tx('Nothing else opened recently — search above.')}</p>
        ) : (
          results
            .filter((d) => d.id !== otherDocId && (q || !openTabs.some((o) => o.id === d.id)))
            .map((d) => <PickerRow key={`r${d.id}`} doc={d} onChoose={choose} />)
        )}
        <p className="px-2 pt-4 text-2xs text-subtle">{tx('Tip: drag any tab onto this side, or right-click a document → “Open in split view”.')}</p>
      </div>
    </div>
  )
}

function PickerRow({ doc, onChoose }: { doc: DocumentRecord; onChoose: (id: number) => void }) {
  return (
    <button
      onClick={() => onChoose(doc.id)}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-fg hover:bg-hover"
      title={doc.path}
    >
      <DocIcon type={doc.type} size={15} />
      <span className="min-w-0 flex-1 truncate">{displayName(doc)}</span>
      <span className="shrink-0 text-2xs text-subtle">{doc.lastOpenedAt ? timeAgo(doc.lastOpenedAt) : doc.folderName}</span>
    </button>
  )
}

/** While a tab is dragged over the reading area: drop it on the left or right half to read side by side. */
export function TabDropZones() {
  const dragTab = useUi((s) => s.dragTab)
  const activeId = useTabs((s) => s.activeId)
  const [hover, setHover] = useState<SplitSide | null>(null)
  useEffect(() => setHover(null), [dragTab])
  if (!dragTab || !activeId) return null
  const zone = (side: SplitSide) => (
    <div
      data-drop-zone={side}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(TAB_MIME)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        if (hover !== side) setHover(side)
      }}
      onDragLeave={() => setHover((h) => (h === side ? null : h))}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(TAB_MIME)
        e.preventDefault()
        setHover(null)
        useUi.getState().setDragTab(null)
        if (id) useTabs.getState().placeInSplit(id, side)
      }}
      className="flex flex-1 items-center justify-center p-3"
    >
      <div
        className={cn(
          'flex h-full w-full items-center justify-center rounded-xl border-2 border-dashed text-[13px] font-medium transition-colors',
          hover === side ? 'border-accent bg-accent/15 text-fg' : 'border-line-strong bg-bg/40 text-muted'
        )}
      >
        Drop to read on the {side}
      </div>
    </div>
  )
  return (
    <div className="absolute inset-0 z-40 flex bg-black/10 backdrop-blur-[1px]" data-shelf="split-drop">
      {zone('left')}
      {zone('right')}
    </div>
  )
}


