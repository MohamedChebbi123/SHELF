// PowerPoint presentations laid out as slides: every shape at its place, with its outline, fill, line and text, the
// pictures, tables, groups and SmartArt drawings, the slide background and the layout's and master's graphics.
// Properties a slide leaves out come from its layout placeholder, its master placeholder, the master's text styles
// and the theme, in that order (as in PowerPoint; DeckCraft's model/resolve.rs follows the same rules).
//
// The result is HTML with inline styles, which the reader sanitizes like a Word document's (only safe declarations,
// pictures as data: URIs). Lengths are in % of the slide or `cqw` (1% of the slide's width), so a slide scales as a
// whole with the reader. Text search and indexing use the simpler conversion in pptx.ts.
import JSZip from 'jszip'
import { posix } from 'node:path'
import { parseXml } from '../indexer/epub'
import { t as tx } from '../../../shared/i18n'
import type { SlideDeck } from '../../../shared/types'
import { attr, find, kids, local, relId } from './pptx'
import { geometry, type Geometry, type ShapePath } from './pptxGeometry'
import { escapeHtml, FormatError, imageMime } from './types'

const CORRUPT = (): FormatError => new FormatError(tx('This presentation appears to be corrupted or is not a valid .pptx file.'))
/** Pictures larger than this in all are left out (the slides would not fit in memory). */
const MAX_IMAGE_BYTES = 256 * 1024 * 1024
const MAX_SHAPES_PER_SLIDE = 4000
const MAX_DEPTH = 12

// ——— Package parts ———

interface Rel {
  target: string
  type: string
  external: boolean
}
type Rels = Map<string, Rel>

interface Part {
  path: string
  root: Element
  rels: Rels
}

async function readRels(zip: JSZip, partPath: string): Promise<Rels> {
  const dir = posix.dirname(partPath)
  const xml = await zip.file(`${dir}/_rels/${posix.basename(partPath)}.rels`)?.async('string')
  const map: Rels = new Map()
  if (!xml) return map
  for (const r of kids(parseXml(xml).documentElement, 'Relationship')) {
    const id = attr(r, 'Id')
    const target = attr(r, 'Target')
    if (!id || !target) continue
    const external = attr(r, 'TargetMode') === 'External'
    map.set(id, {
      target: external ? target : target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join(dir, target)),
      type: attr(r, 'Type') ?? '',
      external
    })
  }
  return map
}

// ——— Colours ———

interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

interface Palette {
  /** Theme colours by name (dk1, lt1, accent1 …), as RRGGBB. */
  scheme: Map<string, string>
  /** The colour map in force (bg1 → lt1 …). */
  map: Map<string, string>
}

const PRESET_COLORS: Record<string, string> = {
  black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', cyan: '00FFFF',
  magenta: 'FF00FF', gray: '808080', grey: '808080', darkGray: 'A9A9A9', dkGray: 'A9A9A9', lightGray: 'D3D3D3',
  ltGray: 'D3D3D3', orange: 'FFA500', purple: '800080', navy: '000080', maroon: '800000', olive: '808000',
  teal: '008080', silver: 'C0C0C0', lime: '00FF00', brown: 'A52A2A', pink: 'FFC0CB', gold: 'FFD700',
  darkBlue: '00008B', dkBlue: '00008B', darkRed: '8B0000', dkRed: '8B0000', darkGreen: '006400', dkGreen: '006400',
  lightBlue: 'ADD8E6', ltBlue: 'ADD8E6', skyBlue: '87CEEB', indigo: '4B0082', violet: 'EE82EE', tan: 'D2B48C',
  beige: 'F5F5DC', coral: 'FF7F50', salmon: 'FA8072', khaki: 'F0E68C', crimson: 'DC143C', turquoise: '40E0D0'
}
const COLOR_TAGS = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'])

const hex = (s: string | null | undefined): Rgba | null => {
  if (!s || !/^[0-9a-f]{6}$/i.test(s)) return null
  const v = parseInt(s, 16)
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255, a: 1 }
}
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v)
const pct = (el: Element): number => Number(attr(el, 'val') ?? 0) / 100000

function toHsl({ r, g, b }: Rgba): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const min = Math.min(R, G, B)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number, a: number): Rgba {
  if (s === 0) return { r: l * 255, g: l * 255, b: l * 255, a }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = (t: number): number => {
    t = ((t % 1) + 1) % 1
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }
  return { r: hue(h + 1 / 3) * 255, g: hue(h) * 255, b: hue(h - 1 / 3) * 255, a }
}

const toLinear = (c: number): number => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const fromLinear = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Colour transforms (lumMod, tint, alpha …) applied in document order. */
function applyMods(base: Rgba, el: Element): Rgba {
  let c = { ...base }
  for (const m of kids(el)) {
    const v = pct(m)
    switch (local(m)) {
      case 'alpha': c.a = clamp(v); break
      case 'alphaMod': c.a = clamp(c.a * v); break
      case 'alphaOff': c.a = clamp(c.a + v); break
      case 'lumMod': { const [h, s, l] = toHsl(c); c = fromHsl(h, s, clamp(l * v), c.a); break }
      case 'lumOff': { const [h, s, l] = toHsl(c); c = fromHsl(h, s, clamp(l + v), c.a); break }
      case 'satMod': { const [h, s, l] = toHsl(c); c = fromHsl(h, clamp(s * v), l, c.a); break }
      case 'satOff': { const [h, s, l] = toHsl(c); c = fromHsl(h, clamp(s + v), l, c.a); break }
      case 'hueOff': { const [h, s, l] = toHsl(c); c = fromHsl(h + Number(attr(m, 'val') ?? 0) / 21600000, s, l, c.a); break }
      case 'hueMod': { const [h, s, l] = toHsl(c); c = fromHsl(h * v, s, l, c.a); break }
      case 'tint': {
        const f = (x: number): number => fromLinear(toLinear(x) * v + (1 - v))
        c = { r: f(c.r), g: f(c.g), b: f(c.b), a: c.a }
        break
      }
      case 'shade': {
        const f = (x: number): number => fromLinear(toLinear(x) * v)
        c = { r: f(c.r), g: f(c.g), b: f(c.b), a: c.a }
        break
      }
      case 'comp': { const [h, s, l] = toHsl(c); c = fromHsl(h + 0.5, s, l, c.a); break }
      case 'inv': c = { r: 255 - c.r, g: 255 - c.g, b: 255 - c.b, a: c.a }; break
      case 'gray': { const y = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; c = { r: y, g: y, b: y, a: c.a }; break }
    }
  }
  return { r: clamp(c.r, 0, 255), g: clamp(c.g, 0, 255), b: clamp(c.b, 0, 255), a: clamp(c.a) }
}

/** A colour element (srgbClr, schemeClr …), resolved with the palette; `ph` stands for phClr in theme styles. */
function colorOf(el: Element | undefined, pal: Palette, ph?: Rgba | null): Rgba | null {
  if (!el) return null
  let base: Rgba | null = null
  switch (local(el)) {
    case 'srgbClr': base = hex(attr(el, 'val')); break
    case 'sysClr': base = hex(attr(el, 'lastClr')) ?? (attr(el, 'val') === 'window' ? hex('FFFFFF') : hex('000000')); break
    case 'prstClr': base = hex(PRESET_COLORS[attr(el, 'val') ?? ''] ?? null); break
    case 'scrgbClr': {
      const c = (k: string): number => fromLinear(clamp(Number(attr(el, k) ?? 0) / 100000))
      base = { r: c('r'), g: c('g'), b: c('b'), a: 1 }
      break
    }
    case 'hslClr':
      base = fromHsl(Number(attr(el, 'hue') ?? 0) / 21600000, Number(attr(el, 'sat') ?? 0) / 100000, Number(attr(el, 'lum') ?? 0) / 100000, 1)
      break
    case 'schemeClr': {
      const val = attr(el, 'val') ?? ''
      if (val === 'phClr') base = ph ?? null
      else {
        base = schemeColor(pal, val)
      }
      break
    }
  }
  return base ? applyMods(base, el) : null
}

const DEFAULT_MAP: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }

/** A theme colour by name (tx1, accent2, hlink …), through the colour map. */
function schemeColor(pal: Palette, val: string): Rgba | null {
  return hex(pal.scheme.get(pal.map.get(val) ?? DEFAULT_MAP[val] ?? val))
}

/** The colour inside a holder element (solidFill, buClr, gs …). */
const colorIn = (holder: Element | undefined, pal: Palette, ph?: Rgba | null): Rgba | null =>
  colorOf(kids(holder).find((k) => COLOR_TAGS.has(local(k))), pal, ph)

const css = (c: Rgba): string => {
  const h = (v: number): string => Math.round(v).toString(16).padStart(2, '0')
  return c.a >= 1 ? `#${h(c.r)}${h(c.g)}${h(c.b)}` : `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${+c.a.toFixed(3)})`
}

const mix = (c: Rgba, to: number, f: number): Rgba => ({ r: c.r + (to - c.r) * f, g: c.g + (to - c.g) * f, b: c.b + (to - c.b) * f, a: c.a })

// ——— Theme, masters, layouts ———

interface Fonts {
  latin: string
  ea: string
}

interface Theme {
  scheme: Map<string, string>
  major: Fonts
  minor: Fonts
  fills: Element[]
  lines: Element[]
  bgFills: Element[]
}

interface Master extends Part {
  theme: Theme
  map: Map<string, string>
  styles: { title?: Element; body?: Element; other?: Element }
  phs: Element[]
}

