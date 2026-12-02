// Zoom-independent PDF highlight anchors: character offsets into the page text as built by the text
// layer (see collectText), plus the quoted text and its context for fallback matching.
import { collectText, findAll, fold, normalizeQuery, type TextMap } from '@/lib/textMatch'
import type { PdfAnchor } from '@shared/types'

const CONTEXT = 32
const squash = (s: string): string => fold(s).replace(/\s+/g, ' ').trim()

/** Offset in the page text for a DOM boundary point inside the text layer. */
function offsetOf(map: TextMap, container: Node, offset: number): number | null {
  if (container.nodeType === Node.TEXT_NODE) {
    const i = map.nodes.indexOf(container as Text)
    return i === -1 ? null : map.starts[i] + offset
  }
  // Element boundary: the first text node that starts at or after the boundary point.
  const point = document.createRange()
  point.setStart(container, offset)
  for (let i = 0; i < map.nodes.length; i++) {
    if (point.comparePoint(map.nodes[i], 0) >= 0) return map.starts[i]
  }
  return map.text.length
}

export function anchorFromSelection(layer: HTMLElement, range: Range): { anchor: PdfAnchor; text: string } | null {
  const map = collectText(layer)
  const start = offsetOf(map, range.startContainer, range.startOffset)
  const end = offsetOf(map, range.endContainer, range.endOffset)
  if (start === null || end === null || end <= start) return null
  const text = map.text.slice(start, end).replace(/\s+/g, ' ').trim()
  if (!text) return null
  return {
    anchor: { start, end, prefix: map.text.slice(Math.max(0, start - CONTEXT), start), suffix: map.text.slice(end, end + CONTEXT) },
    text
  }
}

/** Finds the highlighted passage in a page; falls back to quote matching when offsets no longer fit. */
export function resolveAnchor(map: TextMap, anchor: PdfAnchor, text: string): [number, number] | null {
  const want = squash(text)
  if (anchor.end <= map.text.length && squash(map.text.slice(anchor.start, anchor.end)) === want) return [anchor.start, anchor.end]
  const hits = findAll(map.text, normalizeQuery(text), 200)
  if (!hits.length) return null
  // Prefer the occurrence whose context matches, then the one closest to the original position.
  const score = ([s, e]: [number, number]): number => {
    const pre = squash(map.text.slice(Math.max(0, s - CONTEXT), s))
    const suf = squash(map.text.slice(e, e + CONTEXT))
    const ctx = (anchor.prefix && pre.endsWith(squash(anchor.prefix).slice(-12)) ? 2 : 0) + (anchor.suffix && suf.startsWith(squash(anchor.suffix).slice(0, 12)) ? 2 : 0)
    return ctx * 1e6 - Math.abs(s - anchor.start)
  }
  return hits.reduce((best, h) => (score(h) > score(best) ? h : best))
}

export function parseAnchor(location: string): PdfAnchor | null {
  try {
    const a = JSON.parse(location) as PdfAnchor
    return typeof a.start === 'number' && typeof a.end === 'number' ? a : null
  } catch {
    return null
  }
}

/** Page-text offset at a viewport point (for clicking on an existing highlight). */
export function offsetAtPoint(layer: HTMLElement, x: number, y: number): number | null {
  const pos = document.caretPositionFromPoint?.(x, y)
  if (!pos || !layer.contains(pos.offsetNode)) return null
  return offsetOf(collectText(layer), pos.offsetNode, pos.offset)
}
