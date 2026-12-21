import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FileWarning, Lock, Minus, Plus, RotateCw, Rows3, StickyNote } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openExternal } from '@/lib/actions'
import { registerReader } from '@/lib/readerBus'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { findAll, normalizeQuery, passageMatch } from '@/lib/textMatch'
import { reportMissingPassage } from '@/lib/readerLinks'
import { clearHighlights } from '@/lib/highlights'
import { clamp } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs, type Tab } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from '@/components/ui/menu'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { FindBar } from './FindBar'
import { PdfPage } from './PdfPage'
import { ReaderToolbar, ToolButton, ToolbarDivider } from './ReaderToolbar'
import { SidePanel, useReaderPanel, type OutlineEntry } from './SidePanel'
import { loadOutline, loadPdf, pageText, type OutlineNode, type PDFDocumentProxy } from './pdfjs'
import { useProgressSaver } from './useProgressSaver'
import { useReadingSession } from './useReadingSession'
import { useReaderLook } from './readerAppearance'
import { useHighlights } from './useHighlights'
import { HighlightToolbar, type ToolbarAnchor } from './HighlightToolbar'
import { selectedSpeechText } from '@/lib/speechText'
import { anchorFromPages, anchorParts, MAX_HIGHLIGHT_PAGES, parseAnchor } from './pdfAnchors'
import { OcrBanner } from './OcrBanner'
import { pdfHighlightLastPage, type DocumentRecord, type Highlight, type PdfAnchor, type PdfMode, type ZoomPreset } from '@shared/types'
import { t as tx } from '@shared/i18n'

const PT = 96 / 72 // CSS px per PDF point at 100 %
const GAP = 14
const PAD_Y = 20
const PAD_X = 24
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]

type Size = [number, number]
interface Pos {
  page: number
  frac: number
}
interface Results {
  map: Map<number, Array<[number, number]>>
  order: Array<[number, number]>
  done: boolean
}
const EMPTY_RESULTS: Results = { map: new Map(), order: [], done: true }

function friendly(e: unknown): string {
  const err = e as { name?: string; message?: string }
  if (err?.name === 'InvalidPDFException') return tx('This file is not a valid PDF or is corrupted.')
  return errorMessage(e)
}

/**
 * Passwords of PDFs opened in this session, by document id, so a second tab or a reload does not ask again. Kept in
 * memory only: never saved, never sent to the main process, gone when Shelf quits.
 */
const passwords = new Map<number, string>()

function flattenOutline(nodes: OutlineNode[], depth = 0, out: OutlineEntry[] = []): OutlineEntry[] {
  for (const n of nodes) {
    out.push({ title: n.title, depth, target: n.page, page: n.page })
    flattenOutline(n.children, depth + 1, out)
  }
  return out
}

/** Asks for the password of a protected PDF. */
function PasswordPrompt({ wrong, onSubmit, onOpenExternal }: { wrong: boolean; onSubmit: (password: string) => void; onOpenExternal: () => void }) {
  const [value, setValue] = useState('')
  return (
    <EmptyState
      icon={<Lock />}
      title={tx('This PDF is password-protected')}
      action={
        <Button onClick={onOpenExternal}>
          <ExternalLink size={14} /> {tx('Open with default app')}
        </Button>
      }
    >
      <p>{wrong ? tx('Wrong password. Try again.') : tx('Enter its password to read it. Shelf keeps the password only until you quit and never saves it.')}</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (value) onSubmit(value)
        }}
      >
        <Input
          type="password"
          autoFocus
          autoComplete="off"
          aria-label={tx('Password')}
          placeholder={tx('Password')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" variant="primary" disabled={!value}>
          {tx('Open')}
        </Button>
      </form>
    </EmptyState>
  )
}

