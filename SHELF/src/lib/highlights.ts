// Shared registry for text highlights rendered with the CSS Custom Highlight API (no DOM mutation).
// Groups: 'search' (matches + current match) and one group per user highlight color.
import type { HighlightColor } from '@shared/types'

type Group = 'search' | HighlightColor
const owners = new Map<string, { group: Group; ranges: Range[]; current: Range | null }>()
let scheduled = false

const HIGHLIGHT_NAMES: Record<HighlightColor, string> = {
  yellow: 'shelf-hl-yellow',
  blue: 'shelf-hl-blue',
  green: 'shelf-hl-green',
  pink: 'shelf-hl-pink'
}

function apply(): void {
  scheduled = false
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return
  const byGroup = new Map<Group, Range[]>()
  const current: Range[] = []
  for (const o of owners.values()) {
    const list = byGroup.get(o.group) ?? []
    list.push(...o.ranges)
    byGroup.set(o.group, list)
    if (o.current) current.push(o.current)
  }
  const match = new Highlight(...(byGroup.get('search') ?? []))
  const cur = new Highlight(...current)
  // Search results paint above user highlights.
  match.priority = 2
  cur.priority = 3
  CSS.highlights.set('shelf-match', match)
  CSS.highlights.set('shelf-current', cur)
  for (const [color, name] of Object.entries(HIGHLIGHT_NAMES) as Array<[HighlightColor, string]>) {
    const h = new Highlight(...(byGroup.get(color) ?? []))
    h.priority = 1
    CSS.highlights.set(name, h)
  }
}

function schedule(): void {
  if (!scheduled) {
    scheduled = true
    queueMicrotask(apply)
  }
}

export function setHighlights(owner: string, ranges: Range[], current: Range | null = null, group: Group = 'search'): void {
  if (!ranges.length && !current) owners.delete(owner)
  else owners.set(owner, { group, ranges, current })
  schedule()
}

export function clearHighlights(prefix: string): void {
  for (const k of [...owners.keys()]) if (k.startsWith(prefix)) owners.delete(k)
  schedule()
}