interface Layout extends Part {
  master: Master
  map?: Map<string, string>
  phs: Element[]
}

function readTheme(root: Element | undefined): Theme {
  const elements = find(root, 'themeElements')
  const scheme = new Map<string, string>()
  for (const c of kids(find(elements, 'clrScheme'))) {
    const v = kids(c)[0]
    const value = v && local(v) === 'srgbClr' ? attr(v, 'val') : v && local(v) === 'sysClr' ? attr(v, 'lastClr') : null
    if (value) scheme.set(local(c), value)
  }
  const fonts = (name: string): Fonts => {
    const f = find(elements, 'fontScheme', name)
    return { latin: attr(find(f, 'latin'), 'typeface') ?? '', ea: attr(find(f, 'ea'), 'typeface') ?? '' }
  }
  const fmt = find(elements, 'fmtScheme')
  return {
    scheme,
    major: fonts('majorFont'),
    minor: fonts('minorFont'),
    fills: kids(find(fmt, 'fillStyleLst')),
    lines: kids(find(fmt, 'lnStyleLst')),
    bgFills: kids(find(fmt, 'bgFillStyleLst'))
  }
}

function readMap(el: Element | undefined): Map<string, string> | undefined {
  if (!el) return undefined
  const map = new Map<string, string>()
  for (let i = 0; i < el.attributes.length; i++) map.set(el.attributes[i].localName || el.attributes[i].name, el.attributes[i].value)
  return map
}

const nvOf = (el: Element): Element | undefined => kids(el).find((k) => local(k).startsWith('nv'))
const phOf = (el: Element): Element | undefined => find(nvOf(el), 'nvPr', 'ph')
const phType = (ph: Element | undefined): string | null => (ph ? attr(ph, 'type') ?? 'obj' : null)
const phIdx = (ph: Element | undefined): number => Number(attr(ph, 'idx') ?? 0) || 0
const isTitle = (t: string | null): boolean => t === 'title' || t === 'ctrTitle'
const FOOTERS = new Set(['dt', 'ftr', 'sldNum', 'hdr'])

/** Placeholder shapes of a tree, groups included. */
function placeholders(tree: Element | undefined): Element[] {
  const out: Element[] = []
  for (const el of kids(tree)) {
    if (local(el) === 'grpSp') out.push(...placeholders(el))
    else if (phOf(el)) out.push(el)
  }
  return out
}

function compatible(own: string, other: string): boolean {
  if (isTitle(own)) return isTitle(other)
  if (['subTitle', 'body', 'obj', 'chart', 'tbl', 'clipArt', 'dgm', 'media', 'pic'].includes(own)) return !isTitle(other) && !FOOTERS.has(other)
  return own === other
}

/** The layout placeholder a slide placeholder takes its place and look from: same index, else same or a compatible type. */
function layoutPh(list: Element[], ph: Element): Element | undefined {
  const type = phType(ph)!
  const idx = phIdx(ph)
  const typed = (el: Element): string => phType(phOf(el))!
  if (idx) {
    const byIdx = list.find((el) => phIdx(phOf(el)) === idx && compatible(type, typed(el)))
    if (byIdx) return byIdx
  }
  return (
    list.find((el) => typed(el) === type && (!idx || phIdx(phOf(el)) === idx || isTitle(type))) ??
    list.find((el) => typed(el) === type) ??
    list.find((el) => compatible(type, typed(el)))
  )
}

function masterPh(master: Master, type: string): Element | undefined {
  const want = isTitle(type) ? 'title' : FOOTERS.has(type) ? type : 'body'
  return master.phs.find((el) => phType(phOf(el)) === want)
}

// ——— Rendering context ———

interface Deck {
  zip: JSZip
  width: number
  height: number
  defaultText?: Element
  tableStyles?: Element
  masters: Map<string, Master>
  layouts: Map<string, Layout>
  images: Map<string, string | null>
  imageBytes: number
  ids: number
  warnings: Set<string>
}

type Owner = 'slide' | 'layout' | 'master'

interface Ctx {
  deck: Deck
  master: Master
  layout?: Layout
  pal: Palette
  /** The part whose relationships the shapes use (slide, layout, master or a SmartArt drawing). */
  part: Part
  owner: Owner
  slideNo: number
  /** The group fill, for shapes filled with grpFill. */
  groupFill?: Fill
}

type Mat = [number, number, number, number, number, number]
const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]
const mul = (m: Mat, k: Mat): Mat => [
  m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1],
  m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3],
  m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5]
]
const translate = (x: number, y: number): Mat => [1, 0, 0, 1, x, y]
const scale = (x: number, y: number): Mat => [x, 0, 0, y, 0, 0]
const rotate = (deg: number): Mat => {
  const r = (deg * Math.PI) / 180
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]
}
const apply = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]

/** Where a shape is drawn: its matrix (local EMU → slide EMU) and its turn, for HTML boxes. */
interface Place {
  m: Mat
  w: number
  h: number
  /** Rotation in degrees, flips folded in for text. */
  rot: number
  flipH: boolean
  flipV: boolean
  /** For SmartArt shapes: the matrix of the drawing they belong to (their text rectangles use it). */
  groupBase?: Mat
}

interface Xfrm {
  x: number
  y: number
  w: number
  h: number
  rot: number
  flipH: boolean
  flipV: boolean
}

function readXfrm(el: Element | undefined): Xfrm | null {
  const off = find(el, 'off')
  const ext = find(el, 'ext')
  if (!el || !off || !ext) return null
  const num = (e: Element | undefined, k: string): number => Number(attr(e, k) ?? 0) || 0
  return {
    x: num(off, 'x'),
    y: num(off, 'y'),
    w: Math.max(0, num(ext, 'cx')),
    h: Math.max(0, num(ext, 'cy')),
    rot: num(el, 'rot') / 60000,
    flipH: attr(el, 'flipH') === '1' || attr(el, 'flipH') === 'true',
    flipV: attr(el, 'flipV') === '1' || attr(el, 'flipV') === 'true'
  }
}

function place0(parent: Place | null, x: Xfrm): Place {
  const local: Mat = mul(mul(mul(translate(x.x + x.w / 2, x.y + x.h / 2), rotate(x.rot)), scale(x.flipH ? -1 : 1, x.flipV ? -1 : 1)), translate(-x.w / 2, -x.h / 2))
  const flipH = (parent?.flipH ?? false) !== x.flipH
  const flipV = (parent?.flipV ?? false) !== x.flipV
  return { m: mul(parent?.m ?? IDENTITY, local), w: x.w, h: x.h, rot: (parent?.rot ?? 0) + x.rot, flipH, flipV, groupBase: parent?.groupBase }
}
const place = place0

/** A group's matrix for its children, which are placed in the group's child coordinates (chOff, chExt). */
function groupPlace(parent: Place | null, xfrm: Element): Place | null {
  const x = readXfrm(xfrm)
  if (!x) return parent
  const chOff = find(xfrm, 'chOff')
  const chExt = find(xfrm, 'chExt')
  const cx = Number(attr(chOff, 'x') ?? x.x) || 0
  const cy = Number(attr(chOff, 'y') ?? x.y) || 0
  const cw = Number(attr(chExt, 'cx') ?? x.w) || x.w || 1
  const ch = Number(attr(chExt, 'cy') ?? x.h) || x.h || 1
  const p = place(parent, x)
  return { ...p, m: mul(p.m, mul(scale(x.w / cw || 1, x.h / ch || 1), translate(-cx, -cy))) }
}

// ——— Lengths ———

const pctX = (d: Deck, v: number): string => `${+((v / d.width) * 100).toFixed(4)}%`
const pctY = (d: Deck, v: number): string => `${+((v / d.height) * 100).toFixed(4)}%`
/** An EMU length as a share of the slide's width (the frame is the container: 1cqw = 1% of its width). */
const cqw = (d: Deck, v: number): string => `${+((v / d.width) * 100).toFixed(4)}cqw`
const pt = (d: Deck, points: number): string => cqw(d, points * 12700)

/** An HTML box for a shape's rectangle (l, t, r, b in its own coordinates): position, size and turn on the slide. */
function boxStyle(d: Deck, p: Place, rect: [number, number, number, number] = [0, 0, p.w, p.h], extraRot = 0, textual = false): string {
  const [l, t, r, b] = rect
  const [cx, cy] = apply(p.m, (l + r) / 2, (t + b) / 2)
  const sx = Math.hypot(p.m[0], p.m[1])
  const sy = Math.hypot(p.m[2], p.m[3])
  const w = Math.abs(r - l) * sx
  const h = Math.abs(b - t) * sy
  // Text is never mirrored: a shape flipped upside down shows it turned, as PowerPoint does.
  const turn = p.rot + extraRot + (textual && p.flipV ? 180 : 0)
  const mirror = !textual && (p.flipH || p.flipV) ? ` scale(${p.flipH ? -1 : 1},${p.flipV ? -1 : 1})` : ''
  const rot = Math.abs(turn % 360) > 0.01 ? `rotate(${+turn.toFixed(3)}deg)` : ''
  const transform = rot || mirror ? `transform:${rot}${mirror};` : ''
  return `left:${pctX(d, cx - w / 2)};top:${pctY(d, cy - h / 2)};width:${pctX(d, w)};height:${pctY(d, h)};${transform}`
}

// ——— Fills and lines ———

type Fill =
  | { kind: 'none' }
  | { kind: 'solid'; color: Rgba }
  | { kind: 'grad'; stops: Array<{ pos: number; color: Rgba }>; angle: number; radial: boolean }
  | { kind: 'image'; uri: string }

