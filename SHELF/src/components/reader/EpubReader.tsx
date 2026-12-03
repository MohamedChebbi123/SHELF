import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ePub from 'epubjs'
import './epubLeakFix'
import { BookX, ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, RotateCw, Type } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openExternal } from '@/lib/actions'
import { isFocusedReader, registerReader } from '@/lib/readerBus'
import { collectText, findAll, normalizeQuery, rangesFor } from '@/lib/textMatch'
import { clamp, cn, isEditableTarget } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs, type Tab } from '@/stores/tabs'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownContent, DropdownLabel, DropdownTrigger } from '@/components/ui/menu'
import { EmptyState, Segmented, Spinner } from '@/components/ui/misc'
import { FindBar } from './FindBar'
import { HighlightToolbar, type ToolbarAnchor } from './HighlightToolbar'
import { ReaderToolbar, ToolButton, ToolbarDivider } from './ReaderToolbar'
import { SidePanel, type OutlineEntry, type PanelTab } from './SidePanel'
import { useHighlights } from './useHighlights'
import { useProgressSaver } from './useProgressSaver'
import { useReadingSession } from './useReadingSession'
import { READER_FONT_OPTIONS, READER_THEME_OPTIONS, useReaderLook, type ReaderLook } from './readerAppearance'
import { HIGHLIGHT_HEX, type DocumentRecord, type Highlight, type HighlightColor } from '@shared/types'
import { t as tx } from '@shared/i18n'

/* epub.js ships incomplete typings; these are the parts Shelf relies on. */
interface EpubLocation {
  start: { cfi: string; href: string; index: number; displayed: { page: number; total: number } }
  atStart: boolean
  atEnd: boolean
}
interface EpubContents {
  document: Document
  window: Window
  addStylesheetCss(css: string, key: string): boolean
  range(cfi: string): Range
}
interface EpubSection {
  index: number
  href: string
  document: Document
  load(request: unknown): Promise<Document>
  unload(): void
  cfiFromRange(range: Range): string
}
interface NavEntry {
  label: string
  href: string
  subitems?: NavEntry[]
}
interface EpubRendition {
  display(target?: string | number): Promise<void>
  next(): Promise<void>
  prev(): Promise<void>
  flow(f: string): void
  resize(w?: number, h?: number): void
  destroy(): void
  on(ev: string, fn: (...a: never[]) => void): void
  getContents(): EpubContents[]
  currentLocation(): EpubLocation | undefined
  themes: { fontSize(size: string): void }
  annotations: {
    add(type: string, cfi: string, data?: object, cb?: (e: MouseEvent) => void, className?: string, styles?: object): unknown
    remove(cfi: string, type: string): void
  }
  hooks: { content: { register(fn: (c: EpubContents) => void): void } }
}
interface EpubBook {
  ready: Promise<void>
  loaded: { navigation: Promise<{ toc: NavEntry[] }> }
  spine: { spineItems: EpubSection[]; get(target: string | number): EpubSection | null }
  renderTo(el: HTMLElement, opts: object): EpubRendition
  load: (path: string) => Promise<unknown>
  destroy(): void
}

/** Stylesheet injected into every rendered chapter (reader appearance; book scripts never run). */
function themeCss(look: ReaderLook, lineHeight: number, paragraph: number, align: 'left' | 'justify'): string {
  const t = look.palette
  const force = look.isDark
  return `
    html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
    body { line-height: ${lineHeight} !important; ${look.font ? `font-family: ${look.font} !important;` : ''} font-weight: var(--shelf-reading-weight, 400); }
    p, li, blockquote, dd, dt, td, th, div, span { line-height: inherit !important; }
    p { margin-bottom: ${paragraph}em !important; text-align: ${align} !important; }
    ${look.font ? 'p, li, blockquote, div, span, td, h1, h2, h3, h4 { font-family: inherit !important; }' : ''}
    ${force ? `body *:not(a):not(img):not(svg):not(image) { color: inherit !important; background-color: transparent !important; border-color: ${t.border} !important; }` : ''}
    a, a * { color: ${t.link} !important; }
    img, svg, image { max-width: 100% !important; ${force ? tx('opacity: 0.92;') : ''} }
    ::selection { background: color-mix(in srgb, ${t.link} 30%, transparent); }
  `
}

