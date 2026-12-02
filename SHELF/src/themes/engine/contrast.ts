// WCAG contrast checks for customizable color pairs. Poor contrast warns; it never blocks.

export function parseColor(input: string): [number, number, number, number] | null {
  const s = input.trim().toLowerCase()
  let m = /^#([0-9a-f]{3,8})$/.exec(s)
  if (m) {
    const h = m[1]
    if (h.length === 3 || h.length === 4) {
      const [r, g, b, a = 'f'] = h.split('')
      return [parseInt(r + r, 16), parseInt(g + g, 16), parseInt(b + b, 16), parseInt(a + a, 16) / 255]
    }
    if (h.length === 6 || h.length === 8) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]
    }
    return null
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)$/.exec(s)
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    return [Number(m[1]), Number(m[2]), Number(m[3]), a]
  }
  return null
}

/** Composites a (possibly translucent) color over an opaque background. */
function over(fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number] {
  const a = fg[3]
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)]
}

function luminance([r, g, b]: [number, number, number]): number {
  const c = [r, g, b].map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

export function contrastRatio(fg: string, bg: string): number | null {
  const f = parseColor(fg)
  const b = parseColor(bg)
  if (!f || !b) return null
  const base: [number, number, number, number] = [...over(b, [255, 255, 255, 1]), 1]
  const l1 = luminance(over(f, base))
  const l2 = luminance(base.slice(0, 3) as [number, number, number])
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

export interface ContrastIssue {
  pair: string
  ratio: number
  min: number
}

/** The text/background combinations that matter for readability. */
export function contrastIssues(t: Record<string, unknown>): ContrastIssue[] {
  const pairs: Array<[string, string, string, number]> = [
    ['Primary text on background', 'text', 'background', 4.5],
    ['Primary text on surfaces', 'text', 'surface', 4.5],
    ['Primary text on cards', 'text', 'card', 4.5],
    ['Secondary text on background', 'textSecondary', 'background', 3],
    ['Sidebar text on sidebar', 'sidebarText', 'sidebar', 4.5],
    ['Title bar text on title bar', 'titlebarText', 'titlebar', 3],
    ['Text on accent', 'accentForeground', 'accent', 3]
  ]
  const out: ContrastIssue[] = []
  for (const [pair, fg, bg, min] of pairs) {
    const r = contrastRatio(String(t[fg] ?? ''), String(t[bg] ?? ''))
    if (r !== null && r < min) out.push({ pair, ratio: Math.round(r * 10) / 10, min })
  }
  return out
}