const FILL_TAGS = ['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']

async function readFill(el: Element | undefined, ctx: Ctx, ph?: Rgba | null): Promise<Fill | undefined> {
  if (!el) return undefined
  switch (local(el)) {
    case 'noFill': return { kind: 'none' }
    case 'solidFill': {
      const c = colorIn(el, ctx.pal, ph)
      return c ? { kind: 'solid', color: c } : { kind: 'none' }
    }
    case 'gradFill': {
      const stops = kids(find(el, 'gsLst'), 'gs')
        .map((gs) => ({ pos: Number(attr(gs, 'pos') ?? 0) / 100000, color: colorIn(gs, ctx.pal, ph) }))
        .filter((s): s is { pos: number; color: Rgba } => s.color !== null)
        .sort((a, b) => a.pos - b.pos)
      if (!stops.length) return undefined
      const lin = find(el, 'lin')
      const path = find(el, 'path')
      return { kind: 'grad', stops, angle: Number(attr(lin, 'ang') ?? 5400000) / 60000, radial: Boolean(path) && !lin }
    }
    case 'pattFill': {
      // Patterns are shown as their foreground colour blended with the background.
      const fg = colorIn(find(el, 'fgClr'), ctx.pal, ph)
      const bg = colorIn(find(el, 'bgClr'), ctx.pal, ph)
      if (!fg) return bg ? { kind: 'solid', color: bg } : undefined
      return { kind: 'solid', color: bg ? { r: (fg.r + bg.r) / 2, g: (fg.g + bg.g) / 2, b: (fg.b + bg.b) / 2, a: Math.max(fg.a, bg.a) } : fg }
    }
    case 'blipFill': {
      const uri = await picture(ctx, find(el, 'blip'))
      return uri ? { kind: 'image', uri } : undefined
    }
    case 'grpFill': return ctx.groupFill ?? { kind: 'none' }
  }
  return undefined
}

const fillChild = (el: Element | undefined): Element | undefined => kids(el).find((k) => FILL_TAGS.includes(local(k)))

/** A theme style reference (fillRef, lnRef …): its index and colour. */
function styleRef(sp: Element | undefined, name: string, pal: Palette): { idx: number; color: Rgba | null } | null {
  const ref = find(sp, 'style', name)
  if (!ref) return null
  return { idx: Number(attr(ref, 'idx') ?? 0) || 0, color: colorIn(ref, pal) }
}

/** The fill of a shape: its own, else its placeholders', else from the theme style it refers to. */
async function shapeFill(ctx: Ctx, chain: Element[]): Promise<Fill | undefined> {
  for (const s of chain) {
    const own = fillChild(find(s, 'spPr'))
    if (own) return readFill(own, ctx)
    const ref = styleRef(s, 'fillRef', ctx.pal)
    if (ref) {
      if (ref.idx === 0) return { kind: 'none' }
      const list = ref.idx >= 1001 ? ctx.master.theme.bgFills : ctx.master.theme.fills
      const f = list[(ref.idx >= 1001 ? ref.idx - 1001 : ref.idx - 1)] as Element | undefined
      return (await readFill(f, ctx, ref.color)) ?? (ref.color ? { kind: 'solid', color: ref.color } : undefined)
    }
  }
  return undefined
}

interface Line {
  color: Rgba | null
  grad?: Fill
  width: number
  dash: string | null
  cap: string | null
  head: Element | undefined
  tail: Element | undefined
}

async function shapeLine(ctx: Ctx, chain: Element[]): Promise<Line | null> {
  const lines: Element[] = []
  let ph: Rgba | null = null
  for (const s of chain) {
    const ln = find(s, 'spPr', 'ln')
    if (ln) lines.push(ln)
    const ref = styleRef(s, 'lnRef', ctx.pal)
    if (ref) {
      ph = ref.color
      const themed = ref.idx > 0 ? ctx.master.theme.lines[ref.idx - 1] : undefined
      if (themed) lines.push(themed)
      break
    }
  }
  if (!lines.length) return null
  const firstChildOf = (names: string[]): Element | undefined => {
    for (const l of lines) {
      const c = kids(l).find((k) => names.includes(local(k)))
      if (c) return c
    }
    return undefined
  }
  const fillEl = firstChildOf(FILL_TAGS)
  if (!fillEl) return null
  const fill = await readFill(fillEl, ctx, ph)
  if (!fill || fill.kind === 'none' || fill.kind === 'image') return null
  const width = Number(attr(lines.find((l) => l.hasAttribute('w')), 'w') ?? 9525) || 0
  return {
    color: fill.kind === 'solid' ? fill.color : fill.stops[0].color,
    grad: fill.kind === 'grad' ? fill : undefined,
    width,
    dash: attr(firstChildOf(['prstDash']), 'val') ?? null,
    cap: attr(lines.find((l) => l.hasAttribute('cap')), 'cap') ?? null,
    head: firstChildOf(['headEnd']),
    tail: firstChildOf(['tailEnd'])
  }
}

const DASHES: Record<string, number[]> = {
  dash: [4, 3], sysDash: [3, 1], dot: [1, 3], sysDot: [1, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3],
  lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1]
}

function newId(d: Deck): string {
  // DOMPurify keeps ids that carry its prefix as they are, so references to them stay intact.
  return `user-content-pptx${++d.ids}`
}

/** SVG paint for a fill, adding its gradient or picture to `defs`. */
function paint(d: Deck, f: Fill | undefined, defs: string[], shade?: ShapePath['shade']): string {
  if (!f || f.kind === 'none') return 'none'
  if (f.kind === 'solid') {
    let c = f.color
    if (shade === 'darken') c = mix(c, 0, 0.4)
    else if (shade === 'darkenLess') c = mix(c, 0, 0.2)
    else if (shade === 'lighten') c = mix(c, 255, 0.4)
    else if (shade === 'lightenLess') c = mix(c, 255, 0.2)
    return css(c)
  }
  const id = newId(d)
  if (f.kind === 'image') {
    defs.push(`<pattern id="${id}" patternUnits="objectBoundingBox" patternContentUnits="objectBoundingBox" width="1" height="1"><image href="${escapeHtml(f.uri)}" width="1" height="1" preserveAspectRatio="none"/></pattern>`)
    return `url(#${id})`
  }
  const stops = f.stops.map((s) => `<stop offset="${+s.pos.toFixed(4)}" stop-color="${css({ ...s.color, a: 1 })}"${s.color.a < 1 ? ` stop-opacity="${+s.color.a.toFixed(3)}"` : ''}/>`).join('')
  if (f.radial) defs.push(`<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.7">${stops}</radialGradient>`)
  else {
    const a = (f.angle * Math.PI) / 180
    const [dx, dy] = [Math.cos(a) / 2, Math.sin(a) / 2]
    defs.push(`<linearGradient id="${id}" x1="${+(0.5 - dx).toFixed(4)}" y1="${+(0.5 - dy).toFixed(4)}" x2="${+(0.5 + dx).toFixed(4)}" y2="${+(0.5 + dy).toFixed(4)}">${stops}</linearGradient>`)
  }
  return `url(#${id})`
}

/** CSS background for a fill (slide backgrounds). */
function background(f: Fill | undefined): string {
  if (!f || f.kind === 'none') return ''
  if (f.kind === 'solid') return `background:${css(f.color)};`
  if (f.kind === 'image') return `background:url('${f.uri}') center / 100% 100% no-repeat;`
  const stops = f.stops.map((s) => `${css(s.color)} ${+(s.pos * 100).toFixed(2)}%`).join(',')
  return f.radial ? `background:radial-gradient(circle,${stops});` : `background:linear-gradient(${+(f.angle + 90).toFixed(2)}deg,${stops});`
}

/** An arrowhead at (x, y), pointing along (dx, dy). */
function arrowhead(end: Element | undefined, [x, y, dx, dy]: [number, number, number, number], line: Line): string {
  const type = attr(end, 'type')
  if (!type || type === 'none') return ''
  const size = (v: string | null): number => (v === 'sm' ? 2 : v === 'lg' ? 5 : 3)
  const lw = Math.max(line.width, 9525)
  const len = size(attr(end!, 'len')) * lw
  const wid = size(attr(end!, 'w')) * lw
  const k = Math.hypot(dx, dy) || 1
  const [ux, uy] = [dx / k, dy / k]
  const [px, py] = [-uy, ux]
  const at = (along: number, across: number): string => `${Math.round(x - ux * along + px * across)} ${Math.round(y - uy * along + py * across)}`
  const color = css(line.color!)
  switch (type) {
    case 'oval':
      return `<ellipse cx="${Math.round(x)}" cy="${Math.round(y)}" rx="${Math.round(len / 2)}" ry="${Math.round(wid / 2)}" fill="${color}"/>`
    case 'diamond':
      return `<path d="M${at(-len / 2, 0)}L${at(0, wid / 2)}L${at(len / 2, 0)}L${at(0, -wid / 2)}Z" fill="${color}"/>`
    case 'arrow':
      return `<path d="M${at(len, wid / 2)}L${at(0, 0)}L${at(len, -wid / 2)}" fill="none" stroke="${color}" stroke-width="${Math.round(lw)}" stroke-linejoin="round"/>`
    case 'stealth':
      return `<path d="M${at(0, 0)}L${at(len, wid / 2)}L${at(len * 0.6, 0)}L${at(len, -wid / 2)}Z" fill="${color}"/>`
    default:
      return `<path d="M${at(0, 0)}L${at(len, wid / 2)}L${at(len, -wid / 2)}Z" fill="${color}"/>`
  }
}

