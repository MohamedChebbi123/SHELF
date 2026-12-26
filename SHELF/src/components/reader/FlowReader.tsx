import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { ExternalLink, FileWarning, Minus, Plus, RotateCw, Type } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { openExternal } from '@/lib/actions'
import { registerReader } from '@/lib/readerBus'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { clearHighlights, setHighlights } from '@/lib/highlights'
import { collectText, findAll, normalizeQuery, passageMatch, rangesFor } from '@/lib/textMatch'
import { openShelfLinks, reportMissingPassage } from '@/lib/readerLinks'
import { shelfLinkToken } from '@shared/readerLinks'
import { clamp } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useTabs, type Tab } from '@/stores/tabs'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownContent, DropdownLabel, DropdownTrigger } from '@/components/ui/menu'
import { RangeRow } from './ReaderRange'
import { EmptyState, Segmented, Spinner } from '@/components/ui/misc'
import { FindBar } from './FindBar'
import { ReaderToolbar, ToolButton, ToolbarDivider } from './ReaderToolbar'
import { SidePanel, useReaderPanel, type OutlineEntry } from './SidePanel'
import { anchorFromSelection, parseAnchor, resolveAnchor } from './pdfAnchors'
import { useFlowHighlights } from './useFlowHighlights'
import { DOCX_SCOPE, renderDocx, type RenderedDocx } from './docxRender'
import { renderSlides, SLIDES_SCOPE, type RenderedSlides } from './slidesRender'
import { useProgressSaver } from './useProgressSaver'
import { useReadingSession } from './useReadingSession'
import { READER_FONT_OPTIONS, READER_THEME_OPTIONS, useReaderLook } from './readerAppearance'
import type { DocContent, DocumentRecord, Highlight } from '@shared/types'
import { t as tx } from '@shared/i18n'

/** What the reader shows: converted content from the main process, a Word document laid out as pages, or slides. */
type ReaderContent = DocContent | ({ kind: 'docx' } & RenderedDocx) | ({ kind: 'pptx' } & RenderedSlides)

/** Headings for the outline and bookmark labels: HTML headings, and Word heading paragraphs (role="heading"). */
const HEADINGS = 'h1,h2,h3,h4,[role="heading"][aria-level="1"],[role="heading"][aria-level="2"],[role="heading"][aria-level="3"],[role="heading"][aria-level="4"]'
const headingLevel = (h: Element): number => Number(h.getAttribute('aria-level') ?? h.tagName[1]) || 6
/** A heading's text; a slide title of several paragraphs names itself (aria-label) with its words spaced. */
const headingText = (h: Element): string => (h.getAttribute('aria-label') ?? h.textContent ?? '').trim()

const URI_RE = /^(?:(?:https?|mailto|shelf|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i

/**
 * A relative image address as a shelf://asset path. The address is a URL ("Page%20files/a.png?v=2"), so each part is
 * decoded once and encoded again, and the query and fragment are dropped.
 */
function assetPath(src: string): string {
  return src
    .replace(/[?#].*$/, '')
    .split('/')
    .map((part) => {
      try {
        return encodeURIComponent(decodeURIComponent(part))
      } catch {
        return encodeURIComponent(part)
      }
    })
    .join('/')
}

/** Sanitizes converted HTML; relative images (Markdown, saved web pages) go through the confined shelf://asset handler. */
function sanitize(html: string, docId: number, rewriteImages: boolean): string {
  DOMPurify.addHook('uponSanitizeAttribute', (node, event) => {
    if (node.tagName === 'A' && event.attrName === 'href' && shelfLinkToken(event.attrValue)) event.forceKeepAttr = true
  })
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) node.setAttribute('rel', 'noopener noreferrer')
    }
    if (node.tagName === 'IMG' || node.tagName === 'SOURCE') {
      // Alternative sources (saved web pages list remote ones) are never used: only `src` is checked below.
      node.removeAttribute('srcset')
    }
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') ?? ''
      if (/^https?:/i.test(src)) {
        // Remote content is never loaded.
        node.removeAttribute('src')
        node.setAttribute('title', tx('Remote image not loaded (offline mode)'))
      } else if (rewriteImages && src && !/^(data:|shelf:|#)/i.test(src) && !src.startsWith('/')) {
        node.setAttribute('src', `shelf://asset/${docId}/${assetPath(src)}`)
      }
    }
  })
  try {
    return DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'iframe', 'object', 'embed', 'video', 'audio'],
      FORBID_ATTR: ['style'],
      ALLOWED_URI_REGEXP: URI_RE,
      SANITIZE_NAMED_PROPS: true
    })
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes')
    DOMPurify.removeHook('uponSanitizeAttribute')
  }
}


