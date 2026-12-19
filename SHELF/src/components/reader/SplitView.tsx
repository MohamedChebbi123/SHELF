import { useEffect, useMemo, useState, type CSSProperties } from 'react'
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
import { SPLIT_SIDES, type DocumentRecord, type SplitState } from '@shared/types'
import { t as tx } from '@shared/i18n'


const defaultSplit: SplitState = { left: null, right: null, ratio: 0.5 }
const paneArea: Record<SplitSide, string> = {
  left: '1 / 1',
  right: '1 / 3',
  bottomLeft: '3 / 1',
  bottomRight: '3 / 3'
}

function gridStyle(split: SplitState): CSSProperties {
  const row = split.rowRatio ?? 0.5
  return {
    gridTemplateColumns: `minmax(0, ${split.ratio}fr) 5px minmax(0, ${1 - split.ratio}fr)`,
    gridTemplateRows: split.bottomLeft === undefined
      ? 'minmax(0, 1fr)'
      : `minmax(0, ${row}fr) 5px minmax(0, ${1 - row}fr)`
  }
}

function paneStyle(split: SplitState, side: SplitSide): CSSProperties {
  return { gridArea: side === 'bottomLeft' && split.bottomRight === undefined ? '3 / 1 / 4 / 4' : paneArea[side] }
}

/** Each grid cell contains its own reader and scrollbars. */
export function SplitView() {
  const split = useTabs((s) => s.split)!
  const activeId = useTabs((s) => s.activeId)
  const [dragging, setDragging] = useState<'column' | 'row' | null>(null)

  // Clicks inside an EPUB (an iframe) never reach this document.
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

  const divider = (axis: 'column' | 'row') => {
    const column = axis === 'column'
    const ratio = column ? split.ratio : split.rowRatio ?? 0.5
    const resize = (value: number): void => useTabs.getState().setSplitRatio(value, axis)
    return (
      <div
        role="separator"
        aria-orientation={column ? 'vertical' : 'horizontal'}
        aria-label={column ? tx('Resize split view') : tx('Resize split view rows')}
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        style={{ gridArea: column ? (split.bottomRight === undefined ? '1 / 2' : '1 / 2 / 4 / 3') : '2 / 1 / 3 / 4' }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(axis)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const bounds = e.currentTarget.parentElement!.getBoundingClientRect()
          const position = column ? e.clientX - bounds.left : e.clientY - bounds.top
          const size = column ? bounds.width : bounds.height
          if (size > 5) resize((position - 2.5) / (size - 5))
        }}
        onLostPointerCapture={() => setDragging(null)}
        onDoubleClick={() => resize(0.5)}
        onKeyDown={(e) => {
          if (e.key === (column ? 'ArrowLeft' : 'ArrowUp')) resize(ratio - 0.05)
          else if (e.key === (column ? 'ArrowRight' : 'ArrowDown')) resize(ratio + 0.05)
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
        title={tx('Drag to resize · double-click to make both sides equal')}
        className={cn('relative z-30 touch-none bg-line outline-none hover:bg-accent/60 focus-visible:bg-accent', column ? 'cursor-col-resize' : 'cursor-row-resize')}
      />
    )
  }

  return (
    <div
      data-shelf="split-view"
      style={gridStyle(split)}
      className={cn('grid h-full w-full overflow-hidden', dragging && 'select-none [&_iframe]:pointer-events-none', dragging === 'column' && 'cursor-col-resize', dragging === 'row' && 'cursor-row-resize')}
    >
      {SPLIT_SIDES.map((side) => {
        const tabId = split[side]
        if (tabId === undefined) return null
        const focused = tabId !== null && tabId === activeId
        return (
          <div
            key={side}
            data-split-pane={side}
            data-tab-id={tabId ?? ''}
            data-focused={focused}
            style={paneStyle(split, side)}
            className="relative isolate min-h-0 min-w-0 overflow-hidden"
            onPointerDownCapture={() => {
              if (tabId && tabId !== useTabs.getState().activeId) useTabs.getState().activate(tabId)
            }}
          >
            <div className={cn('pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5 transition-colors', focused ? 'bg-accent' : 'bg-transparent')} aria-hidden />
            <PaneContext.Provider value={side}>
              {tabId ? <ReaderHost tabId={tabId} /> : <SplitPicker side={side} />}
            </PaneContext.Provider>
          </div>
        )
      })}
      {divider('column')}
      {split.bottomLeft !== undefined && divider('row')}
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
  const availableTabs = useMemo(() => tabs.filter((tab) => !SPLIT_SIDES.some((pane) => split?.[pane] === tab.id)), [tabs, split])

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

  const openTabs = useMemo(() => availableTabs.map((t) => cache.get(t.docId)).filter((d): d is DocumentRecord => Boolean(d)), [availableTabs, cache])
  const choices = results.filter((d) => {
    const tab = tabs.find((t) => t.docId === d.id)
    return tab ? q && availableTabs.includes(tab) : true
  })
  const choose = (docId: number): void => useTabs.getState().fillSplit(docId, side)

  return (
    <div className="flex h-full flex-col bg-bg" data-shelf="split-picker">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Columns2 size={16} className="text-accent" />
        <p className="flex-1 text-[13px] font-medium text-fg">{tx('Choose a document')}</p>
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
        {choices.length === 0 ? (
          <p className="px-2 py-3 text-xs text-subtle">{q ? tx('No documents match.') : tx('Nothing else opened recently — search above.')}</p>
        ) : (
          choices.map((d) => <PickerRow key={`r${d.id}`} doc={d} onChoose={choose} />)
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
  const split = useTabs((s) => SPLIT_SIDES.some((side) => s.split?.[side] === s.activeId && s.activeId !== null) ? s.split : null) ?? defaultSplit
  const [hover, setHover] = useState<SplitSide | null>(null)
  useEffect(() => setHover(null), [dragTab])
  if (!dragTab || !activeId) return null
  const zone = (side: SplitSide) => (
    <div
      key={side}
      data-drop-zone={side}
      style={paneStyle(split, side)}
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
        {tx('Drop tab here')}
      </div>
    </div>
  )
  return (
    <div className="absolute inset-0 z-40 grid bg-black/10 backdrop-blur-[1px]" data-shelf="split-drop" style={gridStyle(split)}>
      {SPLIT_SIDES.filter((side) => split[side] !== undefined).map(zone)}
    </div>
  )
}