/** The outline of a shape as an SVG covering the slide, drawn through the shape's matrix. */
function shapeSvg(d: Deck, p: Place, geom: Geometry, fill: Fill | undefined, line: Line | null, opacity?: number): string {
  const defs: string[] = []
  const body: string[] = []
  for (const path of geom.paths) {
    const f = path.fill && !geom.line ? paint(d, fill, defs, path.shade) : 'none'
    const stroke = path.stroke && line ? (line.grad ? paint(d, line.grad, defs) : css(line.color!)) : 'none'
    if (f === 'none' && stroke === 'none') continue
    let a = `<path d="${path.d}" fill="${f}"`
    if (path.evenOdd) a += ' fill-rule="evenodd"'
    if (stroke !== 'none' && line) {
      a += ` stroke="${stroke}" stroke-width="${Math.max(1, Math.round(line.width))}"`
      if (line.cap === 'rnd') a += ' stroke-linecap="round"'
      else if (line.cap === 'sq') a += ' stroke-linecap="square"'
      const dash = line.dash ? DASHES[line.dash] : undefined
      if (dash) a += ` stroke-dasharray="${dash.map((v) => Math.round(v * Math.max(line.width, 9525))).join(' ')}"`
      a += ' stroke-linejoin="round"'
    }
    body.push(`${a}/>`)
    if (line && path.ends) body.push(arrowhead(line.head, path.ends.start, line), arrowhead(line.tail, path.ends.end, line))
  }
  if (!body.length) return ''
  const m = p.m.map((v, i) => (i < 4 ? +v.toFixed(6) : Math.round(v))).join(' ')
  const op = opacity !== undefined && opacity < 1 ? ` opacity="${+opacity.toFixed(3)}"` : ''
  return `<svg class="pptx-g" viewBox="0 0 ${d.width} ${d.height}" preserveAspectRatio="none" aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}<g transform="matrix(${m})"${op}>${body.join('')}</g></svg>`
}

// ——— Pictures ———

async function picture(ctx: Ctx, blip: Element | undefined): Promise<string | null> {
  const id = attr(blip, 'embed')
  const rel = id ? ctx.part.rels.get(id) : undefined
  if (!rel || rel.external) return null
  const d = ctx.deck
  if (d.images.has(rel.target)) return d.images.get(rel.target)!
  const mime = imageMime(rel.target)
  const file = d.zip.file(rel.target)
  let uri: string | null = null
  if (!mime) d.warnings.add(`Picture format not shown: ${posix.basename(rel.target)}`)
  else if (file) {
    const bytes = await file.async('uint8array')
    if (d.imageBytes + bytes.byteLength > MAX_IMAGE_BYTES) d.warnings.add('Some pictures were left out: the presentation is too large.')
    else {
      d.imageBytes += bytes.byteLength
      uri = `data:${mime};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}`
    }
  }
  d.images.set(rel.target, uri)
  return uri
}

async function pictureHtml(ctx: Ctx, el: Element, p: Place, chain: Element[]): Promise<string> {
  const blipFill = find(el, 'blipFill')
  const blip = find(blipFill, 'blip')
  const uri = await picture(ctx, blip)
  const spPr = chain.map((s) => find(s, 'spPr')).find((s) => find(s, 'prstGeom') || find(s, 'custGeom')) ?? find(el, 'spPr')
  const geom = geometry(spPr, p.w, p.h)
  const line = await shapeLine(ctx, chain)
  let html = ''
  if (uri) {
    const src = find(blipFill, 'srcRect')
    const crop = (k: string): number => Number(attr(src, k) ?? 0) / 100000
    const [l, t, r, b] = [crop('l'), crop('t'), crop('r'), crop('b')]
    const fw = 1 - l - r || 1
    const fh = 1 - t - b || 1
    const prst = attr(find(spPr, 'prstGeom'), 'prst')
    let radius = ''
    if (prst === 'ellipse') radius = 'border-radius:50%;'
    else if (prst === 'roundRect') {
      const adj = Number(/val\s+(-?\d+)/.exec(attr(find(spPr, 'prstGeom', 'avLst', 'gd'), 'fmla') ?? '')?.[1] ?? 16667)
      const rr = (Math.min(p.w, p.h) * Math.min(adj, 50000)) / 100000
      radius = `border-radius:${+((rr / (p.w || 1)) * 100).toFixed(3)}% / ${+((rr / (p.h || 1)) * 100).toFixed(3)}%;`
    }
    const alpha = find(blip, 'alphaModFix')
    const opacity = alpha ? `opacity:${clamp(Number(attr(alpha, 'amt') ?? 100000) / 100000)};` : ''
    const gray = find(blip, 'grayscl') ? 'filter:grayscale(1);' : ''
    const alt = attr(find(nvOf(el), 'cNvPr'), 'descr') ?? ''
    html += `<div class="pptx-pic" style="${boxStyle(ctx.deck, p)}${radius}${opacity}"><img src="${uri}" alt="${escapeHtml(alt)}" style="left:${+((-l / fw) * 100).toFixed(4)}%;top:${+((-t / fh) * 100).toFixed(4)}%;width:${+((1 / fw) * 100).toFixed(4)}%;height:${+((1 / fh) * 100).toFixed(4)}%;${gray}"></div>`
  }
  if (line) html += shapeSvg(ctx.deck, p, { ...geom, line: false }, { kind: 'none' }, line)
  return html
}

// ——— Text ———

const SUBSTITUTES: Record<string, string> = {
  calibri: 'Carlito', 'calibri light': 'Carlito', cambria: 'Caladea', arial: 'Liberation Sans', helvetica: 'Liberation Sans',
  'arial narrow': 'Liberation Sans Narrow', 'times new roman': 'Liberation Serif', times: 'Liberation Serif',
  'courier new': 'Liberation Mono', courier: 'Liberation Mono', 'segoe ui': 'Noto Sans', 'century gothic': 'URW Gothic',
  'bookman old style': 'URW Bookman', 'palatino linotype': 'P052', 'book antiqua': 'P052', verdana: 'DejaVu Sans', tahoma: 'DejaVu Sans'
}

const cleanFont = (name: string): string => name.replace(/[^\p{L}\p{N} ._&-]/gu, '').trim().slice(0, 64)

function fontStack(names: string[]): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = cleanFont(raw)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push(`'${name}'`)
    const sub = SUBSTITUTES[name.toLowerCase()]
    if (sub && !seen.has(sub.toLowerCase())) {
      seen.add(sub.toLowerCase())
      out.push(`'${sub}'`)
    }
  }
  const first = names[0] ?? ''
  const generic = /mono|courier|consolas|code/i.test(first)
    ? 'monospace'
    : /serif|times|georgia|garamond|cambria|book|palatino|minion|baskerville|didot|bodoni|caslon|roman/i.test(first) && !/sans/i.test(first)
      ? 'serif'
      : 'sans-serif'
  return [...out, generic].join(',')
}

/** Characters of the Wingdings and Symbol fonts used for bullets, as Unicode. */
const SYMBOL_BULLETS: Record<string, string> = {
  '§': '▪', 'Ø': '➢', 'ü': '✓', 'q': '❑', 'v': '❖', 'n': '■', 'l': '●', 'o': '○', 'w': '⬥', 'Ü': '✓', 'à': '➔', 'è': '➜', 'ª': '◆', '·': '•', '\uF0B7': '•', '\uF0A7': '▪', '\uF0D8': '➢', '\uF0FC': '✓'
}

interface TextSrc {
  /** List-style levels from the shape and its placeholders, then the fontRef, then the master text style. */
  levels: (level: number) => { para: Element[]; run: Element[] }
  font: { major: Fonts; minor: Fonts }
}

/** Builds the level-style lookup for a shape (or a table cell). */
function textSources(ctx: Ctx, chain: Element[], group: Element | undefined, extra: Element | undefined, tableCell = false): TextSrc {
  const fontRef = find(chain.find((s) => find(s, 'style', 'fontRef')), 'style', 'fontRef')
  let refRun: Element | undefined
  if (fontRef || extra) {
    // A stand-in run property element for the style's font and colour.
    const doc = (fontRef ?? extra)!.ownerDocument
    refRun = doc.createElement('defRPr')
    const face = attr(fontRef, 'idx')
    if (face === 'major' || face === 'minor') {
      const latin = doc.createElement('latin')
      latin.setAttribute('typeface', face === 'major' ? '+mj-lt' : '+mn-lt')
      refRun.appendChild(latin)
    }
    const color = kids(fontRef).find((k) => COLOR_TAGS.has(local(k)))
    if (color) {
      const solid = doc.createElement('solidFill')
      solid.appendChild(color.cloneNode(true))
      refRun.appendChild(solid)
    }
  }
  const master = ctx.master.styles
  const lists = chain.map((s) => find(s, 'txBody', 'lstStyle')).filter((l): l is Element => Boolean(l))
  return {
    font: { major: ctx.master.theme.major, minor: ctx.master.theme.minor },
    levels: (level) => {
      const name = `lvl${Math.min(level, 8) + 1}pPr`
      const own = lists.map((l) => find(l, name)).filter((l): l is Element => Boolean(l))
      const tail: Element[] = []
      for (const l of tableCell ? [master.other, ctx.deck.defaultText] : [group]) {
        const lvl = find(l, name) ?? find(l, 'defPPr')
        if (lvl) tail.push(lvl)
      }
      if (tableCell) {
        const run = [...(extra ? [extra] : []), ...own.map((e) => find(e, 'defRPr')), ...tail.map((e) => find(e, 'defRPr'))].filter((e): e is Element => Boolean(e))
        return { para: [...own, ...tail], run }
      }
      const run = [...own.map((e) => find(e, 'defRPr')), refRun, ...tail.map((e) => find(e, 'defRPr'))].filter((e): e is Element => Boolean(e))
      return { para: [...own, ...tail], run }
    }
  }
}

