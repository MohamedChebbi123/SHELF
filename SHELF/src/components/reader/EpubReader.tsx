import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ePub from 'epubjs'
import './epubLeakFix'
import { BookX, ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, RotateCw, Type } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openExternal } from '@/lib/actions'
import { isFocusedReader, registerReader } from '@/lib/readerBus'
import { handleAppShortcut, useShortcutLabel } from '@/hooks/useShortcuts'
import { collectText, findAll, normalizeQuery, passageMatch, rangesFor } from '@/lib/textMatch'
import { reportMissingPassage } from '@/lib/readerLinks'
import { clamp, cn } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs, type Tab } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Popover } from 'radix-ui'
import { RangeRow } from './ReaderRange'
import { EmptyState, Segmented, Spinner } from '@/components/ui/misc'
import { FindBar } from './FindBar'
import { HighlightToolbar, type ToolbarAnchor } from './HighlightToolbar'
import { selectedSpeechText } from '@/lib/speechText'
import { ReaderToolbar, ToolButton, ToolbarDivider } from './ReaderToolbar'
import { SidePanel, useReaderPanel, type OutlineEntry } from './SidePanel'
import { useHighlights } from './useHighlights'
import { useProgressSaver } from './useProgressSaver'
import { useReadingSession } from './useReadingSession'
import { READER_FONT_OPTIONS, READER_THEME_OPTIONS, useReaderLook, type ReaderLook } from './readerAppearance'
import { EPUB_FONT_WEIGHTS, HIGHLIGHT_HEX, type DocumentRecord, type EpubAppearance, type EpubFontWeight, type Highlight, type HighlightColor } from '@shared/types'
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
  q: { clear(): void }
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
  opened: Promise<unknown>
  ready: Promise<void>
  loaded: { navigation: Promise<{ toc: NavEntry[] }> }
  spine: { spineItems: EpubSection[]; get(target: string | number): EpubSection | null }
  renderTo(el: HTMLElement, opts: object): EpubRendition
  load: (path: string) => Promise<unknown>
  destroy(): void
}

const fontWeights = { regular: 400, medium: 500, semibold: 600, bold: 700 } as const

