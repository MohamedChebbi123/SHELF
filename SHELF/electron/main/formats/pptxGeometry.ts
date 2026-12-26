// Shape outlines for the slide view (pptxSlides.ts): custom geometry with its guide formulas, and the DrawingML preset
// shapes decks use most, as SVG path data in the shape's own coordinates (EMU, 0..w × 0..h). A preset not drawn here
// is shown as a rectangle, as an outline that is close enough beats a missing shape.
import { attr, find, kids, local } from './pptx'

export interface ShapePath {
  d: string
  fill: boolean
  stroke: boolean
  /** Holes cut by inner sub-paths (donut, frame). */
  evenOdd?: boolean
  /** Shading of this part of the outline, as in the spec (darker or lighter than the fill). */
  shade?: 'darken' | 'darkenLess' | 'lighten' | 'lightenLess'
  /** For arrowheads: where the open outline starts and ends, and the direction it leaves or arrives in. */
  ends?: { start: [number, number, number, number]; end: [number, number, number, number] }
}

export interface Geometry {
  paths: ShapePath[]
  /** The text rectangle, in the shape's coordinates: l, t, r, b. */
  text: [number, number, number, number]
  /** An open line (connectors, lines): no fill, arrowheads possible. */
  line: boolean
}

const DEG = 60000
const rad = (a: number): number => ((a / DEG) * Math.PI) / 180
const n = (v: number): string => (Number.isFinite(v) ? String(Math.round(v)) : '0')

/** The built-in guide names (spec 20.1.9.11): w, h, wd2 … ss, cd4 … */
function builtins(w: number, h: number): Map<string, number> {
  const v = new Map<string, number>([
    ['w', w], ['h', h], ['l', 0], ['t', 0], ['r', w], ['b', h], ['hc', w / 2], ['vc', h / 2],
    ['ss', Math.min(w, h)], ['ls', Math.max(w, h)],
    ['cd2', 10800000], ['cd4', 5400000], ['cd8', 2700000], ['3cd4', 16200000], ['3cd8', 8100000], ['5cd8', 13500000], ['7cd8', 18900000]
  ])
  for (const d of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) {
    v.set(`wd${d}`, w / d)
    v.set(`hd${d}`, h / d)
    v.set(`ssd${d}`, Math.min(w, h) / d)
  }
  return v
}

/** Evaluates one guide formula (spec 20.1.10.30). */
function formula(f: string, vars: Map<string, number>): number {
  const [op, ...args] = f.trim().split(/\s+/)
  const a = args.map((t) => (/^-?\d+(\.\d+)?$/.test(t) ? Number(t) : vars.get(t) ?? 0))
  const [x = 0, y = 0, z = 0] = a
  switch (op) {
    case 'val': return x
    case '*/': return z === 0 ? 0 : (x * y) / z
    case '+-': return x + y - z
    case '+/': return z === 0 ? 0 : (x + y) / z
    case '?:': return x > 0 ? y : z
    case 'abs': return Math.abs(x)
    case 'at2': return ((Math.atan2(y, x) * 180) / Math.PI) * DEG
    case 'cat2': return x * Math.cos(Math.atan2(z, y))
    case 'sat2': return x * Math.sin(Math.atan2(z, y))
    case 'cos': return x * Math.cos(rad(y))
    case 'sin': return x * Math.sin(rad(y))
    case 'tan': return x * Math.tan(rad(y))
    case 'max': return Math.max(x, y)
    case 'min': return Math.min(x, y)
    case 'mod': return Math.sqrt(x * x + y * y + z * z)
    case 'pin': return y < x ? x : y > z ? z : y
    case 'sqrt': return Math.sqrt(Math.max(0, x))
    default: return 0
  }
}

/** Adds the guides of a gdLst / avLst to `vars`, in order (later guides may use earlier ones). */
function addGuides(list: Element | undefined, vars: Map<string, number>, only?: Set<string>): void {
  for (const gd of kids(list, 'gd')) {
    const name = attr(gd, 'name')
    const fmla = attr(gd, 'fmla')
    if (!name || !fmla || (only && !only.has(name))) continue
    vars.set(name, formula(fmla, vars))
  }
}