/** The master text style group a shape draws from: title, body, other, or the presentation default for free shapes. */
function groupStyle(ctx: Ctx, type: string | null): Element | undefined {
  if (type === null) return ctx.deck.defaultText
  if (isTitle(type)) return ctx.master.styles.title
  if (['body', 'obj', 'subTitle', 'tbl', 'chart', 'dgm', 'media', 'pic', 'clipArt'].includes(type)) return ctx.master.styles.body
  return ctx.master.styles.other
}

const firstAttr = (list: Element[], name: string): string | null => {
  for (const el of list) {
    const v = attr(el, name)
    if (v !== null && v !== '') return v
  }
  return null
}
const firstChild = (list: Element[], names: string[]): Element | undefined => {
  for (const el of list) {
    const c = kids(el).find((k) => names.includes(local(k)))
    if (c) return c
  }
  return undefined
}
const on = (v: string | null): boolean => v === '1' || v === 'true' || v === 'on'

interface TextOpts {
  /** normAutofit: font scale and line spacing reduction. */
  fontScale: number
  lnReduction: number
}

function autoNumber(type: string, n: number): string {
  const alpha = (k: number): string => {
    let s = ''
    for (let v = k; v > 0; v = Math.floor((v - 1) / 26)) s = String.fromCharCode(97 + ((v - 1) % 26)) + s
    return s
  }
  const roman = (k: number): string => {
    const table: Array<[number, string]> = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
    let s = ''
    let v = k
    for (const [q, r] of table) while (v >= q) { s += r; v -= q }
    return s
  }
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(.*)$/.exec(type)
  const kind = m?.[1] ?? 'arabic'
  const style = m?.[2] ?? 'Period'
  const v = kind === 'alphaLc' ? alpha(n) : kind === 'alphaUc' ? alpha(n).toUpperCase() : kind === 'romanLc' ? roman(n) : kind === 'romanUc' ? roman(n).toUpperCase() : String(n)
  if (style === 'ParenBoth') return `(${v})`
  if (style === 'ParenR') return `${v})`
  if (style === 'Plain') return v
  if (style === 'Minus') return `- ${v} -`
  return `${v}.`
}

/** The HTML of a text body: paragraphs with their runs, bullets and spacing. */
function textHtml(ctx: Ctx, body: Element | undefined, src: TextSrc, opts: TextOpts): { html: string; text: string } {
  const d = ctx.deck
  const out: string[] = []
  let plain = ''
  const counters: number[] = []
  const lastNum: Array<string | null> = []
  const paras = kids(body, 'p')
  paras.forEach((p, i) => {
    const pPr = find(p, 'pPr')
    const level = Math.min(8, Math.max(0, Number(attr(pPr, 'lvl') ?? 0) || 0))
    const lv = src.levels(level)
    const paraChain = [...(pPr ? [pPr] : []), ...lv.para]
    const runBase = [...(find(pPr, 'defRPr') ? [find(pPr, 'defRPr')!] : []), ...lv.run]
    const runs = kids(p).filter((k) => ['r', 'fld', 'br'].includes(local(k)))
    const sized = (list: Element[]): number => (Number(firstAttr(list, 'sz') ?? 1800) / 100) * opts.fontScale
    const firstRun = runs.find((r) => local(r) !== 'br')
    const firstRunChain = firstRun ? [...(find(firstRun, 'rPr') ? [find(firstRun, 'rPr')!] : []), ...runBase] : [...(find(p, 'endParaRPr') ? [find(p, 'endParaRPr')!] : []), ...runBase]
    const size = sized(firstRunChain)

    const style: string[] = [`font-size:${pt(d, size)}`]
    const algn = firstAttr(paraChain, 'algn') ?? 'l'
    const align = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify', thaiDist: 'justify', justLow: 'justify' }[algn] ?? 'left'
    if (align !== 'left') style.push(`text-align:${align}`)
    const rtl = on(firstAttr(paraChain, 'rtl'))
    if (rtl) style.push('direction:rtl')
    const marL = Number(firstAttr(paraChain, 'marL') ?? 0) || 0
    const indent = Number(firstAttr(paraChain, 'indent') ?? 0) || 0
    if (marL) style.push(`padding-${rtl ? 'right' : 'left'}:${cqw(d, marL)}`)
    if (indent) style.push(`text-indent:${cqw(d, indent)}`)
    const spacing = (el: Element | undefined): number | null => {
      const ptsEl = find(el, 'spcPts')
      if (ptsEl) return Number(attr(ptsEl, 'val') ?? 0) / 100
      const pctEl = find(el, 'spcPct')
      if (pctEl) return (Number(attr(pctEl, 'val') ?? 0) / 100000) * size
      return null
    }
    const lnSpc = firstChild(paraChain, ['lnSpc'])
    const lnPts = find(lnSpc, 'spcPts')
    if (lnPts) style.push(`line-height:${pt(d, (Number(attr(lnPts, 'val') ?? 0) / 100) * (1 - opts.lnReduction))}`)
    else {
      const factor = lnSpc && find(lnSpc, 'spcPct') ? Number(attr(find(lnSpc, 'spcPct')!, 'val') ?? 100000) / 100000 : 1
      style.push(`line-height:${+(1.2 * factor * (1 - opts.lnReduction)).toFixed(4)}`)
    }
    const before = i > 0 ? spacing(firstChild(paraChain, ['spcBef'])) : null
    const after = spacing(firstChild(paraChain, ['spcAft']))
    if (before) style.push(`margin-top:${pt(d, before)}`)
    if (after) style.push(`margin-bottom:${pt(d, after)}`)

    const runHtml: string[] = []
    let paraText = ''
    let firstColor: Rgba | null = null
    let firstFont = ''
    for (const r of runs) {
      if (local(r) === 'br') {
        runHtml.push('<br>')
        paraText += '\n'
        continue
      }
      const rPr = find(r, 'rPr')
      const chain = [...(rPr ? [rPr] : []), ...runBase]
      let text = find(r, 't')?.textContent ?? ''
      if (local(r) === 'fld' && attr(r, 'type') === 'slidenum') text = String(ctx.slideNo)
      if (!text) continue
      const s: string[] = []
      const sz = sized(chain)
      if (Math.abs(sz - size) > 0.01) s.push(`font-size:${pt(d, sz)}`)
      const face = (k: string): string | null => {
        const t = attr(firstChild(chain, [k]), 'typeface') ?? null
        if (!t) return null
        if (t.startsWith('+mj')) return t.endsWith('ea') ? src.font.major.ea : src.font.major.latin
        if (t.startsWith('+mn')) return t.endsWith('ea') ? src.font.minor.ea : src.font.minor.latin
        return t
      }
      const latin = face('latin') ?? src.font.minor.latin
      const fonts = fontStack([latin, face('ea') ?? '', face('cs') ?? ''].filter(Boolean))
      s.push(`font-family:${fonts}`)
      if (on(firstAttr(chain, 'b'))) s.push('font-weight:700')
      if (on(firstAttr(chain, 'i'))) s.push('font-style:italic')
      const link = find(rPr, 'hlinkClick')
      const href = link ? ctx.part.rels.get(relId(link) ?? '') : undefined
      const url = href?.external && /^(https?:|mailto:)/i.test(href.target) ? href.target : null
      const u = firstAttr(chain, 'u')
      const strike = firstAttr(chain, 'strike')
      const deco = [(u && u !== 'none') || (url && !u) ? 'underline' : '', strike && strike !== 'noStrike' ? 'line-through' : ''].filter(Boolean)
      if (deco.length) s.push(`text-decoration:${deco.join(' ')}`)
      const cap = firstAttr(chain, 'cap')
      if (cap === 'all') s.push('text-transform:uppercase')
      else if (cap === 'small') s.push('font-variant:small-caps')
      const spc = Number(firstAttr(chain, 'spc') ?? 0)
      if (spc) s.push(`letter-spacing:${pt(d, spc / 100)}`)
      const baseline = Number(firstAttr(chain, 'baseline') ?? 0)
      if (baseline) s.push(`vertical-align:${baseline > 0 ? 'super' : 'sub'}`, `font-size:${pt(d, sz * 0.65)}`)
      const fillEl = firstChild(chain, ['solidFill', 'noFill', 'gradFill'])
      let color: Rgba | null = null
      if (url && !find(rPr, 'solidFill')) color = schemeColor(ctx.pal, 'hlink')
      else if (fillEl && local(fillEl) === 'solidFill') color = colorIn(fillEl, ctx.pal)
      else if (fillEl && local(fillEl) === 'gradFill') color = colorIn(find(fillEl, 'gsLst', 'gs'), ctx.pal)
      else if (fillEl && local(fillEl) === 'noFill') color = { r: 0, g: 0, b: 0, a: 0 }
      color ??= schemeColor(ctx.pal, 'tx1')
      if (color) s.push(`color:${css(color)}`)
      const highlight = colorIn(firstChild(chain, ['highlight']), ctx.pal)
      if (highlight) s.push(`background:${css(highlight)}`)
      if (!firstColor) {
        firstColor = color
        firstFont = fonts
      }
      const span = `<span style="${s.join(';')}">${escapeHtml(text)}</span>`
      runHtml.push(url ? `<a href="${escapeHtml(url)}">${span}</a>` : span)
      paraText += text
    }

    const hasText = paraText.replace(/\n/g, '').trim().length > 0
    // Bullets and numbers: the paragraph's own, else from its level style.
    const bullet = hasText ? firstChild(paraChain, ['buNone', 'buAutoNum', 'buChar', 'buBlip']) : undefined
    let marker = ''
    if (bullet && local(bullet) !== 'buNone' && local(bullet) !== 'buBlip') {
      const buFont = firstChild(paraChain, ['buFont', 'buFontTx'])
      const symbolFont = buFont && local(buFont) === 'buFont' ? attr(buFont, 'typeface') ?? '' : ''
      let char: string
      if (local(bullet) === 'buAutoNum') {
        const type = attr(bullet, 'type') ?? 'arabicPeriod'
        if (lastNum[level] !== type) counters[level] = Number(attr(bullet, 'startAt') ?? 1) - 1
        counters[level] = (counters[level] ?? 0) + 1
        lastNum[level] = type
        char = autoNumber(type, counters[level])
      } else {
        char = attr(bullet, 'char') ?? '•'
        if (/wingdings|symbol|webdings/i.test(symbolFont)) char = SYMBOL_BULLETS[char] ?? '•'
      }
      const sz = firstChild(paraChain, ['buSzPct', 'buSzPts', 'buSzTx'])
      const buSize = sz && local(sz) === 'buSzPct' ? size * (Number(attr(sz, 'val') ?? 100000) / 100000) : sz && local(sz) === 'buSzPts' ? Number(attr(sz, 'val') ?? 0) / 100 : size
      const clr = firstChild(paraChain, ['buClr', 'buClrTx'])
      const buColor = clr && local(clr) === 'buClr' ? colorIn(clr, ctx.pal) : firstColor
      const face = symbolFont && !/wingdings|symbol|webdings/i.test(symbolFont) ? fontStack([symbolFont]) : firstFont
      const width = indent < 0 ? `min-width:${cqw(d, -indent)};` : 'padding-right:0.4em;'
      marker = `<span class="pptx-bu" style="${width}font-size:${pt(d, buSize)};${buColor ? `color:${css(buColor)};` : ''}${face ? `font-family:${face};` : ''}text-indent:0">${escapeHtml(char)}</span>`
    } else if (hasText) {
      lastNum[level] = null
    }
    if (hasText) for (let k = level + 1; k < counters.length; k++) lastNum[k] = null
    // An empty paragraph keeps its line, at the size of its end mark.
    out.push(`<p style="${style.join(';')}">${marker}${runHtml.length ? runHtml.join('') : '<br>'}</p>`)
    plain += (plain ? '\n' : '') + paraText
  })
  return { html: out.join(''), text: plain }
}