const flatToc = (items: NavEntry[], depth = 0, out: OutlineEntry[] = []): OutlineEntry[] => {
  for (const it of items) {
    out.push({ title: it.label.trim() || tx('Untitled'), depth, target: it.href })
    if (it.subitems?.length) flatToc(it.subitems, depth + 1, out)
  }
  return out
}
const stripHash = (h: string): string => h.split('#')[0].replace(/^\.\//, '')

interface SearchResult {
  cfi: string
  excerpt: string
  chapter: number
}

export function EpubReader({ tab, doc }: { tab: Tab; doc: DocumentRecord }) {
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.updateSettings)
  const hostRef = useRef<HTMLDivElement>(null)
  const bookRef = useRef<EpubBook | null>(null)
  const rendRef = useRef<EpubRendition | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [toc, setToc] = useState<OutlineEntry[] | null>(null)
  const [loc, setLoc] = useState<{ chapter: number; total: number; page: number; pages: number; percent: number; href: string; atEnd: boolean } | null>(
    null
  )
  const [panel, setPanel] = useState<PanelTab | null>(null)
  const [bmNonce, setBmNonce] = useState(0)
  const [scale, setScale] = useState(typeof tab.state.zoom === 'number' ? tab.state.zoom : 1)
  const [find, setFind] = useState({ open: false, query: '', focus: 0 })
  const [results, setResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [cur, setCur] = useState(0)
  const [toolbar, setToolbar] = useState<
    (ToolbarAnchor & { mode: 'create'; cfi: string; text: string; chapter: number }) | (ToolbarAnchor & { mode: 'edit'; highlight: Highlight }) | null
  >(null)
  const saveProgress = useProgressSaver(doc.id)
  const { highlights, add, update: updateHl, remove } = useHighlights(doc.id)
  const percentRef = useRef(0)
  const session = useReadingSession(doc.id, doc.type, tab.id, () => percentRef.current)

  const look = useReaderLook()
  const css = useMemo(
    () => themeCss(look, look.lineHeight, look.paragraph, look.align),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [look.palette, look.font, look.isDark, look.lineHeight, look.paragraph, look.align]
  )
  const cssRef = useRef(css)
  cssRef.current = css

  /* ---------------------------------------------------------------- open the book */
  useEffect(() => {
    let cancelled = false
    let book: EpubBook | null = null
    let readyTimer: ReturnType<typeof setTimeout> | null = null
    setReady(false)
    setError(null)
    setToc(null)
    void (async () => {
      try {
        // The indexer already diagnosed malformed / DRM-protected books — report that immediately.
        if (doc.indexStatus === 'failed' && doc.indexError && /EPUB/.test(doc.indexError)) throw new Error(doc.indexError)
        const [data, progress] = await Promise.all([api('docs:epubData', doc.id), api('progress:get', doc.id)])
        if (cancelled || !hostRef.current) return
        if (data.byteLength < 4 || data[0] !== 0x50 || data[1] !== 0x4b) throw new Error(tx('This EPUB file is damaged or is not a valid EPUB archive.'))
        const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
        book = ePub(buffer as unknown as string) as unknown as EpubBook
        try {
          await Promise.race([
            book.ready,
            new Promise((_, reject) => {
              readyTimer = setTimeout(() => reject(new Error(tx('This EPUB could not be read — it may be malformed.'))), 12_000)
            })
          ])
        } finally {
          // Do not keep the (possibly closed) book alive for the rest of the 12 s.
          if (readyTimer) clearTimeout(readyTimer)
        }
        if (cancelled) return
        if (!book.spine.spineItems.length) throw new Error(tx('This EPUB has no readable chapters.'))
        const rendition = book.renderTo(hostRef.current, {
          width: '100%',
          height: '100%',
          flow: useApp.getState().settings.epubFlow === 'scrolled' ? 'scrolled-doc' : 'paginated',
          spread: 'none',
          allowScriptedContent: false
        })
        bookRef.current = book
        rendRef.current = rendition
        rendition.hooks.content.register((c) => c.addStylesheetCss(cssRef.current, 'shelf'))
        // External links: book pages are sandboxed (no popups, no scripts), so epub.js cannot open them and would
        // treat other schemes (javascript:, file:, app protocols) as chapters. Take them over before epub.js does:
        // web and email links go through the app's confirmation; everything else is refused with an explanation.
        // Relative links (chapters, footnotes) are left to epub.js.
        rendition.hooks.content.register((c) => {
          c.document.addEventListener(
            'click',
            (e) => {
              const a = (e.target as Element | null)?.closest?.('a[href]')
              if (!a) return
              const href = (a.getAttribute('href') ?? '').trim()
              if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) return // relative: internal navigation
              e.preventDefault()
              e.stopPropagation()
              if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener')
              else toast.info(tx('Shelf only opens web (http, https) and email links from documents.'))
            },
            true
          )
        })
        rendition.themes.fontSize(`${Math.round(scale * 100)}%`)

        rendition.on('relocated', ((l: EpubLocation) => {
          const total = book!.spine.spineItems.length
          const { index, displayed, cfi, href } = l.start
          const within = displayed.total > 1 ? (displayed.page - 1) / displayed.total : 0
          const percent = l.atEnd && index === total - 1 ? 1 : clamp((index + within) / total, 0, 1)
          percentRef.current = percent
          setLoc({ chapter: index + 1, total, page: displayed.page, pages: displayed.total, percent, href, atEnd: l.atEnd })
          saveProgress({ page: index + 1, scroll: within, percent, location: cfi })
          useTabs.getState().updateState(tab.id, { location: cfi, page: index + 1, scroll: within })
          session.activity()
        }) as never)
        rendition.on('selected', ((cfiRange: string, contents: EpubContents) => {
          try {
            const range = contents.range(cfiRange)
            const text = range.toString().trim()
            if (!text) return
            const frame = contents.window.frameElement?.getBoundingClientRect()
            const r = range.getBoundingClientRect()
            const ox = frame?.left ?? 0
            const oy = frame?.top ?? 0
            const chapter = (rendRef.current?.currentLocation()?.start.index ?? 0) + 1
            setToolbar({ mode: 'create', cfi: cfiRange, text, chapter, rect: { left: r.left + ox, top: r.top + oy, bottom: r.bottom + oy, width: r.width } })
          } catch {
            /* selection vanished */
          }
        }) as never)
        const onKey = ((e: KeyboardEvent) => handleKey(e)) as never
        rendition.on('keydown', onKey)
        rendition.on('click', (() => session.activity()) as never)
        // Clicks inside the book (an iframe) never reach the app: focus this reader's split pane here.
        rendition.on('mousedown', (() => {
          if (useTabs.getState().activeId !== tab.id) useTabs.getState().activate(tab.id)
        }) as never)

        void book.loaded.navigation.then((nav) => !cancelled && setToc(flatToc(nav.toc))).catch(() => !cancelled && setToc([]))

        // Restore: search intent → chapter; otherwise last position.
        const intentChapter = tab.intent?.page
        let target: string | undefined
        let within: number | undefined
        if (intentChapter && book.spine.get(intentChapter - 1)) target = book.spine.get(intentChapter - 1)!.href
        else if (tab.state.location) {
          target = tab.state.location
          within = tab.state.scroll
        } else if (useApp.getState().settings.rememberPosition && progress?.location) {
          target = progress.location
          within = progress.scroll
        }
        try {
          await rendition.display(target)
          if (target?.startsWith('epubcfi(')) {
            // Let injected styles reflow, then settle. A CFI exactly at a page boundary can map to the
            // previous page (epub.js rounding); the saved in-chapter fraction corrects that.
            await new Promise((r) => setTimeout(r, 300))
            if (!cancelled) await rendition.display(target)
            const l = rendition.currentLocation()
            if (!cancelled && l && within !== undefined) {
              const expected = Math.round(within * l.start.displayed.total) + 1
              if (l.start.displayed.page < expected && l.start.displayed.page < l.start.displayed.total) await rendition.next()
            }
          }
        } catch {
          await rendition.display()
        }
        if (!cancelled) setReady(true)
      } catch (e) {
        if (!cancelled) {
          const msg = errorMessage(e)
          setError(/zip|end of central|corrupt|container/i.test(msg) ? tx('This EPUB file is damaged or is not a valid EPUB book.') : msg)
        }
      }
    })()
    return () => {
      cancelled = true
      if (readyTimer) clearTimeout(readyTimer)
      try {
        rendRef.current?.destroy()
        book?.destroy()
      } catch {
        /* already torn down */
      }
      rendRef.current = null
      bookRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, reload])

  // Re-apply reading styles live (theme, spacing, font) to every rendered chapter.
  useEffect(() => {
    rendRef.current?.getContents().forEach((c) => c.addStylesheetCss(css, 'shelf'))
  }, [css, ready])

  useEffect(() => {
    rendRef.current?.themes.fontSize(`${Math.round(scale * 100)}%`)
  }, [scale])

  // Only when the user switches layout (the initial flow is set at render time).
  const appliedFlow = useRef(settings.epubFlow)
  useEffect(() => {
    const r = rendRef.current
    if (!r || !ready || appliedFlow.current === settings.epubFlow) return
    appliedFlow.current = settings.epubFlow
    const cfi = r.currentLocation()?.start.cfi
    r.flow(settings.epubFlow === 'scrolled' ? 'scrolled-doc' : 'paginated')
    if (cfi) void r.display(cfi)
  }, [settings.epubFlow, ready])

  // Keep the layout in sync with the container (side panel, window resizes).
  useLayoutEffect(() => {
    const el = hostRef.current
    if (!el) return
    let t: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t)
      t = setTimeout(() => {
        const r = rendRef.current
        // epub.js creates its view manager only once the first chapter is displayed; resizing before that
        // (or after the book was closed) would throw.
        if (r && (r as unknown as { manager?: unknown }).manager && el.clientWidth && el.clientHeight) {
          try {
            r.resize(el.clientWidth, el.clientHeight)
          } catch {
            /* rendition torn down meanwhile */
          }
        }
      }, 120)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      if (t) clearTimeout(t)
    }
  }, [])

  /* ---------------------------------------------------------------- highlights */
  const drawn = useRef(new Map<number, { cfi: string; color: HighlightColor }>())
  useEffect(() => {
    const r = rendRef.current
    if (!r || !ready) return
    const next = new Map(highlights.map((h) => [h.id, h]))
    for (const [id, d] of drawn.current) {
      const h = next.get(id)
      if (!h || h.color !== d.color) {
        r.annotations.remove(d.cfi, 'highlight')
        drawn.current.delete(id)
      }
    }
    for (const h of highlights) {
      if (drawn.current.has(h.id)) continue
      try {
        r.annotations.add(
          'highlight',
          h.location,
          { id: h.id },
          (e: MouseEvent) => {
            const el = e.target as Element
            const rect = el.getBoundingClientRect()
            const latest = highlightsRef.current.find((x) => x.id === h.id)
            if (latest) setToolbar({ mode: 'edit', highlight: latest, rect: { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width } })
          },
          'shelf-hl',
          { fill: HIGHLIGHT_HEX[h.color], 'fill-opacity': '0.38', 'mix-blend-mode': look.isDark ? 'screen' : 'multiply' }
        )
        drawn.current.set(h.id, { cfi: h.location, color: h.color })
      } catch {
        /* the passage may no longer exist */
      }
    }
  }, [highlights, ready, look.isDark])
  const highlightsRef = useRef(highlights)
  highlightsRef.current = highlights

  /* ---------------------------------------------------------------- navigation */
  const go = useCallback(async (target: string | number) => {
    try {
      await rendRef.current?.display(target)
    } catch {
      toast.error(tx('That location could not be opened.'))
    }
  }, [])
  const chapterStep = useCallback(
    (dir: 1 | -1) => {
      const book = bookRef.current
      const idx = rendRef.current?.currentLocation()?.start.index
      if (!book || idx === undefined) return
      const target = book.spine.get(idx + dir)
      if (target) void go(target.href)
    },
    [go]
  )
  const pageStep = useCallback((dir: 1 | -1) => {
    const r = rendRef.current
    if (!r) return
    void (dir === 1 ? r.next() : r.prev())
  }, [])

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || isEditableTarget(e.target)) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault()
        pageStep(1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        pageStep(-1)
      }
      session.activity()
    },
    [pageStep, session]
  )
  const keyRef = useRef(handleKey)
  keyRef.current = handleKey
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!isFocusedReader(tab.id) || document.querySelector('[role="dialog"],[role="menu"]')) return
      keyRef.current(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab.id])

  const setZoom = useCallback(
    (z: number) => {
      const v = clamp(Math.round(z * 100) / 100, 0.6, 2.4)
      setScale(v)
      useTabs.getState().updateState(tab.id, { zoom: v })
    },
    [tab.id]
  )

  const addBookmark = useCallback(async () => {
    const r = rendRef.current
    const l = r?.currentLocation()
    if (!l) return
    try {
      const chapter = l.start.index + 1
      const title = toc?.find((t) => stripHash(String(t.target)).endsWith(stripHash(l.start.href)) || stripHash(l.start.href).endsWith(stripHash(String(t.target))))?.title ?? ''
      await api('bookmarks:add', { documentId: doc.id, page: chapter, position: Math.round(percentRef.current * 1000) / 1000, location: l.start.cfi, label: title })
      setBmNonce((n) => n + 1)
      toast.success(tx('Bookmark added'), { label: tx('Show'), run: () => setPanel('bookmarks') })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [doc.id, toc])

  /* ---------------------------------------------------------------- search */
  useEffect(() => {
    if (tab.intent?.search) setFind((f) => ({ open: true, query: tab.intent!.search!, focus: f.focus + 1 }))
  }, [tab.intent?.nonce, tab.intent])

  const searchMark = useRef<string | null>(null)
  const showResult = useCallback(
    (k: number, list: SearchResult[]) => {
      if (!list.length) return
      const i = ((k % list.length) + list.length) % list.length
      setCur(i)
      const r = rendRef.current
      if (!r) return
      if (searchMark.current) r.annotations.remove(searchMark.current, 'highlight')
      searchMark.current = list[i].cfi
      void r.display(list[i].cfi).then(() => {
        try {
          r.annotations.add('highlight', list[i].cfi, {}, undefined, 'shelf-search', { fill: '#f97316', 'fill-opacity': '0.45' })
        } catch {
          /* ignore */
        }
      })
    },
    []
  )

  useEffect(() => {
    const q = normalizeQuery(find.query)
    const book = bookRef.current
    if (!find.open || !q || !book || !ready) {
      setResults([])
      if (searchMark.current) rendRef.current?.annotations.remove(searchMark.current, 'highlight')
      searchMark.current = null
      return
    }
    let cancelled = false
    const t = setTimeout(async () => {
      setSearching(true)
      const out: SearchResult[] = []
      const startChapter = rendRef.current?.currentLocation()?.start.index ?? 0
      let shown = false
      for (const section of book.spine.spineItems) {
        if (cancelled) return
        try {
          await section.load(book.load.bind(book))
          const body = section.document?.body ?? section.document?.documentElement
          if (body) {
            const map = collectText(body)
            const matches = findAll(map.text, q, 500)
            const ranges = rangesFor(map, matches)
            ranges.forEach((range, k) => {
              const [s, e] = matches[k]
              const excerpt = map.text.slice(Math.max(0, s - 40), Math.min(map.text.length, e + 60)).replace(/\s+/g, ' ')
              try {
                out.push({ cfi: section.cfiFromRange(range), excerpt, chapter: section.index + 1 })
              } catch {
                /* range without a CFI */
              }
            })
          }
        } catch {
          /* unreadable chapter */
        } finally {
          section.unload()
        }
        if (cancelled) return
        if (!shown && out.length && section.index >= startChapter) {
          shown = true
          const k = out.findIndex((r) => r.chapter - 1 >= startChapter)
          setResults([...out])
          showResult(k === -1 ? 0 : k, out)
        }
      }
      if (cancelled) return
      setResults(out)
      setSearching(false)
      if (!shown && out.length) showResult(0, out)
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
      setSearching(false)
    }
  }, [find.query, find.open, ready, showResult])

  /* ---------------------------------------------------------------- commands */
  const cmds = useRef({ setZoom, scale, addBookmark, pageStep })
  cmds.current = { setZoom, scale, addBookmark, pageStep }
  useEffect(
    () =>
      registerReader(tab.id, {
        zoomIn: () => cmds.current.setZoom(cmds.current.scale + 0.1),
        zoomOut: () => cmds.current.setZoom(cmds.current.scale - 0.1),
        zoomReset: () => cmds.current.setZoom(1),
        find: () => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 })),
        nextPage: () => cmds.current.pageStep(1),
        prevPage: () => cmds.current.pageStep(-1),
        addBookmark: () => void cmds.current.addBookmark()
      }),
    [tab.id]
  )

  // Open a specific highlight requested from the Highlights library.
  useEffect(() => {
    const id = tab.intent?.highlightId
    if (!id || !ready) return
    const h = highlights.find((x) => x.id === id)
    if (h) void go(h.location)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.intent?.nonce, ready, highlights.length > 0])

  const chapterTitle = useMemo(() => {
    if (!loc || !toc) return null
    const href = stripHash(loc.href)
    return toc.find((t) => stripHash(String(t.target)) === href || href.endsWith(stripHash(String(t.target))))?.title ?? null
  }, [loc, toc])

  /* ---------------------------------------------------------------- render */
  if (error) {
    return (
      <div className="flex h-full flex-col">
        <ReaderToolbar doc={doc} percent={0} panelOpen={false} onTogglePanel={() => undefined} onFind={() => undefined} onBookmark={() => undefined} />
        <EmptyState
          icon={<BookX />}
          title={tx('This book could not be opened')}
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

  const bg = look.palette.bg
  const center = (
    <>
      <ToolButton label={tx('Previous chapter')} onClick={() => chapterStep(-1)} disabled={!loc || loc.chapter <= 1}>
        <ChevronLeft size={16} />
      </ToolButton>
      <span className="min-w-[110px] max-w-[220px] truncate px-1 text-center text-xs text-muted" title={chapterTitle ?? undefined}>
        {loc ? chapterTitle ?? tx('Chapter {n} of {total}', { n: loc.chapter, total: loc.total }) : '–'}
      </span>
      <ToolButton label={tx('Next chapter')} onClick={() => chapterStep(1)} disabled={!loc || loc.chapter >= loc.total}>
        <ChevronRight size={16} />
      </ToolButton>
      <ToolbarDivider />
      <ToolButton label={tx('Smaller text')} shortcut="Ctrl+-" onClick={() => setZoom(scale - 0.1)}>
        <Minus size={15} />
      </ToolButton>
      <button onClick={() => setZoom(1)} title={tx('Reset text size (Ctrl+0)')} className="h-7 min-w-[46px] rounded-md px-1.5 text-xs tabular-nums text-muted hover:bg-hover hover:text-fg">
        {Math.round(scale * 100)}%
      </button>
      <ToolButton label={tx('Larger text')} shortcut="Ctrl++" onClick={() => setZoom(scale + 0.1)}>
        <Plus size={15} />
      </ToolButton>
    </>
  )
  const right = (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={tx('Reading appearance')} title={tx('Reading appearance')}>
          <Type size={15} />
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end" className="w-72 p-2">
        <DropdownLabel>{tx('Theme')}</DropdownLabel>
        <div className="px-1 pb-2">
          <Segmented size="sm" value={settings.readerTheme} onChange={(v) => void update({ readerTheme: v })} options={READER_THEME_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
        </div>
        <DropdownLabel>{tx('Layout')}</DropdownLabel>
        <div className="px-1 pb-2">
          <Segmented
            size="sm"
            value={settings.epubFlow}
            onChange={(v) => void update({ epubFlow: v })}
            options={[
              { value: 'paginated', label: tx('Pages') },
              { value: 'scrolled', label: tx('Scroll') }
            ]}
          />
        </div>
        <DropdownLabel>{tx('Font')}</DropdownLabel>
        <div className="px-1 pb-2">
          <Segmented size="sm" value={settings.readerFont} onChange={(v) => void update({ readerFont: v })} options={READER_FONT_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
        </div>
        <label className="block px-1 pb-1">
          <span className="flex justify-between text-xs text-muted">
            Line spacing <span className="tabular-nums text-subtle">{settings.readerLineHeight.toFixed(2)}</span>
          </span>
          <input
            type="range"
            min={1.2}
            max={2.2}
            step={0.05}
            value={settings.readerLineHeight}
            onChange={(e) => void update({ readerLineHeight: Number(e.target.value) })}
            className="mt-1 w-full accent-[var(--accent)]"
          />
        </label>
      </DropdownContent>
    </Dropdown>
  )

  const curResult = results[cur]
  return (
    <div className="flex h-full flex-col">
      <ReaderToolbar
        doc={doc}
        percent={loc?.percent ?? 0}
        center={center}
        right={right}
        panelOpen={panel !== null}
        onTogglePanel={() => setPanel(panel ? null : 'outline')}
        onFind={() => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 }))}
        onBookmark={() => void addBookmark()}
      />
      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1" style={{ background: bg }} onMouseMove={session.activity} onWheel={session.activity}>
          {find.open && (
            <FindBar
              query={find.query}
              onQuery={(q) => setFind((f) => ({ ...f, query: q }))}
              total={results.length}
              current={cur}
              searching={searching}
              onNext={() => showResult(cur + 1, results)}
              onPrev={() => showResult(cur - 1, results)}
              onClose={() => setFind((f) => ({ ...f, open: false }))}
              focusNonce={find.focus}
            />
          )}
          {find.open && curResult && (
            <div className="absolute right-5 top-[52px] z-20 max-w-[380px] rounded-md border border-line bg-elevated px-3 py-2 text-xs text-muted shadow-pop">
              <span className="text-subtle">Chapter {curResult.chapter} · </span>…{curResult.excerpt}…
            </div>
          )}
          {!ready && (
            <div className="absolute inset-0 z-10 flex items-center justify-center">
              <Spinner className="size-5" />
            </div>
          )}
          <div className="absolute inset-0 mx-auto flex" style={{ maxWidth: settings.readerWidth + 220 }}>
            {settings.epubFlow === 'paginated' && (
              <button
                aria-label={tx('Previous page')}
                onClick={() => pageStep(-1)}
                className="group flex w-12 shrink-0 items-center justify-center text-transparent hover:text-muted"
              >
                <ChevronLeft size={22} />
              </button>
            )}
            <div ref={hostRef} className={cn('min-w-0 flex-1', settings.epubFlow === 'paginated' ? 'my-6' : '')} />
            {settings.epubFlow === 'paginated' && (
              <button aria-label={tx('Next page')} onClick={() => pageStep(1)} className="flex w-12 shrink-0 items-center justify-center text-transparent hover:text-muted">
                <ChevronRight size={22} />
              </button>
            )}
          </div>
          {loc && (
            <div className="pointer-events-none absolute inset-x-0 bottom-1.5 text-center text-2xs tabular-nums" style={{ color: look.palette.fg, opacity: 0.45 }}>
              {settings.epubFlow === 'paginated' && loc.pages > 1 ? `${loc.page} / ${loc.pages} · ` : ''}
              {Math.round(loc.percent * 100)}%
            </div>
          )}
        </div>
        {panel && (
          <SidePanel
            docId={doc.id}
            tab={panel}
            onTab={setPanel}
            onClose={() => setPanel(null)}
            outline={toc}
            onOutline={(e) => void go(String(e.target))}
            bookmarksNonce={bmNonce}
            onAddBookmark={() => void addBookmark()}
            onOpenBookmark={(b) => void go(b.location ?? b.page! - 1)}
            describeBookmark={(b) => `${tx('Chapter {n}', { n: b.page ?? '?' })} · ${Math.round((b.position ?? 0) * 100)}%`}
            highlights={highlights}
            onOpenHighlight={(h) => void go(h.location)}
            onUpdateHighlight={(id, patch) => void updateHl(id, patch)}
            onRemoveHighlight={(id) => void remove(id)}
            describeHighlight={(h) => tx('Chapter {n}', { n: h.page ?? '?' })}
          />
        )}
      </div>
      {toolbar?.mode === 'create' && (
        <HighlightToolbar
          mode="create"
          rect={toolbar.rect}
          text={toolbar.text}
          onClose={() => {
            setToolbar(null)
            rendRef.current?.getContents().forEach((c) => c.window.getSelection()?.removeAllRanges())
          }}
          onCreate={(color, note) => {
            void add({ page: toolbar.chapter, location: toolbar.cfi, text: toolbar.text, color, note })
            setToolbar(null)
            rendRef.current?.getContents().forEach((c) => c.window.getSelection()?.removeAllRanges())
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
            void updateHl(toolbar.highlight.id, patch)
            setToolbar(null)
          }}
          onDelete={() => {
            void remove(toolbar.highlight.id)
            setToolbar(null)
          }}
        />
      )}
    </div>
  )
}