/** Adjust values a shape sets on its preset (avLst), over the preset's defaults. */
function adjusts(prstGeom: Element | undefined, defaults: Record<string, number>, w: number, h: number): Record<string, number> {
  const vars = builtins(w, h)
  for (const [k, v] of Object.entries(defaults)) vars.set(k, v)
  addGuides(find(prstGeom, 'avLst'), vars)
  const out: Record<string, number> = {}
  for (const k of Object.keys(defaults)) out[k] = vars.get(k) ?? defaults[k]
  // A file that names its only adjust value "adj1" (or "adj") means the same thing.
  const named = new Set(kids(find(prstGeom, 'avLst'), 'gd').map((gd) => attr(gd, 'name')))
  if ('adj' in defaults && named.has('adj1') && !named.has('adj')) out.adj = vars.get('adj1') ?? defaults.adj
  return out
}

class PathBuilder {
  private parts: string[] = []
  private pts: Array<[number, number]> = []
  private cur: [number, number] = [0, 0]
  move(x: number, y: number): this {
    this.parts.push(`M${n(x)} ${n(y)}`)
    this.cur = [x, y]
    this.pts.push([x, y])
    return this
  }
  line(x: number, y: number): this {
    this.parts.push(`L${n(x)} ${n(y)}`)
    this.cur = [x, y]
    this.pts.push([x, y])
    return this
  }
  cubic(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.parts.push(`C${n(x1)} ${n(y1)} ${n(x2)} ${n(y2)} ${n(x)} ${n(y)}`)
    this.cur = [x, y]
    this.pts.push([x1, y1], [x2, y2], [x, y])
    return this
  }
  quad(x1: number, y1: number, x: number, y: number): this {
    this.parts.push(`Q${n(x1)} ${n(y1)} ${n(x)} ${n(y)}`)
    this.cur = [x, y]
    this.pts.push([x1, y1], [x, y])
    return this
  }
  /** DrawingML arcTo: from the current point, along an ellipse of radii wR, hR, from stAng swept by swAng. */
  arcTo(wR: number, hR: number, stAng: number, swAng: number): this {
    if (wR <= 0 || hR <= 0 || swAng === 0) return this
    // Angles are visual angles; the ellipse's parameter for each comes from its radii.
    const param = (a: number): number => Math.atan2(wR * Math.sin(rad(a)), hR * Math.cos(rad(a)))
    const t1 = param(stAng)
    const t2 = param(stAng + swAng)
    const cx = this.cur[0] - wR * Math.cos(t1)
    const cy = this.cur[1] - hR * Math.sin(t1)
    const steps = Math.abs(swAng) >= 21600000 ? 2 : 1
    const sweep = swAng > 0 ? 1 : 0
    for (let i = 1; i <= steps; i++) {
      const t = steps === 1 ? t2 : t1 + (sweep ? 1 : -1) * Math.PI * i
      const x = cx + wR * Math.cos(t)
      const y = cy + hR * Math.sin(t)
      const large = steps === 1 && Math.abs(swAng) > 10800000 ? 1 : 0
      this.parts.push(`A${n(wR)} ${n(hR)} 0 ${large} ${sweep} ${n(x)} ${n(y)}`)
      this.cur = [x, y]
      this.pts.push([x, y])
    }
    return this
  }
  /** An SVG arc to (x, y) on an ellipse of radii rx, ry. */
  arc(rx: number, ry: number, x: number, y: number, large = 0, sweep = 1): this {
    this.parts.push(`A${n(rx)} ${n(ry)} 0 ${large} ${sweep} ${n(x)} ${n(y)}`)
    this.cur = [x, y]
    this.pts.push([x, y])
    return this
  }
  close(): this {
    this.parts.push('Z')
    return this
  }
  poly(points: Array<[number, number]>, closed = true): this {
    points.forEach(([x, y], i) => (i ? this.line(x, y) : this.move(x, y)))
    return closed ? this.close() : this
  }
  ellipse(cx: number, cy: number, rx: number, ry: number): this {
    return this.move(cx - rx, cy).arc(rx, ry, cx + rx, cy).arc(rx, ry, cx - rx, cy).close()
  }
  get d(): string {
    return this.parts.join('')
  }
  /** Start and end points of an open outline with their directions, for arrowheads. */
  get ends(): ShapePath['ends'] {
    const p = this.pts.filter((q, i, all) => i === 0 || q[0] !== all[i - 1][0] || q[1] !== all[i - 1][1])
    if (p.length < 2) return undefined
    const [a, b] = p
    const [y, z] = [p[p.length - 2], p[p.length - 1]]
    return { start: [a[0], a[1], a[0] - b[0], a[1] - b[1]], end: [z[0], z[1], z[0] - y[0], z[1] - y[1]] }
  }
}

const shape = (b: PathBuilder, opts: Partial<ShapePath> = {}): ShapePath => ({ d: b.d, fill: true, stroke: true, ...opts })