/** Body properties (insets, anchor, wrap, autofit…) from the shape and its placeholders. */
function bodyProps(chain: Element[], isTextBox: boolean, isPh: boolean) {
  const bodies = chain.map((s) => find(s, 'txBody', 'bodyPr') ?? find(s, 'bodyPr')).filter((b): b is Element => Boolean(b))
  const num = (k: string, def: number): number => {
    const v = firstAttr(bodies, k)
    return v === null ? def : Number(v) || 0
  }
  const fit = firstChild(bodies, ['normAutofit', 'spAutoFit', 'noAutofit'])
  return {
    l: num('lIns', 91440),
    t: num('tIns', 45720),
    r: num('rIns', 91440),
    b: num('bIns', 45720),
    anchor: firstAttr(bodies, 'anchor') ?? (isPh || isTextBox ? 't' : 'ctr'),
    anchorCtr: on(firstAttr(bodies, 'anchorCtr')),
    wrap: firstAttr(bodies, 'wrap') !== 'none',
    vert: firstAttr(bodies, 'vert') ?? 'horz',
    rot: num('rot', 0) / 60000,
    fontScale: fit && local(fit) === 'normAutofit' ? Number(attr(fit, 'fontScale') ?? 100000) / 100000 : 1,
    lnReduction: fit && local(fit) === 'normAutofit' ? Number(attr(fit, 'lnSpcReduction') ?? 0) / 100000 : 0
  }
}

// ——— Shapes ———

interface Drawn {
  html: string[]
  /** The slide title's text, for the outline. */
  title: string | null
  count: number
}

/** The shape, its layout placeholder and its master placeholder, in that order. */
function chainOf(ctx: Ctx, el: Element): Element[] {
  const ph = phOf(el)
  if (!ph) return [el]
  const out = [el]
  if (ctx.owner === 'slide' && ctx.layout) {
    const lp = layoutPh(ctx.layout.phs, ph)
    if (lp) out.push(lp)
    const mp = masterPh(ctx.master, phType(phOf(lp ?? el)) ?? 'obj')
    if (mp) out.push(mp)
  } else if (ctx.owner === 'layout') {
    const mp = masterPh(ctx.master, phType(ph) ?? 'obj')
    if (mp) out.push(mp)
  }
  return out
}

function xfrmOf(chain: Element[], kind: string): Xfrm | null {
  for (const s of chain) {
    const x = readXfrm(kind === 'graphicFrame' ? find(s, 'xfrm') : find(s, 'spPr', 'xfrm'))
    if (x) return x
  }
  return null
}

async function textBox(ctx: Ctx, chain: Element[], p: Place, geom: Geometry, el: Element, drawn: Drawn, txBody?: Element, txXfrm?: Element): Promise<void> {
  const body = txBody ?? find(el, 'txBody')
  if (!body || !kids(body, 'p').some((q) => (q.textContent ?? '').trim())) return
  const ph = phOf(el)
  const type = phType(ph)
  const isTextBox = attr(find(nvOf(el), 'cNvSpPr'), 'txBox') === '1'
  const bp = bodyProps(chain, isTextBox, Boolean(ph))
  const src = textSources(ctx, chain, groupStyle(ctx, type), undefined)
  const { html, text } = textHtml(ctx, body, src, { fontScale: bp.fontScale, lnReduction: bp.lnReduction })
  const d = ctx.deck
  // SmartArt drawings give the text its own rectangle; otherwise it is the outline's text rectangle.
  let place = p
  let rect = geom.text
  const tx = readXfrm(txXfrm)
  if (tx) {
    // Given in the drawing's coordinates, not the shape's.
    place = place0({ m: p.groupBase ?? IDENTITY, w: 0, h: 0, rot: 0, flipH: false, flipV: false }, tx)
    rect = [0, 0, tx.w, tx.h]
  }
  const justify = bp.anchor === 'ctr' ? 'center' : bp.anchor === 'b' ? 'flex-end' : 'flex-start'
  const style = [
    boxStyle(d, place, rect, bp.rot, true).replace(/;$/, ''),
    `padding:${cqw(d, bp.t)} ${cqw(d, bp.r)} ${cqw(d, bp.b)} ${cqw(d, bp.l)}`,
    justify !== 'flex-start' ? `justify-content:${justify}` : '',
    bp.anchorCtr ? 'align-items:center' : '',
    bp.wrap ? '' : 'white-space:pre',
    bp.vert === 'vert' || bp.vert === 'eaVert' || bp.vert === 'wordArtVert' ? 'writing-mode:vertical-rl' : bp.vert === 'vert270' ? 'writing-mode:vertical-rl;rotate:180deg' : ''
  ].filter(Boolean)
  const heading = isTitle(type) && ctx.owner === 'slide' && !drawn.title
  if (heading) drawn.title = text.replace(/\s+/g, ' ').trim()
  const role = heading ? ` role="heading" aria-level="2" aria-label="${escapeHtml(drawn.title!)}"` : ''
  drawn.html.push(`<div class="pptx-tx"${role} style="${style.join(';')}"><div>${html}</div></div>`)
}

async function shapeHtml(ctx: Ctx, el: Element, parent: Place | null, drawn: Drawn, depth: number): Promise<void> {
  if (depth > MAX_DEPTH || drawn.count > MAX_SHAPES_PER_SLIDE) return
  const kind = local(el)
  if (kind === 'AlternateContent') {
    // Newer content (equations, ink, 3D models) comes with a fallback that every version can show.
    const pick = find(el, 'Fallback') ?? find(el, 'Choice')
    for (const c of kids(pick)) await shapeHtml(ctx, c, parent, drawn, depth + 1)
    return
  }
  if (!['sp', 'cxnSp', 'pic', 'grpSp', 'graphicFrame', 'contentPart'].includes(kind)) return
  const cNvPr = find(nvOf(el), 'cNvPr')
  if (attr(cNvPr, 'hidden') === '1' || attr(cNvPr, 'hidden') === 'true') return
  // Layout and master placeholders only shape the slide's own placeholders; they are not drawn.
  if (ctx.owner !== 'slide' && phOf(el)) return
  drawn.count++

  if (kind === 'grpSp') {
    const grpSpPr = find(el, 'grpSpPr')
    const xfrm = find(grpSpPr, 'xfrm')
    const gp = xfrm ? groupPlace(parent, xfrm) : parent
    const fill = await readFill(fillChild(grpSpPr), ctx)
    const inner: Ctx = fill ? { ...ctx, groupFill: fill } : ctx
    for (const c of kids(el)) if (!['nvGrpSpPr', 'grpSpPr'].includes(local(c))) await shapeHtml(inner, c, gp, drawn, depth + 1)
    return
  }

  const chain = chainOf(ctx, el)
  const x = xfrmOf(chain, kind)
  if (!x) return
  const p = place(parent, x)

  if (kind === 'pic') {
    drawn.html.push(await pictureHtml(ctx, el, p, chain))
    return
  }
  if (kind === 'graphicFrame') {
    await graphicFrame(ctx, el, p, parent, drawn, depth)
    return
  }
  if (kind === 'contentPart') return

  const spPr = chain.map((s) => find(s, 'spPr')).find((s) => find(s, 'prstGeom') || find(s, 'custGeom')) ?? find(el, 'spPr')
  const geom = geometry(spPr, x.w, x.h)
  const fill = geom.line ? undefined : await shapeFill(ctx, chain)
  const line = await shapeLine(ctx, chain)
  const svg = shapeSvg(ctx.deck, p, geom, fill, line)
  if (svg) drawn.html.push(svg)
  await textBox(ctx, chain, p, geom, el, drawn, undefined, find(el, 'txXfrm'))
}

