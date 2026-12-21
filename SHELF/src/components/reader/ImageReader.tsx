import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FileWarning, Minus, Plus, RotateCw } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openExternal } from '@/lib/actions'
import { registerReader } from '@/lib/readerBus'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { clamp } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs, type Tab } from '@/stores/tabs'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from '@/components/ui/menu'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { OcrBanner } from './OcrBanner'
import { mountOcrText, useOcrLayout } from './ocrLayer'
import { useFlowHighlights } from './useFlowHighlights'
import { FindBar } from './FindBar'
import { collectText, findAll, normalizeQuery, passageMatch, rangesFor } from '@/lib/textMatch'
import { setHighlights } from '@/lib/highlights'
import { ReaderToolbar, ToolButton, ToolbarDivider } from './ReaderToolbar'
import { SidePanel, useReaderPanel } from './SidePanel'
import { useProgressSaver } from './useProgressSaver'
import { useReadingSession } from './useReadingSession'
import type { DocumentRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

type Zoom = 'fit-width' | 'fit-page' | 'actual' | number

/** Pages kept as object URLs: the current one and its neighbours. */
const KEEP = 3

/**
 * Pictures (one page, or several for a TIFF) and comics (.cbz, one picture per page). Pages are fetched one at a
 * time from the main process by index; the neighbours are fetched ahead so turning a page is instant.
 */
export function ImageReader({ tab, doc }: { tab: Tab; doc: DocumentRecord }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [zoom, setZoomState] = useState<Zoom>(tab.state.zoom ?? 'fit-page')
  const rotation = tab.state.rotation ?? 0
  const sideways = rotation % 180 !== 0
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [panel, setPanel] = useReaderPanel(tab.intent)
  const [bmNonce, setBmNonce] = useState(0)
  const [urls, setUrls] = useState<Map<number, string>>(new Map())
  const loading = useRef(new Set<number>())
  const saveProgress = useProgressSaver(doc.id)
  const frac = useRef(0)
  const session = useReadingSession(doc.id, doc.type, tab.id, () => frac.current)
  const ocr = useOcrLayout(doc.id, index + 1, doc.modifiedAt)
  const [find, setFind] = useState({ open: false, query: '', focus: 0 })
  const [matchIndex, setMatchIndex] = useState(0)
  const [matches, setMatches] = useState<Range[]>([])
  const owner = `image:${tab.id}:${index}`

  /* ---------------------------------------------------------------- loading */
  useEffect(() => {
    let cancelled = false
    setCount(null)
    setError(null)
    void (async () => {
      try {
        const [info, progress] = await Promise.all([api('docs:images', doc.id), api('progress:get', doc.id)])
        if (cancelled) return
        const remember = useApp.getState().settings.rememberPosition
        const start = tab.intent?.page ?? tab.state.page ?? (remember ? (progress?.page ?? 1) : 1)
        setCount(info.count)
        setIndex(clamp(start - 1, 0, Math.max(0, info.count - 1)))
      } catch (e) {
        if (!cancelled) setError(errorMessage(e))
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, reload])

  // Object URLs are released when the reader closes.
  const urlsRef = useRef(urls)
  urlsRef.current = urls
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const fetchPage = useCallback(
    async (i: number): Promise<void> => {
      if (loading.current.has(i) || urlsRef.current.has(i)) return
      loading.current.add(i)
      try {
        const { data, mime } = await api('docs:image', doc.id, i)
        const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mime }))
        setUrls((prev) => {
          const next = new Map(prev)
          next.set(i, url)
          return next
        })
      } catch (e) {
        if (i === index) setError(errorMessage(e))
      } finally {
        loading.current.delete(i)
      }
    },
    [doc.id, index]
  )

  useEffect(() => {
    if (count === null) return
    void fetchPage(index)
    if (index + 1 < count) void fetchPage(index + 1)
    if (index > 0) void fetchPage(index - 1)
    // Forget pages far from the current one.
    setUrls((prev) => {
      let changed = false
      const next = new Map(prev)
      for (const [i, u] of prev) {
        if (Math.abs(i - index) >= KEEP) {
          URL.revokeObjectURL(u)
          next.delete(i)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [index, count, fetchPage])

  /* ---------------------------------------------------------------- position */
  useEffect(() => {
    if (count === null) return
    const page = index + 1
    const f = count > 1 ? index / (count - 1) : 1
    frac.current = f
    saveProgress({ page, scroll: 0, percent: count > 0 ? page / count : 1 })
    session.setPage(page)
    useTabs.getState().updateState(tab.id, { page })
    scrollRef.current?.scrollTo({ top: 0, left: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, count])

  useEffect(() => {
    if (tab.intent?.page && count) setIndex(clamp(tab.intent.page - 1, 0, count - 1))
  }, [tab.intent?.nonce, tab.intent?.page, count])

  const go = useCallback((i: number) => setIndex((cur) => (count ? clamp(i, 0, count - 1) : cur)), [count])

  /* ---------------------------------------------------------------- zoom */
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [count])

  const PAD = 24
  const fit = (z: Zoom): number => {
    if (!natural || !box.w) return 1
    if (z === 'actual') return 1
    if (typeof z === 'number') return z
    const w = (box.w - PAD * 2) / (sideways ? natural.h : natural.w)
    const h = (box.h - PAD * 2) / (sideways ? natural.w : natural.h)
    return Math.max(0.05, z === 'fit-width' ? w : Math.min(w, h))
  }
  const scale = fit(zoom)
  const setZoom = useCallback(
    (z: Zoom) => {
      const v = typeof z === 'number' ? clamp(Math.round(z * 100) / 100, 0.1, 8) : z
      setZoomState(v)
      useTabs.getState().updateState(tab.id, { zoom: v })
    },
    [tab.id]
  )
  const zoomBy = (d: number): void => setZoom(scale * (d > 0 ? 1.2 : 1 / 1.2))

  /* ---------------------------------------------------------------- bookmarks */
  const addBookmark = useCallback(async () => {
    try {
      const page = index + 1
      await api('bookmarks:add', {
        documentId: doc.id,
        page,
        position: null,
        label: ''
      })
      setBmNonce((n) => n + 1)
      toast.success(tx('Bookmarked page {page}', { page }), {
        label: tx('Show'),
        run: () => setPanel('bookmarks')
      })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [doc.id, index, setPanel])

  const zoomInShortcut = useShortcutLabel('zoomIn')
  const zoomOutShortcut = useShortcutLabel('zoomOut')
  const cmds = useRef({ go, index, count, scale, setZoom, addBookmark })
  cmds.current = { go, index, count, scale, setZoom, addBookmark }
  useEffect(
    () =>
      registerReader(tab.id, {
        zoomIn: () => cmds.current.setZoom(cmds.current.scale * 1.2),
        zoomOut: () => cmds.current.setZoom(cmds.current.scale / 1.2),
        zoomReset: () => cmds.current.setZoom('fit-page'),
        find: () => setFind((previous) => ({ ...previous, open: true, focus: previous.focus + 1 })),
        nextPage: () => cmds.current.go(cmds.current.index + 1),
        prevPage: () => cmds.current.go(cmds.current.index - 1),
        firstPage: () => cmds.current.go(0),
        lastPage: () => cmds.current.go((cmds.current.count ?? 1) - 1),
        usesDefaultPageKey: (key) => {
          const el = scrollRef.current
          return Boolean(el?.contains(document.activeElement) && (!key.endsWith('Space') || el.scrollHeight <= el.clientHeight + 2))
        },
        addBookmark: () => void cmds.current.addBookmark()
      }),
    [tab.id]
  )

  // Ctrl + wheel zooms; the wheel at the top or bottom edge of a page turns it.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let edgeTurn = 0
    const onWheel = (e: WheelEvent): void => {
      session.activity()
      if (e.ctrlKey) {
        e.preventDefault()
        cmds.current.setZoom(cmds.current.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
        return
      }
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2
      const atTop = el.scrollTop <= 0
      if ((e.deltaY > 0 && atBottom) || (e.deltaY < 0 && atTop)) {
        const now = Date.now()
        if (now - edgeTurn < 400) return
        edgeTurn = now
        cmds.current.go(cmds.current.index + (e.deltaY > 0 ? 1 : -1))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [count, session])


  const w = natural ? Math.round(natural.w * scale) : undefined
  const h = natural ? Math.round(natural.h * scale) : undefined
  const frameWidth = sideways ? h : w
  const frameHeight = sideways ? w : h
  useLayoutEffect(() => {
    if (!ocr || !textRef.current || !frameWidth || !frameHeight) return
    const layer = mountOcrText(textRef.current, ocr, { width: frameWidth, height: frameHeight }, rotation)
    return () => layer.remove()
  }, [ocr, frameWidth, frameHeight, rotation])
  const annotations = useFlowHighlights(doc.id, owner, textRef, ocr, `${frameWidth}:${frameHeight}:${rotation}`, Boolean(ocr), index + 1)
  const { highlights, rangeForHighlight } = annotations
  const [highlightFocus, setHighlightFocus] = useState<number | undefined>()
  useEffect(() => {
    const intent = tab.intent
    if (intent?.search) setFind((previous) => ({ open: true, query: intent.search!, focus: previous.focus + 1 }))
    if (intent?.highlightId) setHighlightFocus(intent.highlightId)
  }, [tab.intent])
  useEffect(() => {
    if (!highlightFocus || !count) return
    const highlight = highlights.find((item) => item.id === highlightFocus)
    if (!highlight?.page) return
    if (highlight.page !== index + 1) { setIndex(clamp(highlight.page - 1, 0, count - 1)); return }
    const range = rangeForHighlight(highlight)
    if (!range) return
    range.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
    setHighlightFocus(undefined)
  }, [highlightFocus, highlights, rangeForHighlight, index, count])
  useLayoutEffect(() => {
    const root = textRef.current
    const query = normalizeQuery(find.query)
    if (!root || !ocr || !find.open || !query) { setMatches([]); return }
    const map = collectText(root)
    const found = findAll(map.text, query)
    const passage = tab.intent?.search === find.query ? tab.intent.passage : undefined
    setMatches(rangesFor(map, found))
    setMatchIndex(passage ? Math.max(0, passageMatch(map.text, found, passage)) : 0)
  }, [ocr, frameWidth, frameHeight, rotation, find.open, find.query, tab.intent])
  useEffect(() => {
    const match = matches[matchIndex]
    setHighlights(owner, matches, match ?? null)
    match?.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
    return () => setHighlights(owner, [])
  }, [matches, matchIndex, owner])
  const openFind = () => setFind((previous) => ({ ...previous, open: true, focus: previous.focus + 1 }))

  /* ---------------------------------------------------------------- render */
  if (error) {
    return (
      <div className="flex h-full flex-col">
        <ReaderToolbar doc={doc} percent={0} panelOpen={false} onTogglePanel={() => undefined} onFind={() => undefined} onBookmark={() => undefined} />
        <EmptyState
          icon={<FileWarning />}
          title={tx('This document could not be opened')}
          action={
            <>
              <Button
                onClick={() => {
                  setUrls(new Map())
                  setReload((n) => n + 1)
                }}
              >
                <RotateCw size={14} /> {tx('Try again')}
              </Button>
              <Button onClick={() => void openExternal(doc.id)}>
                <ExternalLink size={14} /> {tx('Open with default app')}
              </Button>
            </>
          }
        >
          {error}
        </EmptyState>
      </div>
    )
  }

  const url = urls.get(index)
  const many = (count ?? 0) > 1
  const percent = count ? (index + 1) / count : 0
  const center = (
    <>
      {many && (
        <>
          <ToolButton label={tx('Previous page')} shortcut="←" onClick={() => go(index - 1)} disabled={index <= 0}>
            <ChevronLeft size={16} />
          </ToolButton>
          <span className="text-xs tabular-nums text-muted">{tx('{n} of {total}', { n: index + 1, total: count ?? 0 })}</span>
          <ToolButton label={tx('Next page')} shortcut="→" onClick={() => go(index + 1)} disabled={count === null || index >= count - 1}>
            <ChevronRight size={16} />
          </ToolButton>
          <ToolbarDivider />
        </>
      )}
      <ToolButton tour="reader-size" label={tx('Zoom out')} shortcut={zoomOutShortcut} onClick={() => zoomBy(-1)}>
        <Minus size={15} />
      </ToolButton>
      <Dropdown>
        <DropdownTrigger asChild>
          <button className="h-7 min-w-[54px] rounded-md px-1.5 text-xs tabular-nums text-muted hover:bg-hover hover:text-fg">
            {Math.round(scale * 100)}%
          </button>
        </DropdownTrigger>
        <DropdownContent align="center" className="min-w-[160px]">
          <DropdownItem onSelect={() => setZoom('fit-width')} shortcut={zoom === 'fit-width' ? '✓' : undefined}>
            {tx('Fit width')}
          </DropdownItem>
          <DropdownItem onSelect={() => setZoom('fit-page')} shortcut={zoom === 'fit-page' ? '✓' : undefined}>
            {tx('Fit page')}
          </DropdownItem>
          <DropdownItem onSelect={() => setZoom('actual')} shortcut={zoom === 'actual' ? '✓' : undefined}>
            {tx('Actual size')}
          </DropdownItem>
          <DropdownSeparator />
          {[0.5, 1, 1.5, 2, 3].map((z) => (
            <DropdownItem key={z} onSelect={() => setZoom(z)} shortcut={zoom === z ? '✓' : undefined}>
              {z * 100}%
            </DropdownItem>
          ))}
        </DropdownContent>
      </Dropdown>
      <ToolButton label={tx('Zoom in')} shortcut={zoomInShortcut} onClick={() => zoomBy(1)}>
        <Plus size={15} />
      </ToolButton>
    </>
  )

  return (
    <div className="flex h-full flex-col">
      <ReaderToolbar
        doc={doc}
        percent={percent}
        speechSource={{
          roots: () => textRef.current ? [textRef.current] : [],
          reveal: (page) => go(page - 1)
        }}
        center={center}
        onRotate={(degrees) => useTabs.getState().updateState(tab.id, { rotation: (rotation + degrees + 360) % 360 })}
        panelOpen={panel !== null}
        onTogglePanel={() => setPanel(panel ? null : 'bookmarks')}
        onFind={openFind}
        onBookmark={() => void addBookmark()}
      />
      {doc.type === 'image' && <OcrBanner doc={doc} />}
      {tab.intent?.passage?.page === index + 1 && (
        <p className="shrink-0 border-b border-line bg-surface px-4 py-2 text-[13px] text-muted" dir="auto">
          {tab.intent.passage.before}<mark className="bg-accent-soft text-fg">{tab.intent.passage.text}</mark>{tab.intent.passage.after}
        </p>
      )}
      <div className="relative flex min-h-0 flex-1">
        {find.open && <FindBar query={find.query} onQuery={(query) => setFind((value) => ({ ...value, query }))}
          total={matches.length} current={matchIndex} searching={false} focusNonce={find.focus}
          onPrev={() => setMatchIndex((i) => (i - 1 + matches.length) % Math.max(1, matches.length))}
          onNext={() => setMatchIndex((i) => (i + 1) % Math.max(1, matches.length))}
          onClose={() => setFind((value) => ({ ...value, open: false }))} />}
        <div
          ref={scrollRef}
          tabIndex={-1}
          onKeyDown={session.activity}
          onMouseDown={() => scrollRef.current?.focus()}
          data-shelf="image-reader"
          className="relative min-w-0 flex-1 overflow-auto bg-surface-2 outline-none"
        >
          {count === null || !url ? (
            <div className="flex h-full items-center justify-center">
              <Spinner className="size-5" />
            </div>
          ) : (
            <div className="flex min-h-full min-w-full items-center justify-center" style={{ padding: PAD, width: frameWidth === undefined ? undefined : frameWidth + PAD * 2 }}>
              <div className="relative shrink-0" style={{ width: frameWidth, height: frameHeight }}>
                <img
                  key={url}
                  src={url}
                  alt={many ? tx('Page {page}', { page: index + 1 }) : doc.name}
                  draggable={false}
                  onLoad={(e) =>
                    setNatural({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight
                    })
                  }
                  className="block max-w-none select-none bg-white shadow-md"
                  style={natural ? {
                    width: w,
                    height: h,
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`
                  } : undefined}
                />
                {ocr && <div ref={textRef} className="textLayer" style={{ pointerEvents: 'none' }} data-ocr-layer
                  onMouseUp={annotations.onSelection} onClick={annotations.onClick} />}
              </div>
            </div>
          )}
        </div>
        {panel && (
          <SidePanel
            docId={doc.id}
            annotationTarget={tab.intent?.annotation ? { ...tab.intent.annotation, nonce: tab.intent.nonce } : undefined}
            tab={panel}
            onTab={setPanel}
            onClose={() => setPanel(null)}
            outline={null}
            onOutline={() => undefined}
            bookmarksNonce={bmNonce}
            onAddBookmark={() => void addBookmark()}
            onOpenBookmark={(b) => b.page && go(b.page - 1)}
            describeBookmark={(b) => tx('Page {page}', { page: b.page ?? '?' })}
            highlights={doc.type === 'image' ? annotations.highlights : undefined}
            onOpenHighlight={(highlight) => setHighlightFocus(highlight.id)}
            onUpdateHighlight={(id, patch) => void annotations.update(id, patch)}
            onRemoveHighlight={(id) => void annotations.remove(id)}
            describeHighlight={(highlight) => tx('Page {page}', { page: highlight.page ?? '?' })}
          />
        )}
      </div>
      {annotations.toolbar}
    </div>
  )
}
