import { memo, useEffect, useRef, useState } from 'react'
import { pdfjs, type PDFDocumentProxy, type PDFPageProxy } from './pdfjs'
import { collectText, rangesFor } from '@/lib/textMatch'
import { clearHighlights, setHighlights } from '@/lib/highlights'
import { offsetAtPoint, parseAnchor, resolveAnchor } from './pdfAnchors'
import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor } from '@shared/types'

const MAX_CANVAS_PIXELS = 16_000_000

interface Props {
  pdf: PDFDocumentProxy
  num: number
  /** CSS pixels per PDF point. */
  scale: number
  top: number
  left: number
  width: number
  height: number
  owner: string
  matches: Array<[number, number]> | undefined
  currentIdx: number | null
  revealNonce: number
  onSize: (num: number, w: number, h: number) => void
  onReveal: (rect: DOMRect) => void
  /** User highlights on this page. */
  highlights?: Highlight[]
  /** Scroll a highlight into view (once per nonce). */
  focus?: { id: number; nonce: number } | null
  onHighlightClick?: (h: Highlight, rect: DOMRect) => void
}

/** Drops a canvas's backing store immediately (zero-size canvases hold no bitmap). */
function releaseCanvas(c: HTMLCanvasElement): void {
  c.width = 0
  c.height = 0
  c.remove()
}

/** One PDF page: canvas + selectable text layer, rendered only while mounted (i.e. near the viewport). */
export const PdfPage = memo(function PdfPage(p: Props) {
  const { pdf, num, scale, onSize } = p
  const holder = useRef<HTMLDivElement>(null)
  const textDiv = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<PDFPageProxy | null>(null)
  const [textReady, setTextReady] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    pdf
      .getPage(num)
      .then((pg) => {
        if (!alive) return
        const vp = pg.getViewport({ scale: 1 })
        onSize(num, vp.width, vp.height)
        setPage(pg)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [pdf, num, onSize])

  // Render canvas + text layer; debounced so rapid zooming stays smooth.
  useEffect(() => {
    if (!page || !holder.current || !textDiv.current) return
    let cancelled = false
    let renderTask: ReturnType<PDFPageProxy['render']> | null = null
    let textLayer: InstanceType<typeof pdfjs.TextLayer> | null = null
    let pending: HTMLCanvasElement | null = null
    const timer = setTimeout(async () => {
      try {
        const viewport = page.getViewport({ scale })
        const dpr = window.devicePixelRatio || 1
        let ratio = dpr
        if (viewport.width * viewport.height * ratio * ratio > MAX_CANVAS_PIXELS) {
          ratio = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height))
        }
        const canvas = document.createElement('canvas')
        pending = canvas
        canvas.width = Math.floor(viewport.width * ratio)
        canvas.height = Math.floor(viewport.height * ratio)
        renderTask = page.render({
          canvas,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined
        })
        await renderTask.promise
        if (cancelled || !holder.current) return
        const old = holder.current.querySelector('canvas')
        if (old) releaseCanvas(old)
        holder.current.prepend(canvas)
        pending = null

        const div = textDiv.current!
        div.replaceChildren()
        const textContent = await page.getTextContent()
        if (cancelled) return
        textLayer = new pdfjs.TextLayer({ textContentSource: textContent, container: div, viewport })
        await textLayer.render()
        if (!cancelled) setTextReady((n) => n + 1)
      } catch (e) {
        if ((e as Error)?.name !== 'RenderingCancelledException' && !cancelled) setFailed(true)
      }
    }, 60)
    return () => {
      cancelled = true
      clearTimeout(timer)
      renderTask?.cancel()
      textLayer?.cancel()
      if (pending) releaseCanvas(pending)
    }
  }, [page, scale])

  // Free the bitmap as soon as the page leaves the DOM (Chromium otherwise keeps it until a later GC).
  useEffect(() => {
    const el = holder.current
    return () => {
      const c = el?.querySelector('canvas')
      if (c) releaseCanvas(c)
    }
  }, [])

  // Search highlights for this page.
  const { matches, currentIdx, owner, revealNonce, onReveal } = p
  const revealed = useRef(0)
  useEffect(() => {
    if (!textReady || !textDiv.current || !matches?.length) {
      setHighlights(owner, [])
      return
    }
    const ranges = rangesFor(collectText(textDiv.current), matches)
    const current = currentIdx !== null ? ranges[currentIdx] ?? null : null
    setHighlights(owner, ranges, current)
    // Scroll to a match only once per navigation request, not on every re-render.
    if (current && revealNonce && revealed.current !== revealNonce) {
      revealed.current = revealNonce
      onReveal(current.getBoundingClientRect())
    }
  }, [textReady, matches, currentIdx, owner, revealNonce, onReveal])

  useEffect(() => () => setHighlights(owner, []), [owner])

  // User highlights: resolved from text anchors every time the text layer is (re)built, so zoom never matters.
  const { highlights, focus, onHighlightClick } = p
  const hlOwner = owner.replace(/^pdf:/, 'pdfhl:')
  const resolved = useRef<Array<{ h: Highlight; start: number; end: number; range: Range }>>([])
  const focused = useRef(0)
  useEffect(() => {
    resolved.current = []
    if (!textReady || !textDiv.current || !highlights?.length) {
      clearHighlights(hlOwner)
      return
    }
    const map = collectText(textDiv.current)
    const byColor = new Map<HighlightColor, Range[]>()
    for (const h of highlights) {
      const anchor = parseAnchor(h.location)
      const span = anchor && resolveAnchor(map, anchor, h.text)
      if (!span) continue
      const range = rangesFor(map, [span])[0]
      if (!range) continue
      resolved.current.push({ h, start: span[0], end: span[1], range })
      byColor.set(h.color, [...(byColor.get(h.color) ?? []), range])
    }
    for (const c of HIGHLIGHT_COLORS) setHighlights(`${hlOwner}:${c}`, byColor.get(c) ?? [], null, c)
    if (focus && focused.current !== focus.nonce) {
      const hit = resolved.current.find((r) => r.h.id === focus.id)
      if (hit) {
        focused.current = focus.nonce
        onReveal(hit.range.getBoundingClientRect())
      }
    }
  }, [textReady, highlights, focus, hlOwner, onReveal])
  useEffect(() => () => clearHighlights(hlOwner), [hlOwner])

  const onLayerClick = (e: React.MouseEvent): void => {
    if (!onHighlightClick || !resolved.current.length || !textDiv.current) return
    const sel = document.getSelection()
    if (sel && !sel.isCollapsed) return
    const off = offsetAtPoint(textDiv.current, e.clientX, e.clientY)
    if (off === null) return
    const hit = resolved.current.find((r) => off >= r.start && off < r.end)
    if (hit) onHighlightClick(hit.h, hit.range.getBoundingClientRect())
  }

  return (
    <div
      ref={holder}
      data-page={num}
      className="pdf-page"
      style={{ top: p.top, left: p.left, width: p.width, height: p.height, ['--scale-factor' as string]: scale }}
    >
      {!page && !failed && <div className="skeleton absolute inset-0 opacity-40" />}
      {failed && <div className="absolute inset-0 flex items-center justify-center text-xs text-neutral-500">Page {num} could not be rendered</div>}
      <div ref={textDiv} className="textLayer" onClick={onLayerClick} />
    </div>
  )
})