/** Graphic frames: tables, SmartArt (its stored drawing), OLE objects (their picture) and charts (a labelled box). */
async function graphicFrame(ctx: Ctx, el: Element, p: Place, parent: Place | null, drawn: Drawn, depth: number): Promise<void> {
  const data = find(el, 'graphic', 'graphicData')
  const tbl = find(data, 'tbl')
  if (tbl) {
    drawn.html.push(await tableHtml(ctx, tbl, p))
    return
  }
  const uri = attr(data, 'uri') ?? ''
  if (uri.endsWith('/diagram')) {
    const relIds = find(data, 'relIds')
    const dm = ctx.part.rels.get(attr(relIds, 'dm') ?? '')
    const dmXml = dm ? await ctx.deck.zip.file(dm.target)?.async('string') : undefined
    const ext = dmXml ? [...parseXml(dmXml).getElementsByTagName('*')].find((e) => local(e) === 'dataModelExt') : undefined
    const drawingRel = ext ? ctx.part.rels.get(attr(ext, 'relId') ?? '') : undefined
    const xml = drawingRel ? await ctx.deck.zip.file(drawingRel.target)?.async('string') : undefined
    if (drawingRel && xml) {
      const root = parseXml(xml).documentElement
      const part: Part = { path: drawingRel.target, root, rels: await readRels(ctx.deck.zip, drawingRel.target) }
      // The drawing's shapes are placed relative to the frame.
      const frame = readXfrm(find(el, 'xfrm'))
      const base = mul(parent?.m ?? IDENTITY, translate(frame?.x ?? 0, frame?.y ?? 0))
      const gp: Place = { m: base, w: p.w, h: p.h, rot: parent?.rot ?? 0, flipH: false, flipV: false, groupBase: base }
      for (const c of kids(find(root, 'spTree'))) await shapeHtml({ ...ctx, part }, c, gp, drawn, depth + 1)
      return
    }
    ctx.deck.warnings.add('SmartArt without a stored drawing is not shown.')
    return
  }
  if (uri.endsWith('/ole')) {
    const pic = [...el.getElementsByTagName('*')].find((e) => local(e) === 'pic')
    if (pic) {
      const fallback: Place = p
      const own = readXfrm(find(pic, 'spPr', 'xfrm'))
      drawn.html.push(await pictureHtml(ctx, pic, own ? place(parent, own) : fallback, [pic]))
    }
    return
  }
  if (uri.endsWith('/chart') || uri.includes('chartex')) {
    drawn.html.push(`<div class="pptx-chart" style="${boxStyle(ctx.deck, p)}"><span>${escapeHtml(tx('Chart'))}</span></div>`)
    ctx.deck.warnings.add('Charts are shown as placeholders.')
  }
}

// ——— Tables ———

interface CellStyle {
  fill?: Element
  fillRef?: Element
  text?: Element
  borders: Partial<Record<'left' | 'right' | 'top' | 'bottom' | 'insideH' | 'insideV', Element>>
}

function tableStyle(ctx: Ctx, tbl: Element): Map<string, CellStyle> {
  const parts = new Map<string, CellStyle>()
  const id = find(tbl, 'tblPr', 'tableStyleId')?.textContent?.trim()
  const styles = ctx.deck.tableStyles
  if (!styles) return parts
  const style = kids(styles, 'tblStyle').find((s) => attr(s, 'styleId') === (id || attr(styles, 'def')))
  for (const part of kids(style)) {
    const tcStyle = find(part, 'tcStyle')
    const borders: CellStyle['borders'] = {}
    for (const b of kids(find(tcStyle, 'tcBdr'))) {
      const name = local(b) as keyof CellStyle['borders']
      const ln = find(b, 'ln') ?? find(b, 'lnRef')
      if (ln) borders[name] = ln
    }
    parts.set(local(part), { fill: fillChild(find(tcStyle, 'fill')), fillRef: find(tcStyle, 'fillRef'), text: find(part, 'tcTxStyle'), borders })
  }
  return parts
}

async function borderCss(ctx: Ctx, ln: Element | undefined): Promise<string | null> {
  if (!ln) return null
  if (local(ln) === 'lnRef') {
    const idx = Number(attr(ln, 'idx') ?? 0)
    const themed = ctx.master.theme.lines[idx - 1]
    const color = colorIn(ln, ctx.pal)
    if (!themed || !color) return null
    const w = Number(attr(themed, 'w') ?? 9525)
    return `${pt(ctx.deck, w / 12700)} solid ${css(color)}`
  }
  const f = fillChild(ln)
  if (!f || local(f) === 'noFill') return 'none'
  const fill = await readFill(f, ctx)
  if (!fill || fill.kind !== 'solid') return null
  const w = Number(attr(ln, 'w') ?? 12700)
  const dash = attr(find(ln, 'prstDash'), 'val')
  return `${pt(ctx.deck, Math.max(w, 3175) / 12700)} ${dash && /dot/i.test(dash) ? 'dotted' : dash && dash !== 'solid' ? 'dashed' : 'solid'} ${css(fill.color)}`
}

async function tableHtml(ctx: Ctx, tbl: Element, p: Place): Promise<string> {
  const d = ctx.deck
  const tblPr = find(tbl, 'tblPr')
  const flag = (k: string): boolean => on(attr(tblPr, k) ?? null)
  const styles = tableStyle(ctx, tbl)
  const cols = kids(find(tbl, 'tblGrid'), 'gridCol').map((c) => Number(attr(c, 'w') ?? 0) || 0)
  const total = cols.reduce((a, b) => a + b, 0) || 1
  const rows = kids(tbl, 'tr')
  const colgroup = `<colgroup>${cols.map((w) => `<col style="width:${+((w / total) * 100).toFixed(3)}%">`).join('')}</colgroup>`
  const out: string[] = []
  for (let r = 0; r < rows.length; r++) {
    const tr = rows[r]
    const cells: string[] = []
    let c = 0
    for (const tc of kids(tr, 'tc')) {
      const col = c
      c += Math.max(1, Number(attr(tc, 'gridSpan') ?? 1) || 1)
      if (on(attr(tc, 'hMerge')) || on(attr(tc, 'vMerge'))) continue
      // Table style parts from the general to the specific, as PowerPoint applies them.
      const applied: CellStyle[] = []
      const add = (name: string): void => {
        const s = styles.get(name)
        if (s) applied.push(s)
      }
      add('wholeTbl')
      const dataRow = r - (flag('firstRow') ? 1 : 0)
      if (flag('bandRow') && dataRow >= 0 && !(flag('lastRow') && r === rows.length - 1)) add(dataRow % 2 === 0 ? 'band1H' : 'band2H')
      if (flag('bandCol')) add((col - (flag('firstCol') ? 1 : 0)) % 2 === 0 ? 'band1V' : 'band2V')
      if (flag('lastCol') && c >= cols.length) add('lastCol')
      if (flag('firstCol') && col === 0) add('firstCol')
      if (flag('lastRow') && r === rows.length - 1) add('lastRow')
      if (flag('firstRow') && r === 0) add('firstRow')
      const tcPr = find(tc, 'tcPr')
      const s: string[] = []
      let fill: Fill | undefined = await readFill(fillChild(tcPr), ctx)
      for (let k = applied.length - 1; k >= 0 && !fill; k--) {
        const a = applied[k]
        if (a.fill) fill = await readFill(a.fill, ctx)
        else if (a.fillRef) {
          const color = colorIn(a.fillRef, ctx.pal)
          if (color) fill = { kind: 'solid', color }
        }
      }
      if (fill && fill.kind !== 'none') s.push(background(fill).replace(/;$/, ''))
      const side = async (own: string, outer: 'left' | 'right' | 'top' | 'bottom', inner: 'insideV' | 'insideH', edge: boolean): Promise<void> => {
        let b = await borderCss(ctx, find(tcPr, own))
        for (let k = applied.length - 1; k >= 0 && b === null; k--) b = await borderCss(ctx, applied[k].borders[edge ? outer : inner])
        if (b) s.push(`border-${outer}:${b}`)
      }
      await side('lnL', 'left', 'insideV', col === 0)
      await side('lnR', 'right', 'insideV', c >= cols.length)
      await side('lnT', 'top', 'insideH', r === 0)
      await side('lnB', 'bottom', 'insideH', r === rows.length - 1)
      const mar = (k: string, def: number): string => cqw(d, Number(attr(tcPr, k) ?? def) || 0)
      s.push(`padding:${mar('marT', 45720)} ${mar('marR', 91440)} ${mar('marB', 45720)} ${mar('marL', 91440)}`)
      const anchor = attr(tcPr, 'anchor')
      s.push(`vertical-align:${anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top'}`)
      // Text of the style part (bold, colour) under the cell's own formatting.
      let extra: Element | undefined
      for (const a of applied) {
        if (!a.text) continue
        const doc = a.text.ownerDocument
        extra ??= doc.createElement('defRPr')
        if (attr(a.text, 'b')) extra.setAttribute('b', on(attr(a.text, 'b')) ? '1' : '0')
        if (attr(a.text, 'i')) extra.setAttribute('i', on(attr(a.text, 'i')) ? '1' : '0')
        const color = kids(a.text).find((k) => COLOR_TAGS.has(local(k))) ?? kids(find(a.text, 'fontRef')).find((k) => COLOR_TAGS.has(local(k)))
        if (color) {
          for (const old of kids(extra, 'solidFill')) extra.removeChild(old)
          const solid = doc.createElement('solidFill')
          solid.appendChild(color.cloneNode(true))
          extra.appendChild(solid)
        }
      }
      const src = textSources(ctx, [tc], undefined, extra, true)
      const { html } = textHtml(ctx, find(tc, 'txBody'), src, { fontScale: 1, lnReduction: 0 })
      const span = Math.max(1, Number(attr(tc, 'gridSpan') ?? 1) || 1)
      const rowSpan = Math.max(1, Number(attr(tc, 'rowSpan') ?? 1) || 1)
      cells.push(`<td${span > 1 ? ` colspan="${Math.min(span, 100)}"` : ''}${rowSpan > 1 ? ` rowspan="${Math.min(rowSpan, 100)}"` : ''} style="${s.join(';')}">${html}</td>`)
    }
    const h = Number(attr(tr, 'h') ?? 0) || 0
    out.push(`<tr${h ? ` style="height:${cqw(d, h)}"` : ''}>${cells.join('')}</tr>`)
  }
  const box = boxStyle(d, p).replace(/height:[^;]*;/, '')
  return `<table class="pptx-tbl" style="${box}">${colgroup}<tbody>${out.join('')}</tbody></table>`
}