export function PdfReader({ tab, doc }: { tab: Tab; doc: DocumentRecord }) {
  const settings = useApp((s) => s.settings)
  const look = useReaderLook()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Password-protected PDF: 'need' before a password is given, 'wrong' after an incorrect one. */
  const [locked, setLocked] = useState<'need' | 'wrong' | null>(null)
  const [reload, setReload] = useState(0)
  const [originalSizes, setSizes] = useState<Size[] | null>(null)
  const rotation = tab.state.rotation ?? 0
  const sideways = rotation % 180 !== 0
  const sizes = useMemo(() => sideways && originalSizes ? originalSizes.map(([w, h]): Size => [h, w]) : originalSizes, [originalSizes, sideways])
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [zoom, setZoomState] = useState<number | ZoomPreset>(tab.state.zoom ?? settings.readerZoom)
  const [mode, setModeState] = useState<PdfMode>(tab.state.mode ?? settings.pdfMode)
  const [page, setPage] = useState(1)
  const [percent, setPercent] = useState(0)
  const [range, setRange] = useState<[number, number]>([0, 2])
  const [panel, setPanel] = useReaderPanel(tab.intent)
  const [outline, setOutline] = useState<OutlineEntry[] | null>(null)
  const [bmNonce, setBmNonce] = useState(0)
  const [pageInput, setPageInput] = useState('1')
  const [find, setFind] = useState({ open: false, query: '', focus: 0 })
  const [ocrRevision, setOcrRevision] = useState(0)
  useEffect(() => window.shelf.on('ocr:progress', (job) => {
    if (job.documentId === doc.id && job.status !== 'running' && job.status !== 'queued') setOcrRevision((revision) => revision + 1)
  }), [doc.id])
  const [results, setResults] = useState<Results>(EMPTY_RESULTS)
  const [cur, setCur] = useState(-1)
  const [reveal, setReveal] = useState(0)

  const pending = useRef<Pos | null>(null)
  const pos = useRef<Pos>({ page: 1, frac: 0 })
  const textCache = useRef(new Map<number, string>())
  const tabTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveProgress = useProgressSaver(doc.id)
  const owner = `pdf:${tab.id}:`
  const percentRef = useRef(0)
  const session = useReadingSession(doc.id, 'pdf', tab.id, () => percentRef.current)
  const { highlights, add: addHighlight, update: updateHighlight, remove: removeHighlight } = useHighlights(doc.id)
  const [toolbar, setToolbar] = useState<
    (ToolbarAnchor & { mode: 'create'; page: number; anchor: PdfAnchor; text: string; selection: ReturnType<typeof selectedSpeechText> }) | (ToolbarAnchor & { mode: 'edit'; highlight: Highlight }) | null
  >(null)
  const [focus, setFocus] = useState<{ id: number; nonce: number } | null>(null)
  // A highlight that spans pages is shown on each page as that page's part (same id, so clicks and focus still work).
  const byPage = useMemo(() => {
    const m = new Map<number, Highlight[]>()
    const put = (page: number, h: Highlight): void => void m.set(page, [...(m.get(page) ?? []), h])
    for (const h of highlights) {
      if (!h.page) continue
      const anchor = parseAnchor(h.location)
      if (!anchor?.parts) put(h.page, h)
      else for (const part of anchorParts(anchor, h.page, h.text)) put(part.page, { ...h, location: JSON.stringify(part.anchor), text: part.text })
    }
    return m
  }, [highlights])
  const highlightsRef = useRef(highlights)
  highlightsRef.current = highlights

  /* ---------------------------------------------------------------- loading */
  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof loadPdf> | null = null
    let password: string | undefined
    setPdf(null)
    setError(null)
    setLocked(null)
    setSizes(null)
    setOutline(null)
    textCache.current = new Map()
    void (async () => {
      try {
        const [data, progress] = await Promise.all([api('docs:pdfData', doc.id), api('progress:get', doc.id)])
        if (cancelled) return
        password = passwords.get(doc.id)
        task = loadPdf(data, password)
        const p = await task.promise
        if (cancelled) return
        const first = await p.getPage(1)
        const vp = first.getViewport({ scale: 1 })
        const remember = useApp.getState().settings.rememberPosition
        const st = tab.state
        let start: Pos = { page: 1, frac: 0 }
        if (tab.intent?.page) start = { page: tab.intent.page, frac: 0 }
        else if (st.page) start = { page: st.page, frac: st.scroll ?? 0 }
        else if (remember && progress?.page) start = { page: progress.page, frac: progress.scroll }
        start.page = clamp(Math.round(start.page), 1, p.numPages)
        pending.current = start
        pos.current = start
        setPage(start.page)
        setSizes(Array.from({ length: p.numPages }, () => [vp.width, vp.height] as Size))
        setPdf(p)
        void loadOutline(p)
          .then((o) => !cancelled && setOutline(flattenOutline(o)))
          .catch(() => !cancelled && setOutline([]))
      } catch (e) {
        if (cancelled) return
        if ((e as { name?: string })?.name === 'PasswordException') {
          passwords.delete(doc.id)
          setLocked(password === undefined ? 'need' : 'wrong')
        } else setError(friendly(e))
      }
    })()
    return () => {
      cancelled = true
      void task?.destroy()
      clearHighlights(owner)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, reload])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setBox((b) => {
        if (b.w === el.clientWidth && b.h === el.clientHeight) return b
        pending.current ??= { ...pos.current }
        return { w: el.clientWidth, h: el.clientHeight }
      })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [pdf])

  /* ---------------------------------------------------------------- layout */
  // Plain numbers, so the memo below does not recompute on every render (a fresh fallback array would).
  const [baseW, baseH]: Size = sizes?.[0] ?? [612, 792]
  const scale = useMemo(() => {
    if (typeof zoom === 'number') return zoom * PT
    if (!box.w) return PT
    const fitW = (box.w - PAD_X * 2) / baseW
    if (zoom === 'fit-width') return clamp(fitW, 0.2, 8)
    if (zoom === 'fit-page') return clamp(Math.min(fitW, (box.h - PAD_Y * 2) / baseH), 0.2, 8)
    return PT
  }, [zoom, box.w, box.h, baseW, baseH])

  const layout = useMemo(() => {
    if (!sizes) return null
    const tops = new Float64Array(sizes.length)
    let y = PAD_Y
    let maxW = 0
    for (let i = 0; i < sizes.length; i++) {
      tops[i] = y
      y += sizes[i][1] * scale + GAP
      maxW = Math.max(maxW, sizes[i][0] * scale)
    }
    return { tops, total: y - GAP + PAD_Y, maxW }
  }, [sizes, scale])

  const numPages = sizes?.length ?? 0
  const pageAt = useCallback(
    (y: number): number => {
      if (!layout) return 0
      const t = layout.tops
      let lo = 0
      let hi = t.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (t[mid] <= y) lo = mid
        else hi = mid - 1
      }
      return lo
    },
    [layout]
  )

  /* ---------------------------------------------------------------- position tracking */
  const persist = useCallback(
    (p: Pos, pct: number) => {
      saveProgress({ page: p.page, scroll: p.frac, percent: pct })
      if (tabTimer.current) clearTimeout(tabTimer.current)
      tabTimer.current = setTimeout(() => useTabs.getState().updateState(tab.id, { page: p.page, scroll: p.frac }), 400)
    },
    [saveProgress, tab.id]
  )

  const sync = useCallback(() => {
    const el = scrollRef.current
    if (!el || !layout || !sizes) return
    const st = el.scrollTop
    const ch = el.clientHeight
    if (mode === 'single') {
      const h = sizes[page - 1][1] * scale
      const frac = clamp(st / Math.max(1, h), 0, 1)
      pos.current = { page, frac }
      const pct = numPages ? (page - 1 + Math.min(1, (st + ch) / (h + PAD_Y * 2))) / numPages : 0
      setPercent(pct)
      percentRef.current = pct
      setRange([page - 1, page - 1])
      persist(pos.current, pct)
      return
    }
    let top = pageAt(st + 1)
    // Page jumps can leave a small gutter above the target. Count the next page once the previous page ends.
    if (top + 1 < numPages && layout.tops[top] + sizes[top][1] * scale <= st + 1) top++
    const h = sizes[top][1] * scale
    const frac = clamp((st - layout.tops[top]) / h, 0, 1)
    const current = pageAt(st + ch * 0.4) + 1
    const atEnd = st + ch >= layout.total - 4
    const pct = atEnd ? 1 : (top + frac) / numPages
    pos.current = { page: top + 1, frac }
    setPage(current)
    setPercent(pct)
    percentRef.current = pct
    const first = Math.max(0, pageAt(st - ch * 0.6))
    const last = Math.min(numPages - 1, pageAt(st + ch * 1.6))
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]))
    persist(pos.current, pct)
  }, [layout, sizes, mode, page, scale, numPages, pageAt, persist])

  // Re-apply a remembered position after load, zoom, resize or mode changes.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const p = pending.current
    if (!el || !layout || !sizes || !box.w) return
    if (p) {
      pending.current = null
      const idx = clamp(p.page, 1, numPages) - 1
      const h = sizes[idx][1] * scale
      if (mode === 'single') {
        setPage(idx + 1)
        el.scrollTop = p.frac * h
      } else {
        el.scrollTop = p.frac > 0 ? layout.tops[idx] + p.frac * h : layout.tops[idx] - PAD_Y / 2
      }
    }
    sync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, mode, box.w])

  useEffect(() => {
    setPageInput(String(page))
    session.setPage(page)
  }, [page, session])

  const onScroll = useCallback(() => {
    requestAnimationFrame(sync)
  }, [sync])

  // Pages report their real size once loaded (documents can mix page formats).
  const sizeQueue = useRef(new Map<number, Size>())
  const sizeFlush = useRef<number | null>(null)
  const onSize = useCallback((num: number, w: number, h: number) => {
    setSizes((cur) => {
      if (!cur) return cur
      const old = cur[num - 1]
      if (old && Math.abs(old[0] - w) < 0.5 && Math.abs(old[1] - h) < 0.5) return cur
      sizeQueue.current.set(num, [w, h])
      if (sizeFlush.current === null) {
        sizeFlush.current = requestAnimationFrame(() => {
          sizeFlush.current = null
          pending.current ??= { ...pos.current }
          setSizes((c) => {
            if (!c) return c
            const next = c.slice()
            for (const [n, s] of sizeQueue.current) next[n - 1] = s
            sizeQueue.current.clear()
            return next
          })
        })
      }
      return cur
    })
  }, [])

  /* ---------------------------------------------------------------- navigation */
  const goToPage = useCallback(
    (n: number, frac = 0) => {
      const el = scrollRef.current
      if (!el || !layout || !sizes) return
      const target = clamp(Math.round(n), 1, numPages)
      if (mode === 'single') {
        setPage(target)
        pending.current = { page: target, frac }
        requestAnimationFrame(() => {
          el.scrollTop = frac * sizes[target - 1][1] * scale
          sync()
        })
        return
      }
      el.scrollTop = layout.tops[target - 1] + frac * sizes[target - 1][1] * scale - (frac ? 0 : PAD_Y / 2)
    },
    [layout, sizes, numPages, mode, scale, sync]
  )

  const setZoom = useCallback(
    (z: number | ZoomPreset) => {
      pending.current = { ...pos.current }
      setZoomState(z)
      useTabs.getState().updateState(tab.id, { zoom: z })
    },
    [tab.id]
  )
  const zoomBy = useCallback(
    (dir: 1 | -1) => {
      const f = scale / PT
      const next = dir === 1 ? ZOOM_STEPS.find((s) => s > f + 0.001) : [...ZOOM_STEPS].reverse().find((s) => s < f - 0.001)
      if (next) setZoom(next)
    },
    [scale, setZoom]
  )
  const setMode = useCallback(
    (m: PdfMode) => {
      pending.current = { ...pos.current }
      if (m === 'single') setPage(pos.current.page)
      setModeState(m)
      useTabs.getState().updateState(tab.id, { mode: m })
    },
    [tab.id]
  )

  const addBookmark = useCallback(async () => {
    try {
      const p = pos.current
      await api('bookmarks:add', { documentId: doc.id, page: p.page, position: Math.round(p.frac * 1000) / 1000, label: '' })
      setBmNonce((n) => n + 1)
      toast.success(tx('Bookmarked page {page}', { page: p.page }), { label: tx('Show'), run: () => setPanel('bookmarks') })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [doc.id, setPanel])

  /* ---------------------------------------------------------------- search */
  useEffect(() => {
    const intent = tab.intent
    if (!intent) return
    if (intent.search) setFind((f) => ({ open: true, query: intent.search!, focus: f.focus + 1 }))
    if (intent.page && pdf) {
      // Start the in-document search from the page the result pointed to.
      pos.current = { page: intent.page, frac: 0 }
      goToPage(intent.page)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.intent?.nonce, pdf])

  const goToMatch = useCallback(
    (k: number, order: Array<[number, number]>) => {
      if (!order.length) return
      const idx = ((k % order.length) + order.length) % order.length
      setCur(idx)
      const pg = order[idx][0]
      const el = scrollRef.current
      if (mode === 'single') {
        if (pg !== page) goToPage(pg)
      } else if (el && layout) {
        const top = layout.tops[pg - 1]
        const bottom = top + (sizes?.[pg - 1][1] ?? 0) * scale
        if (bottom < el.scrollTop || top > el.scrollTop + el.clientHeight) goToPage(pg)
      }
      setReveal((r) => r + 1)
    },
    [mode, page, goToPage, layout, sizes, scale]
  )

  useEffect(() => {
    const q = normalizeQuery(find.query)
    if (!pdf || !find.open || !q) {
      setResults(EMPTY_RESULTS)
      setCur(-1)
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      const map = new Map<number, Array<[number, number]>>()
      const order: Array<[number, number]> = []
      const startPage = find.query === tab.intent?.search ? tab.intent.page ?? pos.current.page : pos.current.page
      const passage = find.query === tab.intent?.search ? tab.intent.passage : undefined
      const targetPage = Math.min(pdf.numPages, startPage)
      // Scanned pages have no text layer; search their OCR text so matches can still be navigated to.
      const ocrText = new Map((await api('ocr:pageTexts', doc.id).catch(() => [])).map((p) => [p.page, p.text]))
      let chosen = false
      setResults({ map, order, done: false })
      setCur(-1)
      for (let i = 1; i <= pdf.numPages; i++) {
        if (cancelled) return
        let text = textCache.current.get(i)
        if (text === undefined) {
          try {
            text = await pageText(await pdf.getPage(i))
          } catch {
            text = ''
          }
          textCache.current.set(i, text)
        }
        const searchable = [text, ocrText.get(i)].filter(Boolean).join('\n')
        const found = findAll(searchable, q, 2000)
        const first = order.length
        if (found.length) {
          map.set(i, found)
          found.forEach((_, k) => order.push([i, k]))
        }
        if (cancelled) return
        if (!chosen && (passage ? i === targetPage : order.length)) {
          const local = passage ? passageMatch(searchable, found, passage) : -1
          const k = passage ? (local < 0 ? -1 : first + local) : order.findIndex(([pg]) => pg >= startPage)
          if (k !== -1) {
            chosen = true
            setResults({ map: new Map(map), order: [...order], done: false })
            goToMatch(k, order)
          }
        }
        if (i % 10 === 0 || i === pdf.numPages) setResults({ map: new Map(map), order: [...order], done: i === pdf.numPages })
      }
      if (!chosen && !cancelled) {
        if (passage) reportMissingPassage(passage)
        else if (order.length) goToMatch(0, order)
      }
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, find.query, find.open, tab.intent, ocrRevision])

  const openHighlight = useCallback(
    (h: Highlight) => {
      if (!h.page) return
      const el = scrollRef.current
      const visible =
        mode === 'single'
          ? page === h.page
          : Boolean(el && layout && layout.tops[h.page - 1] < el.scrollTop + el.clientHeight && layout.tops[h.page - 1] + (sizes?.[h.page - 1][1] ?? 0) * scale > el.scrollTop)
      if (!visible) goToPage(h.page)
      setFocus((f) => ({ id: h.id, nonce: (f?.nonce ?? 0) + 1 }))
    },
    [mode, page, layout, sizes, scale, goToPage]
  )

  useEffect(() => {
    const id = tab.intent?.highlightId
    if (!id || !pdf || !layout) return
    const h = highlights.find((x) => x.id === id)
    if (h) openHighlight(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.intent?.nonce, pdf, Boolean(layout), highlights.length > 0])

  // Text selection in the text layers → offer to highlight it. A selection may run over several pages.
  const onMouseUp = useCallback(() => {
    session.activity()
    setTimeout(() => {
      const sel = document.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) return
      const range = sel.getRangeAt(0)
      const layerOf = (n: Node): HTMLElement | null => (n.nodeType === Node.TEXT_NODE ? n.parentElement : (n as HTMLElement))?.closest<HTMLElement>('.textLayer') ?? null
      const pageOf = (el: HTMLElement): number => Number(el.closest<HTMLElement>('[data-page]')?.dataset.page)
      const a = layerOf(range.startContainer)
      const b = layerOf(range.endContainer)
      if (!a || !b || !scrollRef.current) return
      const ocr = a.hasAttribute('data-ocr-layer')
      if (ocr !== b.hasAttribute('data-ocr-layer')) return
      const first = pageOf(a)
      const last = pageOf(b)
      if (!first || !last || last < first) return
      if (last - first + 1 > MAX_HIGHLIGHT_PAGES) {
        toast.info(tx('A highlight can span at most {count} pages. Select fewer pages.', { count: MAX_HIGHLIGHT_PAGES }))
        return
      }
      const layers: Array<{ page: number; layer: HTMLElement }> = []
      for (let n = first; n <= last; n++) {
        const layer = n === first ? a : n === last ? b : scrollRef.current.querySelector<HTMLElement>(`[data-page="${n}"] .textLayer${ocr ? '[data-ocr-layer]' : ':not([data-ocr-layer])'}`)
        // A page in the middle that is not on screen has no text layer yet: its text would be left out silently.
        if (!layer) {
          toast.info(tx('Some of the selected pages are not loaded. Select fewer pages at a time.'))
          return
        }
        layers.push({ page: n, layer })
      }
      const res = anchorFromPages(layers, range)
      if (!res) return
      if (res.text.length > 20_000 || JSON.stringify(res.anchor).length > 16_000) {
        toast.info(tx('This selection is too long to highlight. Select less text.'))
        return
      }
      const r = range.getBoundingClientRect()
      const selection = selectedSpeechText(range, layers.map(({ layer }) => layer))
      setToolbar({ mode: 'create', page: res.page, anchor: res.anchor, text: res.text, selection, rect: { left: r.left, top: r.top, bottom: r.bottom, width: r.width } })
    }, 0)
  }, [session])

  // A page shows its part of a highlight that spans pages; editing works on the whole highlight.
  const onHighlightClick = useCallback((h: Highlight, r: DOMRect) => {
    const whole = highlightsRef.current.find((x) => x.id === h.id) ?? h
    setToolbar({ mode: 'edit', highlight: whole, rect: { left: r.left, top: r.top, bottom: r.bottom, width: r.width } })
  }, [])

  const onReveal = useCallback((rect: DOMRect) => {
    const el = scrollRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    if (rect.top < box.top + 48 || rect.bottom > box.bottom - 32) el.scrollTop += rect.top - box.top - el.clientHeight / 3
    if (rect.left < box.left || rect.right > box.right) el.scrollLeft += rect.left - box.left - el.clientWidth / 3
  }, [])

  const closeFind = useCallback(() => {
    setFind((f) => ({ ...f, open: false }))
    clearHighlights(owner)
    scrollRef.current?.focus()
  }, [owner])

  /* ---------------------------------------------------------------- commands & keys */
  const zoomInShortcut = useShortcutLabel('zoomIn')
  const zoomOutShortcut = useShortcutLabel('zoomOut')
  const cmds = useRef({ zoomBy, setZoom, goToPage, addBookmark, page, numPages, mode, defaultZoom: settings.readerZoom })
  cmds.current = { zoomBy, setZoom, goToPage, addBookmark, page, numPages, mode, defaultZoom: settings.readerZoom }
  // Links inside the document (stable, so pages are not re-rendered when the current page changes).
  const onLinkPage = useCallback((to: number | 'next' | 'prev' | 'first' | 'last') => {
    const c = cmds.current
    c.goToPage(to === 'next' ? c.page + 1 : to === 'prev' ? c.page - 1 : to === 'first' ? 1 : to === 'last' ? c.numPages : to)
  }, [])
  useEffect(
    () =>
      registerReader(tab.id, {
        zoomIn: () => cmds.current.zoomBy(1),
        zoomOut: () => cmds.current.zoomBy(-1),
        zoomReset: () => cmds.current.setZoom(cmds.current.defaultZoom),
        find: () => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 })),
        nextPage: () => cmds.current.goToPage(cmds.current.page + 1),
        prevPage: () => cmds.current.goToPage(cmds.current.page - 1),
        firstPage: () => cmds.current.goToPage(1),
        lastPage: () => cmds.current.goToPage(cmds.current.numPages),
        usesDefaultPageKey: (key) => key !== 'Shift+Space' && (cmds.current.mode === 'single' || !['PageUp', 'PageDown', 'Space'].includes(key)),
        addBookmark: () => void cmds.current.addBookmark()
      }),
    [tab.id]
  )


  // Ctrl + mouse wheel zoom.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let raf = 0
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const f = scale / PT
        setZoom(clamp(Math.round(f * (e.deltaY < 0 ? 1.12 : 1 / 1.12) * 100) / 100, 0.25, 5))
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [scale, setZoom, pdf])

  /* ---------------------------------------------------------------- render */
  if (locked) {
    return (
      <div className="flex h-full flex-col">
        <ReaderToolbar doc={doc} percent={0} panelOpen={false} onTogglePanel={() => undefined} onFind={() => undefined} onBookmark={() => undefined} />
        <PasswordPrompt
          wrong={locked === 'wrong'}
          onSubmit={(value) => {
            passwords.set(doc.id, value)
            setReload((n) => n + 1)
          }}
          onOpenExternal={() => void openExternal(doc.id)}
        />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex h-full flex-col">
        <ReaderToolbar doc={doc} percent={0} panelOpen={false} onTogglePanel={() => undefined} onFind={() => undefined} onBookmark={() => undefined} />
        <EmptyState
          icon={<FileWarning />}
          title={tx('This PDF could not be opened')}
          action={
            <>
              <Button onClick={() => setReload((n) => n + 1)}>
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

  const zoomLabel = `${Math.round((scale / PT) * 100)}%`
  const visible: number[] = []
  if (layout && pdf) {
    // Clamp: the initial range is a guess made before the first measurement (short PDFs have < 3 pages).
    if (mode === 'single') visible.push(clamp(page, 1, numPages))
    else for (let i = Math.max(0, range[0]); i <= Math.min(range[1], numPages - 1); i++) visible.push(i + 1)
  }
  const contentW = Math.max(box.w, (layout?.maxW ?? 0) + PAD_X * 2)
  const singleH = sizes && mode === 'single' ? sizes[page - 1][1] * scale + PAD_Y * 2 : 0
  const curPage = cur >= 0 ? results.order[cur]?.[0] : undefined
  const curIdx = cur >= 0 ? results.order[cur]?.[1] : undefined

  const center = (
    <>
      <ToolButton label={tx('Previous page')} shortcut="←" onClick={() => goToPage(page - 1)} disabled={!pdf || page <= 1}>
        <ChevronLeft size={16} />
      </ToolButton>
      <form
        className="flex items-center gap-1.5 text-xs text-muted"
        onSubmit={(e) => {
          e.preventDefault()
          const n = parseInt(pageInput, 10)
          if (!Number.isNaN(n)) goToPage(n)
          else setPageInput(String(page))
          scrollRef.current?.focus()
        }}
      >
        <input
          value={pageInput}
          onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={() => setPageInput(String(page))}
          onFocus={(e) => e.currentTarget.select()}
          aria-label={tx('Page number')}
          className="h-6 w-11 rounded border border-line bg-bg text-center text-xs tabular-nums text-fg outline-none focus:border-accent/60"
        />
        <span className="tabular-nums">/ {numPages || '–'}</span>
      </form>
      <ToolButton label={tx('Next page')} shortcut="→" onClick={() => goToPage(page + 1)} disabled={!pdf || page >= numPages}>
        <ChevronRight size={16} />
      </ToolButton>
      <ToolbarDivider />
      <ToolButton tour="reader-size" label={tx('Zoom out')} shortcut={zoomOutShortcut} onClick={() => zoomBy(-1)}>
        <Minus size={15} />
      </ToolButton>
      <Dropdown>
        <DropdownTrigger asChild>
          <button className="h-7 min-w-[54px] rounded-md px-1.5 text-xs tabular-nums text-muted hover:bg-hover hover:text-fg">{zoomLabel}</button>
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
          {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((z) => (
            <DropdownItem key={z} onSelect={() => setZoom(z)} shortcut={zoom === z ? '✓' : undefined}>
              {z * 100}%
            </DropdownItem>
          ))}
        </DropdownContent>
      </Dropdown>
      <ToolButton label={tx('Zoom in')} shortcut={zoomInShortcut} onClick={() => zoomBy(1)}>
        <Plus size={15} />
      </ToolButton>
      <ToolbarDivider />
      <ToolButton label={mode === 'continuous' ? tx('Single page mode') : tx('Continuous scroll mode')} onClick={() => setMode(mode === 'continuous' ? 'single' : 'continuous')}>
        {mode === 'continuous' ? <Rows3 size={15} /> : <StickyNote size={15} />}
      </ToolButton>
    </>
  )

  return (
    <div className="flex h-full flex-col">
      <ReaderToolbar
        doc={doc}
        speechSource={{
          roots: (number) => {
            const rendered = scrollRef.current?.querySelector(`[data-page="${number}"]`)
            return Array.from(rendered?.querySelectorAll<HTMLElement>('.textLayer') ?? []).reverse()
          },
          reveal: (number) => { if (pos.current.page !== number) goToPage(number) }
        }}
        percent={percent}
        center={center}
        onRotate={(degrees) => useTabs.getState().updateState(tab.id, { rotation: (rotation + degrees + 360) % 360 })}
        panelOpen={panel !== null}
        onTogglePanel={() => setPanel(panel ? null : outline && outline.length ? 'outline' : 'bookmarks')}
        onFind={() => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 }))}
        onBookmark={() => void addBookmark()}
      />
      <OcrBanner doc={doc} />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          {find.open && (
            <FindBar
              query={find.query}
              onQuery={(q) => setFind((f) => ({ ...f, query: q }))}
              total={results.order.length}
              current={Math.max(0, cur)}
              searching={!results.done}
              onNext={() => goToMatch(cur + 1, results.order)}
              onPrev={() => goToMatch(cur - 1, results.order)}
              onClose={closeFind}
              focusNonce={find.focus}
            />
          )}
          <div
            ref={scrollRef}
            tabIndex={-1}
            onScroll={onScroll}
            onMouseUp={onMouseUp}
            data-page-tone={settings.pdfPageTone}
            style={{ background: look.pdfCanvas }}
            className="absolute inset-0 overflow-auto outline-none"
          >
            {!pdf ? (
              <div className="flex h-full items-center justify-center">
                <Spinner className="size-5" />
              </div>
            ) : (
              <div className="relative" style={{ width: contentW, height: mode === 'single' ? singleH : layout?.total ?? 0 }}>
                {visible.map((num) => {
                  const w = sizes![num - 1][0] * scale
                  const h = sizes![num - 1][1] * scale
                  return (
                    <PdfPage
                      key={num}
                      docId={doc.id}
                      revision={doc.modifiedAt}
                      query={find.query}
                      pdf={pdf}
                      num={num}
                      scale={scale}
                      top={mode === 'single' ? PAD_Y : layout!.tops[num - 1]}
                      left={Math.max(PAD_X, (contentW - w) / 2)}
                      width={w}
                      rotation={rotation}
                      height={h}
                      owner={owner + num}
                      matches={find.open ? results.map.get(num) : undefined}
                      currentIdx={curPage === num && curIdx !== undefined ? curIdx : null}
                      revealNonce={curPage === num ? reveal : 0}
                      onSize={onSize}
                      onReveal={onReveal}
                      highlights={byPage.get(num)}
                      focus={focus && byPage.get(num)?.some((h) => h.id === focus.id) ? focus : null}
                      onHighlightClick={onHighlightClick}
                      onLinkPage={onLinkPage}
                    />
                  )
                })}
              </div>
            )}
          </div>
        </div>
        {panel && (
          <SidePanel
            docId={doc.id}
            annotationTarget={tab.intent?.annotation ? { ...tab.intent.annotation, nonce: tab.intent.nonce } : undefined}
            tab={panel}
            onTab={setPanel}
            onClose={() => setPanel(null)}
            outline={outline}
            onOutline={(e) => e.page && goToPage(e.page)}
            bookmarksNonce={bmNonce}
            onAddBookmark={() => void addBookmark()}
            onOpenBookmark={(b) => b.page && goToPage(b.page, b.position ?? 0)}
            describeBookmark={(b) => tx('Page {page}', { page: b.page ?? '?' })}
            highlights={highlights}
            onOpenHighlight={openHighlight}
            onUpdateHighlight={(id, patch) => void updateHighlight(id, patch)}
            onRemoveHighlight={(id) => void removeHighlight(id)}
            describeHighlight={(h) => {
              const to = pdfHighlightLastPage(h.location)
              return to ? tx('Pages {from}–{to}', { from: h.page ?? '?', to }) : tx('Page {page}', { page: h.page ?? '?' })
            }}
          />
        )}
      </div>
      {toolbar?.mode === 'create' && (
        <HighlightToolbar
          mode="create"
          rect={toolbar.rect}
          text={toolbar.text}
          onRead={() => {
            useUi.getState().showReadAloud({ docId: doc.id, page: toolbar.page, name: doc.title || doc.name, selection: toolbar.selection })
            document.getSelection()?.removeAllRanges()
          }}
          onClose={() => setToolbar(null)}
          onCreate={(color, note) => {
            void addHighlight({ page: toolbar.page, location: JSON.stringify(toolbar.anchor), text: toolbar.text, color, note })
            document.getSelection()?.removeAllRanges()
            setToolbar(null)
          }}
        />
      )}
      {toolbar?.mode === 'edit' && (
        <HighlightToolbar
          mode="edit"
          rect={toolbar.rect}
          highlight={toolbar.highlight}
          onClose={() => setToolbar(null)}
          onUpdate={(patch) => {
            void updateHighlight(toolbar.highlight.id, patch)
            setToolbar(null)
          }}
          onDelete={() => {
            void removeHighlight(toolbar.highlight.id)
            setToolbar(null)
          }}
        />
      )}
    </div>
  )
}