/** Stylesheet injected into every rendered chapter (reader appearance; book scripts never run). */
function themeCss(look: ReaderLook, lineHeight: number, paragraph: number, align: 'left' | 'justify', weight: EpubFontWeight, scale: number): string {
  const t = look.palette
  const force = look.isDark
  return `
    html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
    body { line-height: ${lineHeight} !important; ${look.font ? `font-family: ${look.font} !important;` : ''} font-weight: var(--shelf-reading-weight, 400); }
    p, li, blockquote, dd, dt, td, th, div, span { line-height: inherit !important; }
    ${weight === 'theme' ? '' : `body, p, li, blockquote, dd, dt, td { font-weight: ${fontWeights[weight]} !important; }`}
    ${scale === 1 ? '' : `html body :is(p, li, blockquote, dd, dt, td) { font-size: ${scale}rem !important; }
      html body :is(p, li, blockquote, dd, dt, td) :is(span, a, em, strong, b, i) { font-size: inherit !important; }`}
    p { margin-bottom: ${paragraph}em !important; text-align: ${align === 'left' ? 'start' : align} !important; }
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
  const defaults = useApp((s) => s.settings)
  const bookKey = `${doc.id}:${doc.addedAt}`
  const bookAppearance = defaults.epubBooks[bookKey]
  const settings = { ...defaults, ...bookAppearance }
  const [scope, setScope] = useState<'book' | 'all'>(bookAppearance ? 'book' : 'all')
  const controls = scope === 'book' ? settings : defaults
  const hostRef = useRef<HTMLDivElement>(null)
  const bookRef = useRef<EpubBook | null>(null)
  const rendRef = useRef<EpubRendition | null>(null)
  const scrollTurn = useRef<EpubRendition | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [toc, setToc] = useState<OutlineEntry[] | null>(null)
  const [loc, setLoc] = useState<{ chapter: number; total: number; page: number; pages: number; percent: number; href: string; atStart: boolean; atEnd: boolean } | null>(
    null
  )
  const [panel, setPanel] = useReaderPanel(tab.intent)
  const [bmNonce, setBmNonce] = useState(0)
  const previousScale = typeof tab.state.zoom === 'number' ? tab.state.zoom : 1
  const scale = settings.epubTextScale ?? previousScale
  const [find, setFind] = useState({ open: false, query: '', focus: 0 })
  const [results, setResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [cur, setCur] = useState(0)
  const [toolbar, setToolbar] = useState<
    (ToolbarAnchor & { mode: 'create'; cfi: string; text: string; chapter: number; range: Range }) | (ToolbarAnchor & { mode: 'edit'; highlight: Highlight }) | null
  >(null)
  const saveProgress = useProgressSaver(doc.id)
  const { highlights, add, update: updateHl, remove } = useHighlights(doc.id)
  const percentRef = useRef(0)
  const session = useReadingSession(doc.id, doc.type, tab.id, () => percentRef.current)

  const look = useReaderLook(bookAppearance)
  const css = useMemo(
    () => themeCss(look, look.lineHeight, look.paragraph, look.align, settings.epubFontWeight, scale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [look.palette, look.font, look.isDark, look.lineHeight, look.paragraph, look.align, settings.epubFontWeight, scale]
  )
  const cssRef = useRef(css)
  cssRef.current = css

  /* ---------------------------------------------------------------- open the book */
  useEffect(() => {
    let cancelled = false
    let book: EpubBook | null = null
    let opening = false
    let readyTimer: ReturnType<typeof setTimeout> | null = null
    const disposeBook = (): void => {
      try {
        book?.destroy()
      } catch {
        /* already torn down */
      }
    }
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
        opening = true
        try {
          await Promise.race([
            Promise.all([book.ready, book.opened]),
            new Promise((_, reject) => {
              readyTimer = setTimeout(() => reject(new Error(tx('This EPUB could not be read — it may be malformed.'))), 12_000)
            })
          ])
        } finally {
          opening = false
          if (readyTimer) clearTimeout(readyTimer)
          if (cancelled) disposeBook()
        }
        if (cancelled) return
        if (!book.spine.spineItems.length) throw new Error(tx('This EPUB has no readable chapters.'))
        const rendition = book.renderTo(hostRef.current, {
          width: '100%',
          height: '100%',
          flow: settings.epubFlow === 'scrolled' ? 'scrolled-doc' : 'paginated',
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
          if (cancelled) return
          const total = book!.spine.spineItems.length
          const { index, displayed, cfi, href } = l.start
          const within = displayed.total > 1 ? (displayed.page - 1) / displayed.total : 0
          const percent = l.atEnd && index === total - 1 ? 1 : clamp((index + within) / total, 0, 1)
          percentRef.current = percent
          setLoc({ chapter: index + 1, total, page: displayed.page, pages: displayed.total, percent, href, atStart: l.atStart, atEnd: l.atEnd })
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
            setToolbar({ mode: 'create', cfi: cfiRange, text, chapter, range: range.cloneRange(), rect: { left: r.left + ox, top: r.top + oy, bottom: r.bottom + oy, width: r.width } })
          } catch {
            /* selection vanished */
          }
        }) as never)
        rendition.on('keydown', ((event: KeyboardEvent) => {
          if (isFocusedReader(tab.id)) handleAppShortcut(event)
          session.activity()
        }) as never)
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
            if (cancelled) return
            await rendition.display(target)
            if (cancelled) return
            const l = rendition.currentLocation()
            if (!cancelled && l && within !== undefined) {
              const expected = Math.round(within * l.start.displayed.total) + 1
              if (l.start.displayed.page < expected && l.start.displayed.page < l.start.displayed.total) await rendition.next()
            }
          }
        } catch {
          if (!cancelled) await rendition.display()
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
      // Let EPUB.js finish loading metadata and assets before destroying a book closed during startup.
      // Once a rendition exists, clear pending work before destroying it.
      if (!opening) {
        rendRef.current?.q.clear()
        disposeBook()
      }
      rendRef.current = null
      bookRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, reload])

  // Reflow live, then return to the location captured before the first adjustment.
  const reflowLocation = useRef<string | undefined>(undefined)
  useEffect(() => {
    const rendition = rendRef.current
    if (!rendition || !ready) return
    reflowLocation.current ??= rendition.currentLocation()?.start.cfi
    rendition.themes.fontSize(`${Math.round(scale * 100)}%`)
    rendition.getContents().forEach((c) => c.addStylesheetCss(css, 'shelf'))
    const timer = setTimeout(() => {
      const target = reflowLocation.current
      reflowLocation.current = undefined
      if (target && rendRef.current === rendition) void rendition.display(target).catch(() => undefined)
    }, 180)
    return () => clearTimeout(timer)
  }, [css, ready, scale])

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
  const pageStep = useCallback(async (dir: 1 | -1) => {
    const r = rendRef.current
    if (!r || scrollTurn.current === r) return
    try {
      if (settings.epubFlow === 'paginated') {
        await (dir === 1 ? r.next() : r.prev())
        return
      }

      const viewport = hostRef.current?.querySelector<HTMLElement>('.epub-container')
      if (!viewport || !viewport.clientHeight) return
      const end = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      const remaining = dir === 1 ? end - viewport.scrollTop : viewport.scrollTop
      if (remaining > 1) {
        // Keep a few lines in view for context between screens.
        viewport.scrollTop += dir * Math.max(1, Math.round(viewport.clientHeight * 0.9))
        return
      }

      const location = r.currentLocation()
      if (!location || (dir === 1 ? location.atEnd : location.atStart)) return
      scrollTurn.current = r
      await (dir === 1 ? r.next() : r.prev())
      if (dir === -1 && rendRef.current === r && r.currentLocation()?.start.index !== location.start.index) {
        viewport.scrollTop = viewport.scrollHeight
      }
    } catch {
      if (rendRef.current === r) toast.error(tx('That location could not be opened.'))
    } finally {
      if (scrollTurn.current === r) scrollTurn.current = null
    }
  }, [settings.epubFlow])


  const updateBook = useCallback((patch: EpubAppearance): void => {
    const app = useApp.getState()
    const { epubBooks } = app.settings
    void app.updateSettings({ epubBooks: { ...epubBooks, [bookKey]: { ...epubBooks[bookKey], ...patch } } })
  }, [bookKey])
  const update = (patch: EpubAppearance): void => {
    if (scope === 'book') updateBook(patch)
    else void useApp.getState().updateSettings(patch)
  }
  const resetBookAppearance = (): void => {
    const app = useApp.getState()
    const epubBooks = { ...app.settings.epubBooks }
    delete epubBooks[bookKey]
    void app.updateSettings({ epubBooks })
    useTabs.getState().updateState(tab.id, { zoom: undefined })
  }
  const setZoom = useCallback((z: number): void => {
    updateBook({ epubTextScale: clamp(Math.round(z * 100) / 100, 0.5, 3) })
  }, [updateBook])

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
  }, [doc.id, toc, setPanel])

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
        if (rendRef.current !== r || searchMark.current !== list[i].cfi) return
        try {
          r.annotations.add('highlight', list[i].cfi, {}, undefined, 'shelf-search', { fill: '#f97316', 'fill-opacity': '0.45' })
        } catch {
          /* ignore */
        }
      }).catch(() => undefined)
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
      const startChapter = find.query === tab.intent?.search && tab.intent.page
        ? tab.intent.page - 1
        : rendRef.current?.currentLocation()?.start.index ?? 0
      let shown = false
      const passage = find.query === tab.intent?.search ? tab.intent.passage : undefined
      const targetChapter = Math.min(startChapter, book.spine.spineItems.length - 1)
      if (passage) {
        const target = book.spine.get(targetChapter)
        if (target) await go(target.href)
      }
      for (const section of book.spine.spineItems) {
        if (cancelled) return
        let preferred = -1
        try {
          await section.load(book.load.bind(book))
          const body = section.document?.body ?? section.document?.documentElement
          if (body) {
            const map = collectText(body, true)
            const matches = findAll(map.text, q, 500)
            const local = passage && section.index === targetChapter ? passageMatch(map.text, matches, passage) : -1
            const ranges = rangesFor(map, matches)
            ranges.forEach((range, k) => {
              const [s, e] = matches[k]
              const excerpt = map.text.slice(Math.max(0, s - 40), Math.min(map.text.length, e + 60)).replace(/\s+/g, ' ')
              try {
                const cfi = section.cfiFromRange(range)
                if (k === local) preferred = out.length
                out.push({ cfi, excerpt, chapter: section.index + 1 })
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
        if (!shown && (passage ? preferred !== -1 : out.length && section.index >= startChapter)) {
          shown = true
          const k = passage ? preferred : out.findIndex((r) => r.chapter - 1 >= startChapter)
          setResults([...out])
          showResult(k === -1 ? 0 : k, out)
        }
      }
      if (cancelled) return
      setResults(out)
      setSearching(false)
      if (!shown) {
        if (passage) reportMissingPassage(passage)
        else if (out.length) showResult(0, out)
      }
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(t)
      setSearching(false)
    }
  }, [find.query, find.open, ready, showResult, go, tab.intent])

  /* ---------------------------------------------------------------- commands */
  const zoomInShortcut = useShortcutLabel('zoomIn')
  const zoomOutShortcut = useShortcutLabel('zoomOut')
  const cmds = useRef({ setZoom, scale, addBookmark, pageStep })
  cmds.current = { setZoom, scale, addBookmark, pageStep }
  useEffect(
    () =>
      registerReader(tab.id, {
        zoomIn: () => cmds.current.setZoom(cmds.current.scale + 0.05),
        zoomOut: () => cmds.current.setZoom(cmds.current.scale - 0.05),
        zoomReset: () => cmds.current.setZoom(1),
        find: () => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 })),
        nextPage: () => cmds.current.pageStep(1),
        prevPage: () => cmds.current.pageStep(-1),
        usesDefaultPageKey: (key) => !key.endsWith('Space'),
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
      <ToolButton tour="reader-size" label={tx('Smaller text')} shortcut={zoomOutShortcut} onClick={() => setZoom(scale - 0.05)}>
        <Minus size={15} />
      </ToolButton>
      <button onClick={() => setZoom(1)} title={tx('Reset zoom')} className="h-7 min-w-[46px] rounded-md px-1.5 text-xs tabular-nums text-muted hover:bg-hover hover:text-fg">
        {Math.round(scale * 100)}%
      </button>
      <ToolButton label={tx('Larger text')} shortcut={zoomInShortcut} onClick={() => setZoom(scale + 0.05)}>
        <Plus size={15} />
      </ToolButton>
    </>
  )
  const weightLabels: Record<EpubFontWeight, string> = {
    theme: tx('Theme'),
    regular: tx('Regular weight'),
    medium: tx('Medium weight'),
    semibold: tx('Semibold'),
    bold: tx('Bold weight')
  }
  const right = (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon-sm" data-tour="reader-appearance" aria-label={tx('Reading appearance')} title={tx('Reading appearance')}>
          <Type size={15} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={tx('Reading appearance')}
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 max-h-[min(560px,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-line-strong bg-elevated p-3 text-fg shadow-pop animate-pop-in"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <Segmented size="sm" value={scope} onChange={setScope} options={[
              { value: 'book', label: tx('This book') },
              { value: 'all', label: tx('All books') }
            ]} />
            {scope === 'book' && <Button size="sm" variant="ghost" disabled={!bookAppearance && tab.state.zoom === undefined} onClick={resetBookAppearance}>{tx('Reset to default')}</Button>}
          </div>
          <RangeRow label={tx('Text size')} value={Math.round((controls.epubTextScale ?? (scope === 'book' ? previousScale : 1)) * 100)} min={50} max={300} step={1} format={(v) => `${v}%`} onChange={(v) => update({ epubTextScale: v / 100 })} />
          <label className="mb-3 flex items-center justify-between gap-2 px-1 text-xs text-muted">
            {tx('Font weight')}
            <select
              value={controls.epubFontWeight}
              onChange={(e) => {
                const weight = EPUB_FONT_WEIGHTS.find((option) => option === e.target.value)
                if (weight) void update({ epubFontWeight: weight })
              }}
              className="rounded-md border border-line bg-surface px-2 py-1 text-fg"
            >
              {EPUB_FONT_WEIGHTS.map((weight) => <option key={weight} value={weight}>{weightLabels[weight]}</option>)}
            </select>
          </label>
          <p className="px-1 pb-1 text-xs text-muted">{tx('Font')}</p>
          <div className="px-1 pb-2">
            <Segmented size="sm" value={controls.readerFont} onChange={(v) => void update({ readerFont: v })} options={READER_FONT_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
          </div>
          <RangeRow label={tx('Line spacing')} value={controls.readerLineHeight} min={1.1} max={2.4} step={0.05} format={(v) => v.toFixed(2)} onChange={(readerLineHeight) => void update({ readerLineHeight })} />
          <RangeRow label={tx('Paragraph spacing')} value={controls.readerParagraphSpacing} min={0} max={2.5} step={0.05} format={(v) => `${v.toFixed(2)}em`} onChange={(readerParagraphSpacing) => void update({ readerParagraphSpacing })} />
          <RangeRow label={tx('Reading width')} value={controls.readerWidth} min={480} max={1400} step={1} format={(v) => `${v}px`} onChange={(readerWidth) => void update({ readerWidth })} />
          <p className="px-1 pb-1 text-xs text-muted">{tx('Alignment')}</p>
          <div className="px-1 pb-2">
            <Segmented
              size="sm"
              value={controls.readerAlign}
              onChange={(readerAlign) => void update({ readerAlign })}
              options={[
                { value: 'left', label: tx('Start of line') },
                { value: 'justify', label: tx('Justified') }
              ]}
            />
          </div>
          <p className="px-1 pb-1 text-xs text-muted">{tx('Theme')}</p>
          <div className="px-1 pb-2">
            <Segmented size="sm" value={controls.readerTheme} onChange={(v) => void update({ readerTheme: v })} options={READER_THEME_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
          </div>
          <p className="px-1 pb-1 text-xs text-muted">{tx('Layout')}</p>
          <div className="px-1">
            <Segmented
              size="sm"
              value={controls.epubFlow}
              onChange={(v) => void update({ epubFlow: v })}
              options={[
                { value: 'paginated', label: tx('Pages') },
                { value: 'scrolled', label: tx('Scroll') }
              ]}
            />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )

  const curResult = results[cur]
  return (
    <div className="flex h-full flex-col">
      <ReaderToolbar
        doc={doc}
        percent={loc?.percent ?? 0}
        speechSource={{
          roots: () => rendRef.current?.getContents().map((contents) => contents.document.body) ?? [],
          reveal: async (chapter) => {
            if (rendRef.current?.currentLocation()?.start.index === chapter - 1) return
            const section = bookRef.current?.spine.get(chapter - 1)
            if (section) await go(section.href)
          }
        }}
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
                onClick={() => void pageStep(-1)}
                disabled={!ready || !loc || loc.atStart}
                className="flex w-8 shrink-0 items-center justify-center outline-offset-[-3px] transition-opacity enabled:hover:bg-black/5 enabled:hover:opacity-100 enabled:focus-visible:opacity-100 disabled:opacity-25"
                style={{ color: look.palette.fg }}
              >
                <ChevronLeft size={22} />
              </button>
            )}
            <div ref={hostRef} className={cn('min-w-0 flex-1', settings.epubFlow === 'paginated' ? 'my-6' : '')} />
            {settings.epubFlow === 'paginated' && (
              <button
                aria-label={tx('Next page')}
                onClick={() => void pageStep(1)}
                disabled={!ready || !loc || loc.atEnd}
                className="flex w-8 shrink-0 items-center justify-center outline-offset-[-3px] transition-opacity enabled:hover:bg-black/5 enabled:hover:opacity-100 enabled:focus-visible:opacity-100 disabled:opacity-25"
                style={{ color: look.palette.fg }}
              >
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
            annotationTarget={tab.intent?.annotation ? { ...tab.intent.annotation, nonce: tab.intent.nonce } : undefined}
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
          onRead={() => useUi.getState().showReadAloud({
            docId: doc.id, page: toolbar.chapter, name: doc.title || doc.name, selection: selectedSpeechText(toolbar.range)
          })}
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