// ——— Slides ———

async function loadPart(zip: JSZip, path: string): Promise<Part | null> {
  const xml = await zip.file(path)?.async('string')
  if (!xml) return null
  return { path, root: parseXml(xml).documentElement, rels: await readRels(zip, path) }
}

async function loadMaster(d: Deck, path: string): Promise<Master | null> {
  const cached = d.masters.get(path)
  if (cached) return cached
  const part = await loadPart(d.zip, path)
  if (!part) return null
  const themeRel = [...part.rels.values()].find((r) => r.type.endsWith('/theme'))
  const themeXml = themeRel ? await d.zip.file(themeRel.target)?.async('string') : undefined
  const theme = readTheme(themeXml ? parseXml(themeXml).documentElement : undefined)
  const txStyles = find(part.root, 'txStyles')
  const master: Master = {
    ...part,
    theme,
    map: readMap(find(part.root, 'clrMap')) ?? new Map(),
    styles: { title: find(txStyles, 'titleStyle'), body: find(txStyles, 'bodyStyle'), other: find(txStyles, 'otherStyle') },
    phs: placeholders(find(part.root, 'cSld', 'spTree'))
  }
  d.masters.set(path, master)
  return master
}

async function loadLayout(d: Deck, path: string): Promise<Layout | null> {
  const cached = d.layouts.get(path)
  if (cached) return cached
  const part = await loadPart(d.zip, path)
  if (!part) return null
  const masterRel = [...part.rels.values()].find((r) => r.type.endsWith('/slideMaster'))
  const master = masterRel ? await loadMaster(d, masterRel.target) : null
  if (!master) return null
  const layout: Layout = { ...part, master, map: readMap(find(part.root, 'clrMapOvr', 'overrideClrMapping')), phs: placeholders(find(part.root, 'cSld', 'spTree')) }
  d.layouts.set(path, layout)
  return layout
}

/** A slide's background: its own, else its layout's, else its master's. */
async function slideBackground(ctx: Ctx, slide: Part): Promise<string> {
  for (const part of [slide, ctx.layout, ctx.master]) {
    const bg = find(part?.root, 'cSld', 'bg')
    if (!bg || !part) continue
    const inner: Ctx = { ...ctx, part }
    const bgPr = find(bg, 'bgPr')
    if (bgPr) return background(await readFill(fillChild(bgPr), inner))
    const ref = find(bg, 'bgRef')
    if (ref) {
      const idx = Number(attr(ref, 'idx') ?? 0)
      const color = colorIn(ref, ctx.pal)
      const list = idx >= 1001 ? ctx.master.theme.bgFills : ctx.master.theme.fills
      const f = list[idx >= 1001 ? idx - 1001 : idx - 1] as Element | undefined
      return background((await readFill(f, inner, color)) ?? (color ? { kind: 'solid', color } : undefined))
    }
  }
  const white = schemeColor(ctx.pal, 'bg1')
  return white ? `background:${css(white)};` : ''
}

/** Speaker notes: the notes page's body placeholder, as plain paragraphs. */
async function notesHtml(d: Deck, slide: Part): Promise<string> {
  const rel = [...slide.rels.values()].find((r) => r.type.endsWith('/notesSlide'))
  const xml = rel ? await d.zip.file(rel.target)?.async('string') : undefined
  if (!xml) return ''
  const tree = find(parseXml(xml).documentElement, 'cSld', 'spTree')
  const paras: string[] = []
  for (const sp of kids(tree, 'sp')) {
    if (phType(phOf(sp)) !== 'body') continue
    for (const p of kids(find(sp, 'txBody'), 'p')) {
      const text = kids(p)
        .map((k) => (local(k) === 'br' ? '\n' : local(k) === 'r' || local(k) === 'fld' ? find(k, 't')?.textContent ?? '' : ''))
        .join('')
      if (text.trim()) paras.push(`<p>${escapeHtml(text).replace(/\n/g, '<br>')}</p>`)
    }
  }
  return paras.length ? `<div class="pptx-notes"><p class="pptx-notes-label">${escapeHtml(tx('Speaker notes'))}</p>${paras.join('')}</div>` : ''
}

/** Lays out every visible slide of a .pptx file. */
export async function layoutSlides(bytes: Uint8Array): Promise<SlideDeck> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw CORRUPT()
  }
  const presentation = await loadPart(zip, 'ppt/presentation.xml')
  if (!presentation) throw CORRUPT()
  const size = find(presentation.root, 'sldSz')
  const width = Number(attr(size, 'cx') ?? 0) || 12192000
  const height = Number(attr(size, 'cy') ?? 0) || 6858000
  const stylesRel = [...presentation.rels.values()].find((r) => r.type.endsWith('/tableStyles'))
  const stylesXml = stylesRel ? await zip.file(stylesRel.target)?.async('string') : undefined
  const d: Deck = {
    zip,
    width,
    height,
    defaultText: find(presentation.root, 'defaultTextStyle'),
    tableStyles: stylesXml ? parseXml(stylesXml).documentElement : undefined,
    masters: new Map(),
    layouts: new Map(),
    images: new Map(),
    imageBytes: 0,
    ids: 0,
    warnings: new Set()
  }
  const firstNumber = Number(attr(presentation.root, 'firstSlideNum') ?? 1) || 1
  const sections: string[] = []
  let n = 0
  let position = 0
  for (const sid of kids(find(presentation.root, 'sldIdLst'), 'sldId')) {
    const rel = presentation.rels.get(relId(sid) ?? '')
    const slide = rel ? await loadPart(zip, rel.target) : null
    position++
    if (!slide) continue
    if (attr(slide.root, 'show') === '0') continue
    n++
    const layoutRel = [...slide.rels.values()].find((r) => r.type.endsWith('/slideLayout'))
    const layout = layoutRel ? await loadLayout(d, layoutRel.target) : null
    const master = layout?.master ?? (d.masters.values().next().value as Master | undefined)
    if (!master) continue
    const map = readMap(find(slide.root, 'clrMapOvr', 'overrideClrMapping')) ?? layout?.map ?? master.map
    const pal: Palette = { scheme: master.theme.scheme, map }
    const ctx: Ctx = { deck: d, master, layout: layout ?? undefined, pal, part: slide, owner: 'slide', slideNo: firstNumber + position - 1 }
    const drawn: Drawn = { html: [], title: null, count: 0 }
    // The master's graphics, then the layout's, then the slide's own shapes.
    const showLayout = attr(slide.root, 'showMasterSp') !== '0'
    const showMaster = showLayout && attr(layout?.root, 'showMasterSp') !== '0'
    if (showMaster) for (const el of kids(find(master.root, 'cSld', 'spTree'))) await shapeHtml({ ...ctx, part: master, owner: 'master' }, el, null, drawn, 0)
    if (showLayout && layout) for (const el of kids(find(layout.root, 'cSld', 'spTree'))) await shapeHtml({ ...ctx, part: layout, owner: 'layout' }, el, null, drawn, 0)
    for (const el of kids(find(slide.root, 'cSld', 'spTree'))) await shapeHtml(ctx, el, null, drawn, 0)
    const label = tx('Slide {n}', { n })
    const heading = drawn.title ? '' : `<h2 class="pptx-label">${escapeHtml(label)}</h2>`
    sections.push(
      `<section class="pptx-slide" aria-label="${escapeHtml(label)}">${heading}<div class="pptx-frame" style="aspect-ratio:${width} / ${height};${await slideBackground(ctx, slide)}">${drawn.html.join('')}</div>${await notesHtml(d, slide)}</section>`
    )
  }
  if (!n) throw new FormatError(tx('This presentation has no slides.'))
  return { width, height, html: sections.join('\n'), warnings: [...d.warnings].slice(0, 20) }
}
