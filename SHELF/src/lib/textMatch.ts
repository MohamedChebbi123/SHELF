import type { PassageAnchor } from '@shared/types'

// Case- and accent-insensitive matching that preserves character offsets (1:1 folding per UTF-16 unit).
const foldCache = new Map<string, string>()

function foldChar(c: string): string {
  let f = foldCache.get(c)
  if (f === undefined) {
    const n = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const l = c.toLowerCase()
    f = n.length === 1 ? n : l.length === 1 ? l : c
    foldCache.set(c, f)
  }
  return f
}

export function fold(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) out += foldChar(s[i])
  return out
}

export function normalizeQuery(q: string): string {
  return fold(q.replace(/\s+/g, ' ').trim())
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Returns [start, end) ranges of every occurrence of `q` (already normalized). Spaces in `q` match any whitespace run. */
export function findAll(text: string, q: string, limit = 10_000): Array<[number, number]> {
  if (!q) return []
  const hay = fold(text)
  const out: Array<[number, number]> = []
  if (!q.includes(' ')) {
    let i = hay.indexOf(q)
    while (i !== -1 && out.length < limit) {
      out.push([i, i + q.length])
      i = hay.indexOf(q, i + q.length)
    }
    return out
  }
  const pattern = new RegExp(q.split(' ').map(escapeRe).join('\\s+'), 'g')
  let m: RegExpExecArray | null
  while ((m = pattern.exec(hay)) && out.length < limit) {
    out.push([m.index, m.index + m[0].length])
    if (m[0].length === 0) pattern.lastIndex++
  }
  return out
}

/** Ranks repeated occurrences by surrounding text, then by their relative position in the section. */
export function passageMatch(text: string, matches: Array<[number, number]>, anchor: PassageAnchor): number {
  const before = normalizeQuery(anchor.before)
  const after = normalizeQuery(anchor.after)
  let best = -1
  let bestScore = -1
  let bestDistance = Infinity
  matches.forEach(([start, end], index) => {
    const left = normalizeQuery(text.slice(Math.max(0, start - 180), start))
    const right = normalizeQuery(text.slice(end, end + 180))
    let prefix = 0
    let suffix = 0
    while (prefix < Math.min(after.length, right.length) && after[prefix] === right[prefix]) prefix++
    while (suffix < Math.min(before.length, left.length) && before[before.length - suffix - 1] === left[left.length - suffix - 1]) suffix++
    const score = prefix + suffix
    const distance = Math.abs(start / text.length - (anchor.position ?? 0))
    if (score > bestScore || (score === bestScore && distance < bestDistance)) {
      best = index
      bestScore = score
      bestDistance = distance
    }
  })
  return best
}

export interface TextMap {
  text: string
  nodes: Text[]
  starts: number[]
  /** Start offset inside each node when the map describes a clipped selection. */
  offsets?: number[]
}

/** Collects text nodes (and <br> as '\n') under a root, with each node's start offset. */
export function collectText(root: Node, separateBlocks = false): TextMap {
  const nodes: Text[] = []
  const starts: number[] = []
  let text = ''
  // Use the node's own document: EPUB chapters live in separate (iframe / parsed) documents.
  const doc = root.ownerDocument ?? document
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let n: Node | null
  while ((n = walker.nextNode())) {
    if (n.nodeType === Node.TEXT_NODE) {
      nodes.push(n as Text)
      starts.push(text.length)
      text += (n as Text).data
    } else if ((n as Element).tagName === 'BR' || (separateBlocks && /^(P|DIV|LI|TR|TD|TH|H[1-6]|BLOCKQUOTE|PRE|SECTION|ARTICLE|DD|DT)$/i.test((n as Element).tagName))) {
      text += '\n'
    }
  }
  return { text, nodes, starts }
}

export function rangesFor(map: TextMap, matches: Array<[number, number]>): Range[] {
  const { nodes, starts, offsets } = map
  if (!nodes.length) return []
  const locate = (offset: number, isEnd: boolean): [Text, number] => {
    const probe = isEnd ? offset - 1 : offset
    let lo = 0
    let hi = nodes.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= probe) lo = mid
      else hi = mid - 1
    }
    const node = nodes[lo]
    return [node, Math.min(node.data.length, Math.max(0, offset - starts[lo] + (offsets?.[lo] ?? 0)))]
  }
  const ranges: Range[] = []
  for (const [s, e] of matches) {
    const a = locate(s, false)
    const b = locate(e, true)
    try {
      const r = (a[0].ownerDocument ?? document).createRange()
      r.setStart(a[0], a[1])
      r.setEnd(b[0], b[1])
      ranges.push(r)
    } catch {
      /* skip malformed range */
    }
  }
  return ranges
}