/** Custom geometry (a:custGeom): its own guides and paths, scaled to the shape. */
function customGeometry(cust: Element, w: number, h: number): Geometry {
  const vars = builtins(w, h)
  addGuides(find(cust, 'avLst'), vars)
  addGuides(find(cust, 'gdLst'), vars)
  const val = (s: string | null): number => (s === null ? 0 : /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : vars.get(s) ?? 0)
  const paths: ShapePath[] = []
  for (const path of kids(find(cust, 'pathLst'), 'path')) {
    const pw = val(attr(path, 'w'))
    const ph = val(attr(path, 'h'))
    // Coordinates are in the path's own space when it has one, else in the shape's.
    const sx = pw > 0 ? w / pw : 1
    const sy = ph > 0 ? h / ph : 1
    const pt = (el: Element | undefined): [number, number] => [val(attr(el, 'x')) * sx, val(attr(el, 'y')) * sy]
    const b = new PathBuilder()
    let open = true
    for (const cmd of kids(path)) {
      const pts = kids(cmd, 'pt')
      switch (local(cmd)) {
        case 'moveTo': b.move(...pt(pts[0])); break
        case 'lnTo': b.line(...pt(pts[0])); break
        case 'cubicBezTo': if (pts.length === 3) b.cubic(...pt(pts[0]), ...pt(pts[1]), ...pt(pts[2])); break
        case 'quadBezTo': if (pts.length === 2) b.quad(...pt(pts[0]), ...pt(pts[1])); break
        case 'arcTo': b.arcTo(val(attr(cmd, 'wR')) * sx, val(attr(cmd, 'hR')) * sy, val(attr(cmd, 'stAng')), val(attr(cmd, 'swAng'))); break
        case 'close': b.close(); open = false; break
      }
    }
    if (!b.d) continue
    const fillAttr = attr(path, 'fill')
    paths.push({
      d: b.d,
      fill: fillAttr !== 'none',
      stroke: !/^(0|false)$/.test(attr(path, 'stroke') ?? ''),
      shade: fillAttr === 'darken' || fillAttr === 'darkenLess' || fillAttr === 'lighten' || fillAttr === 'lightenLess' ? fillAttr : undefined,
      ends: open ? b.ends : undefined
    })
  }
  const rect = find(cust, 'rect')
  const text: [number, number, number, number] = rect
    ? [val(attr(rect, 'l')), val(attr(rect, 't')), val(attr(rect, 'r')), val(attr(rect, 'b'))]
    : [0, 0, w, h]
  return { paths, text, line: paths.length > 0 && paths.every((p) => !p.fill) }
}

function star(w: number, h: number, points: number, inner: number): PathBuilder {
  const pts: Array<[number, number]> = []
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points
    const r = i % 2 ? inner : 1
    pts.push([w / 2 + (w / 2) * r * Math.cos(a), h / 2 + (h / 2) * r * Math.sin(a)])
  }
  return new PathBuilder().poly(pts)
}

function polygon(w: number, h: number, sides: number): PathBuilder {
  const pts: Array<[number, number]> = []
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides
    pts.push([w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)])
  }
  return new PathBuilder().poly(pts)
}

/** A rectangle with each corner rounded (r > 0), cut (r < 0) or square (0): tl, tr, br, bl. */
function corners(w: number, h: number, [tl, tr, br, bl]: number[]): PathBuilder {
  const b = new PathBuilder().move(Math.abs(tl), 0).line(w - Math.abs(tr), 0)
  if (tr > 0) b.arc(tr, tr, w, tr)
  else b.line(w, -tr)
  b.line(w, h - Math.abs(br))
  if (br > 0) b.arc(br, br, w - br, h)
  else b.line(w + br, h)
  b.line(Math.abs(bl), h)
  if (bl > 0) b.arc(bl, bl, 0, h - bl)
  else b.line(0, h + bl)
  b.line(0, Math.abs(tl))
  if (tl > 0) b.arc(tl, tl, tl, 0)
  else b.line(-tl, 0)
  return b.close()
}

function arrow(w: number, h: number, a1: number, a2: number): Array<[number, number]> {
  // Pointing right; the others are rotated or mirrored from this one.
  const dy = (h * a1) / 200000
  const x = w - (Math.min(w, h) * a2) / 100000
  return [[0, h / 2 - dy], [x, h / 2 - dy], [x, 0], [w, h / 2], [x, h], [x, h / 2 + dy], [0, h / 2 + dy]]
}

