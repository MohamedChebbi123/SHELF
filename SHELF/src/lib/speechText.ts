import { collectText, findAll, normalizeQuery, passageMatch, rangesFor, type TextMap } from './textMatch'

export interface SpeechSource {
  roots: (page: number) => HTMLElement[]
  reveal?: (page: number) => void | Promise<void>
}

export interface SpeechTarget {
  docId: number
  page: number
  name: string
  selection?: TextMap
  source?: SpeechSource
}

/** Keep the exact selected occurrence, including selections spanning multiple text nodes. */
export function selectedSpeechText(range: Range, roots?: HTMLElement[]): TextMap {
  if (roots) {
    const result: TextMap & { offsets: number[] } = { text: '', nodes: [], starts: [], offsets: [] }
    for (const root of roots) {
      const part = clippedText(range, root)
      if (!part.nodes.length) continue
      if (result.nodes.length) result.text += '\n'
      const start = result.text.length
      result.text += part.text
      result.starts.push(...part.starts.map((offset) => start + offset))
      result.nodes.push(...part.nodes)
      result.offsets.push(...(part.offsets ?? []))
    }
    return result
  }
  const root = range.commonAncestorContainer
  return clippedText(range, root.nodeType === Node.TEXT_NODE ? root.parentNode ?? root : root)
}

function clippedText(range: Range, root: Node): TextMap {
  const map = collectText(root, true)
  const nodes: Text[] = []
  const starts: number[] = []
  const offsets: number[] = []
  let text = ''
  let previousEnd = 0
  for (const [i, node] of map.nodes.entries()) {
    if (!range.intersectsNode(node)) continue
    const start = node === range.startContainer ? range.startOffset : 0
    const end = node === range.endContainer ? range.endOffset : node.length
    if (start >= end) continue
    if (nodes.length) text += map.text.slice(previousEnd, map.starts[i])
    starts.push(text.length)
    offsets.push(start)
    nodes.push(node)
    text += node.data.slice(start, end)
    previousEnd = map.starts[i] + end
  }
  return { text, nodes, starts, offsets }
}

export interface SpeechWord {
  start: number
  end: number
}

export function speechWords(text: string, language: string): SpeechWord[] {
  let locale: string | undefined
  try {
    locale = Intl.Segmenter.supportedLocalesOf(language.replaceAll('_', '-'))[0]
  } catch {
    // Some system voices report a locale that is not a valid BCP 47 tag.
  }
  const segments = new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)
  return Array.from(segments, (part) => part.isWordLike ? { start: part.index, end: part.index + part.segment.length } : null)
    .filter((word): word is SpeechWord => word !== null)
}

export function spokenRange(map: TextMap, text: string, word: SpeechWord): Range | undefined {
  if (map.text === text) return rangesFor(map, [[word.start, word.end]])[0]
  const phrase = text.slice(word.start, word.end)
  const matches = findAll(map.text, normalizeQuery(phrase))
    .filter(([start, end]) => !(/[\p{L}\p{M}\p{N}]/u.test(map.text[start - 1] ?? '') && /\p{L}/u.test(phrase[0]))
      && !(/[\p{L}\p{M}\p{N}]/u.test(map.text[end] ?? '') && /\p{L}/u.test(phrase.at(-1) ?? '')))
  const index = passageMatch(map.text, matches, {
    page: 1, text: phrase,
    before: text.slice(Math.max(0, word.start - 60), word.start),
    after: text.slice(word.end, word.end + 60),
    position: word.start / text.length
  })
  return index < 0 ? undefined : rangesFor(map, [matches[index]])[0]
}

/** CSS highlights belong to the document containing the range, including EPUB iframes. */
export function paintSpokenWord(range: Range): () => void {
  const doc = range.startContainer.ownerDocument
  const view = doc?.defaultView as (Window & typeof globalThis) | null
  if (!view?.CSS?.highlights || !view.Highlight || !range.startContainer.isConnected) return () => {}
  let style: HTMLStyleElement | undefined
  if (doc !== document && doc?.head) {
    style = doc.createElement('style')
    style.textContent = '::highlight(shelf-spoken-word) { background: #facc15; color: #171717; }'
    doc.head.append(style)
  }
  const highlight = new view.Highlight(range)
  highlight.priority = 5
  view.CSS.highlights.set('shelf-spoken-word', highlight)
  return () => {
    if (view.CSS.highlights.get('shelf-spoken-word') === highlight) view.CSS.highlights.delete('shelf-spoken-word')
    style?.remove()
  }
}