/** Mounts a copy of laid-out pages or slides; it runs before the reader's own layout effects (outline, highlights). */
function DocxBody({ body }: { body: DocumentFragment }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.replaceChildren(body.cloneNode(true))
    return () => el.replaceChildren()
  }, [body])
  return <div ref={ref} />
}

export function FlowReader({ tab, doc }: { tab: Tab; doc: DocumentRecord }) {
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.updateSettings)
  const scrollRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLElement>(null)
  const [content, setContent] = useState<ReaderContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [percent, setPercent] = useState(0)
  const [panel, setPanel] = useReaderPanel(tab.intent)
  const [outline, setOutline] = useState<OutlineEntry[] | null>(null)
  const [bmNonce, setBmNonce] = useState(0)
  const [scale, setScale] = useState(typeof tab.state.zoom === 'number' ? tab.state.zoom : 1)
  const [find, setFind] = useState({ open: false, query: '', focus: 0 })
  const [ranges, setRanges] = useState<Range[]>([])
  const [cur, setCur] = useState(0)
  const pendingScroll = useRef<{ fraction: number; location?: string | null } | null>(null)
  const precisePosition = useRef<{ location: string; top: number } | null>(null)
  const frac = useRef(0)
  const tabTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveProgress = useProgressSaver(doc.id)
  const owner = `flow:${tab.id}`
  useReadingSession(doc.id, doc.type, tab.id, () => frac.current)
  const tablePassage = doc.type === 'xlsx' || doc.type === 'csv' ? tab.intent?.passage : undefined
  const tablePage = tablePassage?.page
  const tablePosition = tablePassage?.position

  useEffect(() => {
    let cancelled = false
    setContent(null)
    setError(null)
    void (async () => {
      try {
        const target = tablePage !== undefined && tablePosition !== undefined ? { page: tablePage, position: tablePosition } : undefined
        const load = async (): Promise<ReaderContent> => {
          if (doc.type === 'docx') {
            try {
              return { kind: 'docx', ...(await renderDocx(await api('docs:docxData', doc.id))) }
            } catch (e) {
              // A document docx-preview cannot lay out is shown as simple text with headings, lists and tables.
              console.warn('[shelf] Word page layout failed; showing the simple view', e)
            }
          }
          if (doc.type === 'pptx') {
            try {
              const deck = await api('docs:slides', doc.id)
              if (deck.warnings.length) console.info('[shelf] slide layout notes', deck.warnings)
              return { kind: 'pptx', ...renderSlides(deck) }
            } catch (e) {
              // A presentation that cannot be laid out is shown as its slides' text, titles and pictures.
              console.warn('[shelf] slide layout failed; showing the simple view', e)
            }
          }
          return api('docs:content', doc.id, target)
        }
        const [c, progress] = await Promise.all([load(), api('progress:get', doc.id)])
        if (cancelled) return
        const remember = useApp.getState().settings.rememberPosition
        pendingScroll.current = {
          fraction: tab.state.scroll ?? (remember ? progress?.scroll ?? 0 : 0),
          location: tab.state.scroll !== undefined ? tab.state.location : remember ? progress?.location : null
        }
        setContent(c)
        if (c.kind === 'html' && c.warnings.length) console.info('[shelf] docx conversion notes', c.warnings)
      } catch (e) {
        if (!cancelled) setError(errorMessage(e))
      }
    })()
    return () => {
      cancelled = true
      clearHighlights(owner)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, reload, tablePage, tablePosition])

  const html = useMemo(() => {
    if (!content) return null
    if (content.kind === 'html') return sanitize(content.html, doc.id, content.assets === true)
    if (content.kind === 'markdown') return sanitize(marked.parse(content.text, { gfm: true, async: false }) as string, doc.id, true)
    return null
  }, [content, doc.id])

  const annotations = useFlowHighlights(doc.id, owner, articleRef, content, html, doc.type === 'docx' || doc.type === 'md')
  const { highlights: documentHighlights, rangeForHighlight } = annotations
  const reveal = useCallback((range: Range): void => {
    const el = scrollRef.current
    const article = articleRef.current
    if (!el || !article) return
    const anchor = anchorFromSelection(article, range)
    el.scrollTop += range.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 3
    if (anchor) {
      const location = JSON.stringify(anchor)
      precisePosition.current = location.length <= 2000 ? { location, top: el.scrollTop } : null
    }
  }, [])
  const openHighlight = useCallback((highlight: Highlight): void => {
    const range = rangeForHighlight(highlight)
    if (range) reveal(range)
  }, [rangeForHighlight, reveal])
  const shownHighlight = useRef<number | undefined>(undefined)
  useEffect(() => {
    const intent = tab.intent
    if (!intent?.highlightId || shownHighlight.current === intent.nonce) return
    const highlight = documentHighlights.find((item) => item.id === intent.highlightId)
    const range = highlight && rangeForHighlight(highlight)
    if (range) {
      shownHighlight.current = intent.nonce
      reveal(range)
    }
  }, [tab.intent, documentHighlights, rangeForHighlight, reveal])

  // Restore scroll after content renders; build the heading outline.
  useLayoutEffect(() => {
    const el = scrollRef.current
    const article = articleRef.current
    if (!el || !article || !content) return
    if (pendingScroll.current !== null) {
      const saved = pendingScroll.current
      pendingScroll.current = null
      requestAnimationFrame(() => {
        el.scrollTop = saved.fraction * (el.scrollHeight - el.clientHeight)
        if (saved.location) {
          try {
            const { anchor: raw, text } = JSON.parse(saved.location) as { anchor?: unknown; text?: unknown }
            const anchor = raw ? parseAnchor(JSON.stringify(raw)) : null
            if (anchor && typeof text === 'string') {
              const map = collectText(article)
              const offsets = resolveAnchor(map, anchor, text)
              const range = offsets && rangesFor(map, [offsets])[0]
              if (range) reveal(range)
            }
          } catch {
            // The old scroll fraction remains usable if the passage no longer has a valid anchor.
          }
        }
        sync()
      })
    }
    const heads = [...article.querySelectorAll<HTMLElement>(HEADINGS)]
    const min = heads.reduce((m, h) => Math.min(m, headingLevel(h)), 6)
    setOutline(
      heads
        .filter((h) => headingText(h))
        .slice(0, 500)
        .map((h) => ({ title: headingText(h).slice(0, 140), depth: headingLevel(h) - min, target: h }))
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, content])

  const sync = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    const f = max > 0 ? clamp(el.scrollTop / max, 0, 1) : 1
    frac.current = f
    setPercent(f)
    if (precisePosition.current && Math.abs(precisePosition.current.top - el.scrollTop) > 2) precisePosition.current = null
    const location = precisePosition.current?.location ?? null
    saveProgress({ page: null, scroll: f, percent: f, location })
    if (tabTimer.current) clearTimeout(tabTimer.current)
    tabTimer.current = setTimeout(() => useTabs.getState().updateState(tab.id, { scroll: f, location: location ?? undefined }), 400)
  }, [saveProgress, tab.id])

  // Keep the reading position when typography changes.
  const keepPosition = useCallback((fn: () => void) => {
    const f = frac.current
    fn()
    requestAnimationFrame(() => {
      const el = scrollRef.current
      if (el) el.scrollTop = f * (el.scrollHeight - el.clientHeight)
    })
  }, [])

  const setZoom = useCallback(
    (z: number) => {
      const v = clamp(Math.round(z * 100) / 100, 0.6, 2.4)
      keepPosition(() => setScale(v))
      useTabs.getState().updateState(tab.id, { zoom: v })
    },
    [keepPosition, tab.id]
  )

  /* ---------------------------------------------------------------- search */
  useEffect(() => {
    if (tab.intent?.search) setFind((f) => ({ open: true, query: tab.intent!.search!, focus: f.focus + 1 }))
  }, [tab.intent?.nonce, tab.intent])

  useEffect(() => {
    const article = articleRef.current
    const q = normalizeQuery(find.query)
    const pageHint = tab.intent?.search === find.query ? tab.intent?.page : undefined
    const passage = tab.intent?.search === find.query ? tab.intent.passage : undefined
    const sections = doc.type === 'pptx' ? ':scope > div > section' : doc.type === 'xlsx' ? ':scope > div > h2' : null
    const sectionList = article && pageHint && sections ? article.querySelectorAll(sections) : null
    const section = sectionList && pageHint ? sectionList[Math.min(pageHint, sectionList.length) - 1] : undefined
    if (!find.open || !q || !article || !content) {
      setRanges([])
      setHighlights(owner, [])
      return
    }
    const t = setTimeout(() => {
      const map = collectText(article, true)
      const matches = findAll(map.text, q, 5000)
      const r = rangesFor(map, matches)
      setRanges(r)
      if (section) {
        const table = doc.type === 'xlsx' ? section.nextElementSibling : null
        if (passage) {
          // Locate the requested sheet or slide even when earlier sections filled the find result limit.
          const scope = collectText(table ?? section, true)
          const within = findAll(scope.text, q, 5000)
          const windowPosition = table?.getAttribute('data-match-position')
          const anchor = windowPosition == null ? passage : { ...passage, position: Number(windowPosition) }
          const selected = passageMatch(scope.text, within, anchor)
          const range = selected < 0 ? undefined : rangesFor(scope, [within[selected]])[0]
          if (range) {
            const index = r.findIndex((candidate) => candidate.startContainer === range.startContainer && candidate.startOffset === range.startOffset)
            if (index === -1) setRanges([...r, range])
            setCur(index === -1 ? r.length : index)
            return
          }
          reportMissingPassage(passage)
        } else {
          const index = r.findIndex((range) => section.contains(range.startContainer) || table?.contains(range.startContainer))
          if (index !== -1) {
            setCur(index)
            return
          }
        }
        setRanges([])
        section.scrollIntoView({ block: 'start' })
        return
      }
      if (passage) {
        const windowPosition = article.querySelector('[data-match-position]')?.getAttribute('data-match-position')
        const anchor = windowPosition == null ? passage : { ...passage, position: Number(windowPosition) }
        const selected = passageMatch(map.text, matches, anchor)
        if (selected >= 0) setCur(selected)
        else reportMissingPassage(passage)
        return
      }
      const el = scrollRef.current
      const top = el?.getBoundingClientRect().top ?? 0
      const k = tab.intent?.search === find.query ? 0 : r.findIndex((x) => x.getBoundingClientRect().top >= top + 40)
      setCur(k === -1 ? 0 : k)
    }, 150)
    return () => clearTimeout(t)
  }, [find.query, find.open, content, html, owner, doc.type, tab.intent])

  useEffect(() => {
    if (!ranges.length) {
      setHighlights(owner, [])
      return
    }
    const current = ranges[cur] ?? null
    setHighlights(owner, ranges, current)
    if (current) {
      reveal(current)
      sync()
    }
  }, [ranges, cur, owner, reveal, sync])

  const step = (d: number): void => {
    if (ranges.length) setCur((c) => (c + d + ranges.length) % ranges.length)
  }

  const addBookmark = useCallback(async () => {
    try {
      const f = Math.round(frac.current * 1000) / 1000
      // Label with the nearest heading above the viewport, if any.
      let label = ''
      const el = scrollRef.current
      const heads = articleRef.current?.querySelectorAll<HTMLElement>(HEADINGS)
      if (el && heads) {
        const top = el.getBoundingClientRect().top + 60
        for (const h of heads) if (h.getBoundingClientRect().top <= top) label = headingText(h).slice(0, 120)
      }
      await api('bookmarks:add', { documentId: doc.id, page: null, position: f, label })
      setBmNonce((n) => n + 1)
      toast.success(tx('Bookmarked at {percent}%', { percent: Math.round(f * 100) }), { label: tx('Show'), run: () => setPanel('bookmarks') })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }, [doc.id, setPanel])

  const cmds = useRef({ setZoom, scale, addBookmark })
  cmds.current = { setZoom, scale, addBookmark }
  useEffect(
    () =>
      registerReader(tab.id, {
        zoomIn: () => cmds.current.setZoom(cmds.current.scale + 0.1),
        zoomOut: () => cmds.current.setZoom(cmds.current.scale - 0.1),
        zoomReset: () => cmds.current.setZoom(1),
        find: () => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 })),
        addBookmark: () => void cmds.current.addBookmark()
      }),
    [tab.id]
  )

  // Ctrl + wheel adjusts the font size.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      cmds.current.setZoom(cmds.current.scale + (e.deltaY < 0 ? 0.05 : -0.05))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [content])

  const onArticleClick = (e: React.MouseEvent): void => {
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    e.preventDefault()
    const href = a.getAttribute('href') ?? ''
    if (href.startsWith('#')) {
      let id = href.slice(1)
      try {
        id = decodeURIComponent(id)
      } catch {
        /* malformed escape: use the fragment as written */
      }
      const target = articleRef.current?.querySelector(`[id="${CSS.escape(id)}"],[id="user-content-${CSS.escape(id)}"],[name="${CSS.escape(id)}"]`)
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    } else if (shelfLinkToken(href)) {
      void openShelfLinks([href])
    } else if (/^(https?:|mailto:)/i.test(href)) {
      // The main process validates the address and asks before opening it in the browser.
      window.open(href, '_blank', 'noopener')
    } else if (href) {
      toast.info(tx('Shelf only opens web (http, https) and email links from documents.'))
    }
  }

  const fontSize = settings.readerFontSize * scale
  // Word documents and slides keep their own fonts, sizes and layout: zoom scales them, and only the theme applies.
  const pages = content?.kind === 'docx' || content?.kind === 'pptx'
  const look = useReaderLook()
  const zoomInShortcut = useShortcutLabel('zoomIn')
  const zoomOutShortcut = useShortcutLabel('zoomOut')
  const right = (
    <>
      <ToolButton tour="reader-size" label={pages ? tx('Zoom out') : tx('Smaller text')} shortcut={zoomOutShortcut} onClick={() => setZoom(scale - 0.1)}>
        <Minus size={15} />
      </ToolButton>
      <button onClick={() => setZoom(1)} title={tx('Reset zoom')} className="h-7 min-w-[46px] rounded-md px-1.5 text-xs tabular-nums text-muted hover:bg-hover hover:text-fg">
        {Math.round(scale * 100)}%
      </button>
      <ToolButton label={pages ? tx('Zoom in') : tx('Larger text')} shortcut={zoomInShortcut} onClick={() => setZoom(scale + 0.1)}>
        <Plus size={15} />
      </ToolButton>
      <ToolbarDivider />
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="ghost" size="icon-sm" data-tour="reader-appearance" aria-label={tx('Reading appearance')} title={tx('Reading appearance')}>
            <Type size={15} />
          </Button>
        </DropdownTrigger>
        <DropdownContent align="end" className="w-64 p-2">
          <DropdownLabel>{tx('Reading theme')}</DropdownLabel>
          <div className="px-1 pb-2">
            <Segmented size="sm" value={settings.readerTheme} onChange={(v) => void update({ readerTheme: v })} options={READER_THEME_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
          </div>
          {!pages && (
            <>
              <DropdownLabel>{tx('Font')}</DropdownLabel>
              <div className="px-1 pb-2">
                <Segmented size="sm" value={settings.readerFont} onChange={(v) => keepPosition(() => void update({ readerFont: v }))} options={READER_FONT_OPTIONS.map((o) => ({ ...o, label: tx(o.label) }))} />
              </div>
              <RangeRow label={tx('Width')} value={settings.readerWidth} min={480} max={1200} step={20} format={(v) => `${v}px`} onChange={(v) => keepPosition(() => void update({ readerWidth: v }))} />
              <RangeRow label={tx('Line spacing')} value={settings.readerLineHeight} min={1.2} max={2.2} step={0.05} format={(v) => v.toFixed(2)} onChange={(v) => keepPosition(() => void update({ readerLineHeight: v }))} />
              <RangeRow label={tx('Base size')} value={settings.readerFontSize} min={12} max={26} step={1} format={(v) => `${v}px`} onChange={(v) => keepPosition(() => void update({ readerFontSize: v }))} />
              <RangeRow label={tx('Paragraph spacing')} value={settings.readerParagraphSpacing} min={0} max={2.5} step={0.1} format={(v) => `${v.toFixed(1)}em`} onChange={(v) => keepPosition(() => void update({ readerParagraphSpacing: v }))} />
              <DropdownLabel>{tx('Alignment')}</DropdownLabel>
              <div className="px-1 pb-1">
                <Segmented
                  size="sm"
                  value={settings.readerAlign}
                  onChange={(v) => keepPosition(() => void update({ readerAlign: v }))}
                  options={[
                    { value: 'left', label: tx('Left') },
                    { value: 'justify', label: tx('Justified') }
                  ]}
                />
              </div>
            </>
          )}
        </DropdownContent>
      </Dropdown>
    </>
  )

  if (error) {
    return (
      <div className="flex h-full flex-col">
        <ReaderToolbar doc={doc} percent={0} panelOpen={false} onTogglePanel={() => undefined} onFind={() => undefined} onBookmark={() => undefined} />
        <EmptyState
          icon={<FileWarning />}
          title={tx('This document could not be opened')}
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

  return (
    <div className="flex h-full flex-col">
      <ReaderToolbar
        doc={doc}
        percent={percent}
        right={right}
        panelOpen={panel !== null}
        onTogglePanel={() => setPanel(panel ? null : outline && outline.length ? 'outline' : 'bookmarks')}
        onFind={() => setFind((f) => ({ ...f, open: true, focus: f.focus + 1 }))}
        onBookmark={() => void addBookmark()}
      />
      <div className="relative flex min-h-0 flex-1">
        <div
          className="reader-surface relative min-w-0 flex-1"
          data-reader-theme={settings.readerTheme}
          style={
            {
              '--r-bg': look.palette.bg,
              '--r-fg': look.palette.fg,
              '--r-muted': look.palette.muted,
              '--r-border': look.palette.border,
              '--r-code': look.palette.code,
              '--r-link': look.palette.link,
              '--r-para': settings.readerParagraphSpacing,
              '--r-align': settings.readerAlign,
              colorScheme: look.isDark ? 'dark' : 'light'
            } as React.CSSProperties
          }
        >
          {find.open && (
            <FindBar
              query={find.query}
              onQuery={(q) => setFind((f) => ({ ...f, query: q }))}
              total={ranges.length}
              current={cur}
              searching={false}
              onNext={() => step(1)}
              onPrev={() => step(-1)}
              onClose={() => {
                setFind((f) => ({ ...f, open: false }))
                scrollRef.current?.focus()
              }}
              focusNonce={find.focus}
            />
          )}
          <div ref={scrollRef} tabIndex={-1} onScroll={() => requestAnimationFrame(sync)} className="absolute inset-0 overflow-y-auto outline-none">
            {!content ? (
              <div className="flex h-full items-center justify-center">
                <Spinner className="size-5" />
              </div>
            ) : (
              <>
                {/* Outside the article, so its text is never part of search or highlight offsets. */}
                {content.kind === 'docx' && <style>{content.css}</style>}
                <article
                  ref={articleRef}
                  onClick={(event) => { onArticleClick(event); if (!event.defaultPrevented) annotations.onClick(event) }}
                  onMouseUp={annotations.onSelection}
                  onKeyUp={(event) => { if (event.shiftKey) annotations.onSelection() }}
                  className={content.kind === 'pptx' ? `${SLIDES_SCOPE} pb-16 pt-6` : pages ? `${DOCX_SCOPE} pb-16 pt-6` : 'prose-shelf mx-auto px-10 pb-24 pt-12'}
                  style={content.kind === 'pptx' ? ({ '--pptx-zoom': scale } as CSSProperties) : pages ? { zoom: scale } : { maxWidth: settings.readerWidth + 80, fontSize, lineHeight: settings.readerLineHeight, fontFamily: look.font ?? 'var(--shelf-font-reading)' }}
                >
                  {content.kind === 'docx' || content.kind === 'pptx' ? (
                    <DocxBody body={content.body} />
                  ) : html !== null ? (
                    <div dangerouslySetInnerHTML={{ __html: html }} />
                  ) : content.kind === 'text' ? (
                    content.text.trim() ? (
                      <div className="plain-text">{content.text}</div>
                    ) : (
                      <p className="text-[var(--r-muted)]">{tx('This file is empty.')}</p>
                    )
                  ) : null}
                </article>
              </>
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
            onOutline={(e) => (e.target as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'start' })}
            bookmarksNonce={bmNonce}
            onAddBookmark={() => void addBookmark()}
            onOpenBookmark={(b) => {
              const el = scrollRef.current
              if (el && b.position !== null) el.scrollTop = b.position * (el.scrollHeight - el.clientHeight)
            }}
            describeBookmark={(b) => tx('{percent}% through', { percent: Math.round((b.position ?? 0) * 100) })}
            highlights={doc.type === 'docx' || doc.type === 'md' ? annotations.highlights : undefined}
            onOpenHighlight={openHighlight}
            onUpdateHighlight={(id, patch) => void annotations.update(id, patch)}
            onRemoveHighlight={(id) => void annotations.remove(id)}
          />
        )}
      </div>
      {annotations.toolbar}
    </div>
  )
}