const full = (w: number, h: number): [number, number, number, number] => [0, 0, w, h]

/** A preset shape (a:prstGeom), or a rectangle for the ones not drawn here. */
function presetGeometry(geom: Element | undefined, w: number, h: number): Geometry {
  const name = attr(geom, 'prst') ?? 'rect'
  const ss = Math.min(w, h)
  const adj = (defaults: Record<string, number>): Record<string, number> => adjusts(geom, defaults, w, h)
  const one = (b: PathBuilder, text = full(w, h), opts: Partial<ShapePath> = {}): Geometry => ({ paths: [shape(b, opts)], text, line: false })
  const lineGeom = (b: PathBuilder): Geometry => ({ paths: [{ d: b.d, fill: false, stroke: true, ends: b.ends }], text: full(w, h), line: true })
  switch (name) {
    case 'rect':
    case 'flowChartProcess':
      return one(new PathBuilder().poly([[0, 0], [w, 0], [w, h], [0, h]]))
    case 'roundRect': {
      const r = (ss * Math.min(adj({ adj: 16667 }).adj, 50000)) / 100000
      return one(corners(w, h, [r, r, r, r]), [r * 0.29, r * 0.29, w - r * 0.29, h - r * 0.29])
    }
    case 'flowChartAlternateProcess': {
      const r = ss / 6
      return one(corners(w, h, [r, r, r, r]))
    }
    case 'round1Rect': {
      const r = (ss * adj({ adj: 16667 }).adj) / 100000
      return one(corners(w, h, [0, r, 0, 0]))
    }
    case 'round2SameRect': {
      const a = adj({ adj1: 16667, adj2: 0 })
      const r1 = (ss * a.adj1) / 100000
      const r2 = (ss * a.adj2) / 100000
      return one(corners(w, h, [r1, r1, r2, r2]))
    }
    case 'round2DiagRect': {
      const a = adj({ adj1: 16667, adj2: 0 })
      const r1 = (ss * a.adj1) / 100000
      const r2 = (ss * a.adj2) / 100000
      return one(corners(w, h, [r1, r2, r1, r2]))
    }
    case 'snip1Rect': {
      const r = (ss * adj({ adj: 16667 }).adj) / 100000
      return one(corners(w, h, [0, -r, 0, 0]))
    }
    case 'snip2SameRect': {
      const a = adj({ adj1: 16667, adj2: 0 })
      return one(corners(w, h, [-(ss * a.adj1) / 100000, -(ss * a.adj1) / 100000, -(ss * a.adj2) / 100000, -(ss * a.adj2) / 100000]))
    }
    case 'snip2DiagRect': {
      const a = adj({ adj1: 0, adj2: 16667 })
      return one(corners(w, h, [-(ss * a.adj1) / 100000, -(ss * a.adj2) / 100000, -(ss * a.adj1) / 100000, -(ss * a.adj2) / 100000]))
    }
    case 'snipRoundRect': {
      const a = adj({ adj1: 16667, adj2: 16667 })
      return one(corners(w, h, [(ss * a.adj1) / 100000, -(ss * a.adj2) / 100000, 0, 0]))
    }
    case 'flowChartPunchedCard':
      return one(corners(w, h, [-w / 5, 0, 0, 0]))
    case 'ellipse':
    case 'flowChartConnector':
    case 'flowChartOr':
    case 'flowChartSummingJunction':
    case 'cloud':
    case 'cloudCallout':
    case 'noSmoking':
    case 'smileyFace':
    case 'sun':
    case 'gear6':
    case 'gear9': {
      const k = 1 - Math.SQRT1_2
      return one(new PathBuilder().ellipse(w / 2, h / 2, w / 2, h / 2), [(w / 2) * k, (h / 2) * k, w - (w / 2) * k, h - (h / 2) * k])
    }
    case 'donut': {
      const t = (ss * adj({ adj: 25000 }).adj) / 100000
      const b = new PathBuilder().ellipse(w / 2, h / 2, w / 2, h / 2).ellipse(w / 2, h / 2, Math.max(0, w / 2 - t), Math.max(0, h / 2 - t))
      return one(b, full(w, h), { evenOdd: true })
    }
    case 'frame': {
      const t = (ss * Math.min(adj({ adj1: 12500 }).adj1, 50000)) / 100000
      const b = new PathBuilder().poly([[0, 0], [w, 0], [w, h], [0, h]]).poly([[t, t], [t, h - t], [w - t, h - t], [w - t, t]])
      return one(b, [t, t, w - t, h - t], { evenOdd: true })
    }
    case 'triangle':
    case 'flowChartExtract': {
      const x = (w * (name === 'triangle' ? adj({ adj: 50000 }).adj : 50000)) / 100000
      return one(new PathBuilder().poly([[x, 0], [w, h], [0, h]]), [x / 2, h / 2, (x + w) / 2, h])
    }
    case 'flowChartMerge':
      return one(new PathBuilder().poly([[0, 0], [w, 0], [w / 2, h]]), [w / 4, 0, (w * 3) / 4, h / 2])
    case 'rtTriangle':
      return one(new PathBuilder().poly([[0, 0], [w, h], [0, h]]), [w / 12, (h * 7) / 12, (w * 7) / 12, (h * 11) / 12])
    case 'diamond':
    case 'flowChartDecision':
      return one(new PathBuilder().poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]), [w / 4, h / 4, (w * 3) / 4, (h * 3) / 4])
    case 'parallelogram':
    case 'flowChartInputOutput': {
      const x = name === 'parallelogram' ? (ss * adj({ adj: 25000 }).adj) / 100000 : w / 5
      return one(new PathBuilder().poly([[x, 0], [w, 0], [w - x, h], [0, h]]), [x / 2, 0, w - x / 2, h])
    }
    case 'trapezoid': {
      const x = (ss * adj({ adj: 25000 }).adj) / 100000
      return one(new PathBuilder().poly([[0, h], [x, 0], [w - x, 0], [w, h]]), [x / 2, 0, w - x / 2, h])
    }
    case 'flowChartManualOperation':
      return one(new PathBuilder().poly([[0, 0], [w, 0], [(w * 4) / 5, h], [w / 5, h]]))
    case 'flowChartManualInput':
      return one(new PathBuilder().poly([[0, h / 5], [w, 0], [w, h], [0, h]]))
    case 'pentagon':
      return one(polygon(w, h, 5))
    case 'heptagon':
      return one(polygon(w, h, 7))
    case 'decagon':
      return one(polygon(w, h, 10))
    case 'dodecagon':
      return one(polygon(w, h, 12))
    case 'hexagon':
    case 'flowChartPreparation': {
      const x = name === 'hexagon' ? (ss * adj({ adj: 25000 }).adj) / 100000 : w / 5
      return one(new PathBuilder().poly([[x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h], [0, h / 2]]))
    }
    case 'octagon': {
      const x = (ss * adj({ adj: 29289 }).adj) / 100000
      return one(new PathBuilder().poly([[x, 0], [w - x, 0], [w, x], [w, h - x], [w - x, h], [x, h], [0, h - x], [0, x]]))
    }
    case 'plaque':
    case 'bevel':
      return one(corners(w, h, [ss / 6, ss / 6, ss / 6, ss / 6].map((r) => (name === 'plaque' ? r : -r))))
    case 'homePlate': {
      const x = w - (ss * adj({ adj: 50000 }).adj) / 100000
      return one(new PathBuilder().poly([[0, 0], [x, 0], [w, h / 2], [x, h], [0, h]]), [0, 0, (x + w) / 2, h])
    }
    case 'chevron': {
      const x = (ss * adj({ adj: 50000 }).adj) / 100000
      return one(new PathBuilder().poly([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2]]), [x, 0, w - x, h])
    }
    case 'rightArrow':
    case 'stripedRightArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      return one(new PathBuilder().poly(arrow(w, h, a.adj1, a.adj2)))
    }
    case 'notchedRightArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      const pts = arrow(w, h, a.adj1, a.adj2)
      const dy = (h * a.adj1) / 200000
      pts.push([(dy * (w - pts[1][0])) / (h / 2 || 1), h / 2])
      return one(new PathBuilder().poly(pts))
    }
    case 'leftArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      return one(new PathBuilder().poly(arrow(w, h, a.adj1, a.adj2).map(([x, y]) => [w - x, y])))
    }
    case 'upArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      return one(new PathBuilder().poly(arrow(h, w, a.adj1, a.adj2).map(([x, y]) => [y, h - x])))
    }
    case 'downArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      return one(new PathBuilder().poly(arrow(h, w, a.adj1, a.adj2).map(([x, y]) => [y, x])))
    }
    case 'leftRightArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      const dy = (h * a.adj1) / 200000
      const x = (ss * a.adj2) / 100000
      return one(new PathBuilder().poly([[0, h / 2], [x, 0], [x, h / 2 - dy], [w - x, h / 2 - dy], [w - x, 0], [w, h / 2], [w - x, h], [w - x, h / 2 + dy], [x, h / 2 + dy], [x, h]]))
    }
    case 'upDownArrow': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      const dx = (w * a.adj1) / 200000
      const y = (ss * a.adj2) / 100000
      return one(new PathBuilder().poly([[w / 2, 0], [w, y], [w / 2 + dx, y], [w / 2 + dx, h - y], [w, h - y], [w / 2, h], [0, h - y], [w / 2 - dx, h - y], [w / 2 - dx, y], [0, y]]))
    }
    case 'plus':
    case 'mathPlus': {
      const t = (ss * adj({ adj: name === 'plus' ? 25000 : 23520 }).adj) / 100000
      const [x1, x2, y1, y2] = name === 'plus' ? [t, w - t, t, h - t] : [w / 2 - t / 2, w / 2 + t / 2, h / 2 - t / 2, h / 2 + t / 2]
      if (name === 'plus') return one(new PathBuilder().poly([[x1, 0], [x2, 0], [x2, y1], [w, y1], [w, y2], [x2, y2], [x2, h], [x1, h], [x1, y2], [0, y2], [0, y1], [x1, y1]]))
      return one(new PathBuilder().poly([[x1, h * 0.12], [x2, h * 0.12], [x2, y1], [w * 0.88, y1], [w * 0.88, y2], [x2, y2], [x2, h * 0.88], [x1, h * 0.88], [x1, y2], [w * 0.12, y2], [w * 0.12, y1], [x1, y1]]))
    }
    case 'mathMinus': {
      const t = (h * adj({ adj1: 23520 }).adj1) / 200000
      return one(new PathBuilder().poly([[w * 0.12, h / 2 - t], [w * 0.88, h / 2 - t], [w * 0.88, h / 2 + t], [w * 0.12, h / 2 + t]]))
    }
    case 'mathEqual': {
      const a = adj({ adj1: 23520, adj2: 11760 })
      const t = (h * a.adj1) / 100000
      const g = (h * a.adj2) / 200000
      const b = new PathBuilder()
        .poly([[w * 0.12, h / 2 - g - t], [w * 0.88, h / 2 - g - t], [w * 0.88, h / 2 - g], [w * 0.12, h / 2 - g]])
        .poly([[w * 0.12, h / 2 + g], [w * 0.88, h / 2 + g], [w * 0.88, h / 2 + g + t], [w * 0.12, h / 2 + g + t]])
      return one(b)
    }
    case 'mathMultiply': {
      const t = (ss * adj({ adj1: 23520 }).adj1) / 200000
      const [cx, cy] = [w / 2, h / 2]
      const r = Math.min(w, h) * 0.38
      const pts: Array<[number, number]> = []
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2
        const [ux, uy] = [Math.cos(a), Math.sin(a)]
        const [px, py] = [-uy, ux]
        pts.push([cx + px * t - ux * t, cy + py * t - uy * t], [cx + ux * r + px * t, cy + uy * r + py * t], [cx + ux * r - px * t, cy + uy * r - py * t])
      }
      return one(new PathBuilder().poly(pts.slice(1).concat(pts.slice(0, 1))))
    }
    case 'star4': return one(star(w, h, 4, adj({ adj: 12500 }).adj / 50000))
    case 'star5': return one(star(w, h, 5, adj({ adj: 19098 }).adj / 50000))
    case 'star6': return one(star(w, h, 6, adj({ adj: 28868 }).adj / 50000))
    case 'star7': return one(star(w, h, 7, adj({ adj: 34601 }).adj / 50000))
    case 'star8': return one(star(w, h, 8, adj({ adj: 37500 }).adj / 50000))
    case 'star10': return one(star(w, h, 10, adj({ adj: 42533 }).adj / 50000))
    case 'star12': return one(star(w, h, 12, adj({ adj: 37500 }).adj / 50000))
    case 'star16': return one(star(w, h, 16, adj({ adj: 37500 }).adj / 50000))
    case 'star24': return one(star(w, h, 24, adj({ adj: 37500 }).adj / 50000))
    case 'star32': return one(star(w, h, 32, adj({ adj: 37500 }).adj / 50000))
    case 'heart':
      return one(
        new PathBuilder().move(w / 2, h / 4).cubic(w / 2, 0, 0, 0, 0, h * 0.35).cubic(0, h * 0.6, w / 2, h * 0.75, w / 2, h).cubic(w / 2, h * 0.75, w, h * 0.6, w, h * 0.35).cubic(w, 0, w / 2, 0, w / 2, h / 4).close()
      )
    case 'teardrop':
      return one(new PathBuilder().move(0, h / 2).arc(w / 2, h / 2, w / 2, 0).line(w, 0).line(w, h / 2).arc(w / 2, h / 2, w / 2, h).arc(w / 2, h / 2, 0, h / 2).close())
    case 'can':
    case 'flowChartMagneticDisk': {
      const ry = name === 'can' ? (ss * adj({ adj: 25000 }).adj) / 200000 : h / 6
      const body = new PathBuilder().move(0, ry).arc(w / 2, ry, w, ry, 0, 0).line(w, h - ry).arc(w / 2, ry, 0, h - ry, 0, 1).close()
      const top = new PathBuilder().ellipse(w / 2, ry, w / 2, ry)
      return { paths: [shape(body), shape(top, { shade: 'lighten' })], text: [0, ry * 2, w, h - ry], line: false }
    }
    case 'cube': {
      const d = (ss * adj({ adj: 25000 }).adj) / 100000
      const front = new PathBuilder().poly([[0, d], [w - d, d], [w - d, h], [0, h]])
      const top = new PathBuilder().poly([[0, d], [d, 0], [w, 0], [w - d, d]])
      const side = new PathBuilder().poly([[w - d, d], [w, 0], [w, h - d], [w - d, h]])
      return { paths: [shape(front), shape(top, { shade: 'lightenLess' }), shape(side, { shade: 'darkenLess' })], text: [0, d, w - d, h], line: false }
    }
    case 'foldedCorner': {
      const d = (ss * adj({ adj: 16667 }).adj) / 100000
      const body = new PathBuilder().poly([[0, 0], [w, 0], [w, h - d], [w - d, h], [0, h]])
      const fold = new PathBuilder().poly([[w - d, h], [w - d * 0.8, h - d * 0.8], [w, h - d]])
      return { paths: [shape(body), shape(fold, { shade: 'darkenLess' })], text: full(w, h), line: false }
    }
    case 'corner': {
      const a = adj({ adj1: 50000, adj2: 50000 })
      const y = h - (ss * a.adj1) / 100000
      const x = (ss * a.adj2) / 100000
      return one(new PathBuilder().poly([[0, 0], [x, 0], [x, y], [w, y], [w, h], [0, h]]))
    }
    case 'flowChartTerminator': {
      const r = Math.min(h / 2, w / 2)
      return one(corners(w, h, [r, r, r, r]))
    }
    case 'flowChartDelay':
      return one(new PathBuilder().move(0, 0).line(w / 2, 0).arc(w / 2, h / 2, w / 2, h).line(0, h).close())
    case 'flowChartDocument':
      return one(new PathBuilder().move(0, 0).line(w, 0).line(w, h * 0.83).cubic(w * 0.7, h * 0.66, w * 0.35, h * 1.08, 0, h * 0.88).close(), [0, 0, w, h * 0.8])
    case 'flowChartOffpageConnector':
      return one(new PathBuilder().poly([[0, 0], [w, 0], [w, h * 0.8], [w / 2, h], [0, h * 0.8]]), [0, 0, w, h * 0.8])
    case 'flowChartPredefinedProcess': {
      const outline = new PathBuilder().poly([[0, 0], [w, 0], [w, h], [0, h]])
      const bars = new PathBuilder().move(w / 8, 0).line(w / 8, h).move((w * 7) / 8, 0).line((w * 7) / 8, h)
      return { paths: [shape(outline), { d: bars.d, fill: false, stroke: true }], text: [w / 8, 0, (w * 7) / 8, h], line: false }
    }
    case 'wedgeRectCallout':
    case 'wedgeRoundRectCallout':
    case 'wedgeEllipseCallout': {
      const a = adj({ adj1: -20833, adj2: 62500 })
      const tip: [number, number] = [w / 2 + (w * a.adj1) / 100000, h / 2 + (h * a.adj2) / 100000]
      // The tail starts inside the body, which is drawn over its base.
      const across = Math.abs(tip[1] - h / 2) > Math.abs(tip[0] - w / 2)
      const tail = new PathBuilder().poly(across ? [[w / 2 - w / 12, h / 2], [w / 2 + w / 12, h / 2], tip] : [[w / 2, h / 2 - h / 12], [w / 2, h / 2 + h / 12], tip])
      const r = name === 'wedgeRoundRectCallout' ? ss / 6 : 0
      const body = name === 'wedgeEllipseCallout' ? new PathBuilder().ellipse(w / 2, h / 2, w / 2, h / 2) : corners(w, h, [r, r, r, r])
      return { paths: [shape(tail), shape(body)], text: full(w, h), line: false }
    }
    case 'leftBracket':
    case 'rightBracket':
    case 'bracketPair': {
      const r = (ss * adj({ adj: 8333 }).adj) / 100000
      const right = (x0: number, x1: number): PathBuilder => new PathBuilder().move(x0, 0).quad(x1, 0, x1, r).line(x1, h - r).quad(x1, h, x0, h)
      const parts: PathBuilder[] = name === 'rightBracket' ? [right(0, w)] : name === 'leftBracket' ? [right(w, 0)] : [right(r, 0), right(w - r, w)]
      return { paths: parts.map((b) => ({ d: b.d, fill: false, stroke: true })), text: full(w, h), line: true }
    }
    case 'leftBrace':
    case 'rightBrace':
    case 'bracePair': {
      const r = (ss * adj({ adj1: 8333 }).adj1) / 100000
      const brace = (x0: number, xm: number, x1: number): PathBuilder =>
        new PathBuilder().move(x0, 0).quad(xm, 0, xm, r).line(xm, h / 2 - r).quad(xm, h / 2, x1, h / 2).quad(xm, h / 2, xm, h / 2 + r).line(xm, h - r).quad(xm, h, x0, h)
      const parts = name === 'rightBrace' ? [brace(0, w / 2, w)] : name === 'leftBrace' ? [brace(w, w / 2, 0)] : [brace(w / 6, w / 12, 0), brace((w * 5) / 6, (w * 11) / 12, w)]
      return { paths: parts.map((b) => ({ d: b.d, fill: false, stroke: true })), text: full(w, h), line: true }
    }
    case 'arc': {
      const a = adj({ adj1: 16200000, adj2: 0 })
      const sw = (((a.adj2 - a.adj1) % 21600000) + 21600000) % 21600000 || 21600000
      const [rx, ry] = [w / 2, h / 2]
      const t = (ang: number): [number, number] => {
        const p = Math.atan2(rx * Math.sin(rad(ang)), ry * Math.cos(rad(ang)))
        return [rx + rx * Math.cos(p), ry + ry * Math.sin(p)]
      }
      const b = new PathBuilder().move(...t(a.adj1)).arcTo(rx, ry, a.adj1, sw)
      return lineGeom(b)
    }
    case 'pie':
    case 'chord': {
      const a = adj({ adj1: 0, adj2: 16200000 })
      const sw = (((a.adj2 - a.adj1) % 21600000) + 21600000) % 21600000 || 21600000
      const [rx, ry] = [w / 2, h / 2]
      const p = Math.atan2(rx * Math.sin(rad(a.adj1)), ry * Math.cos(rad(a.adj1)))
      const b = new PathBuilder().move(rx + rx * Math.cos(p), ry + ry * Math.sin(p)).arcTo(rx, ry, a.adj1, sw)
      if (name === 'pie') b.line(rx, ry)
      return one(b.close())
    }
    case 'line':
    case 'straightConnector1':
      return lineGeom(new PathBuilder().move(0, 0).line(w, h))
    case 'bentConnector2':
      return lineGeom(new PathBuilder().move(0, 0).line(w, 0).line(w, h))
    case 'bentConnector3':
    case 'bentConnector4':
    case 'bentConnector5': {
      const x = (w * adj({ adj1: 50000 }).adj1) / 100000
      return lineGeom(new PathBuilder().move(0, 0).line(x, 0).line(x, h).line(w, h))
    }
    case 'curvedConnector2':
      return lineGeom(new PathBuilder().move(0, 0).cubic(w / 2, 0, w, h / 2, w, h))
    case 'curvedConnector3':
    case 'curvedConnector4':
    case 'curvedConnector5': {
      const x = (w * adj({ adj1: 50000 }).adj1) / 100000
      return lineGeom(new PathBuilder().move(0, 0).cubic(x, 0, x, h, w, h))
    }
    default:
      return one(new PathBuilder().poly([[0, 0], [w, 0], [w, h], [0, h]]))
  }
}

/** The outline of a shape from its properties (spPr): custom geometry, a preset, or a rectangle. */
export function geometry(spPr: Element | undefined, w: number, h: number): Geometry {
  const cust = find(spPr, 'custGeom')
  if (cust) {
    const g = customGeometry(cust, w, h)
    if (g.paths.length) return g
  }
  return presetGeometry(find(spPr, 'prstGeom'), w, h)
}
