// Word documents laid out as pages (docx-preview): fonts, colours, alignment, spacing, tables with borders and
// shading, numbering, headers and footers, footnotes. The result is sanitized like every other document HTML, except
// that styles are kept: the stylesheet is parsed by the browser and rebuilt from safe declarations only, confined to
// the document's container (see src/lib/docxStyle.ts), and inline styles go through the same rules.
// The nodes are sanitized in place and mounted as they are, never turned into an HTML string and parsed again: the
// HTML parser would move a picture (<div>) or a text box (<p>) out of its paragraph, losing its alignment.
import DOMPurify from 'dompurify'
import { safeDeclaration, scopeSelectors } from '@/lib/docxStyle'

/** The class of the element the document is shown in; every document selector is confined to it. */
export const DOCX_SCOPE = 'shelf-docx'
const CLASS = 'docx'
const URI_RE = /^(?:(?:https?|mailto|shelf|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i
const MAX_CSS = 4 * 1024 * 1024

export interface RenderedDocx {
  /** Sanitized page nodes; the reader mounts a copy. */
  body: DocumentFragment
  css: string
}

interface DocxStyle {
  name?: string
  cssName?: string
  paragraphProps?: { outlineLevel?: number }
}

/** Removes the declarations of `style` that safeDeclaration refuses. */
function cleanDeclarations(style: CSSStyleDeclaration): void {
  for (let i = style.length - 1; i >= 0; i--) {
    const prop = style[i]
    if (!safeDeclaration(prop, style.getPropertyValue(prop))) style.removeProperty(prop)
  }
}

/** The document's stylesheet text, parsed and rebuilt: plain style rules only, scoped to the container. */
export function sanitizeDocxCss(text: string, scope = `.${DOCX_SCOPE}`): string {
  if (text.length > MAX_CSS) text = text.slice(0, MAX_CSS)
  const sheet = new CSSStyleSheet()
  // replaceSync never loads @import rules; anything that does not parse is dropped by the browser.
  sheet.replaceSync(text)
  const out: string[] = []
  const walk = (rules: CSSRuleList, wrap?: string): void => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        cleanDeclarations(rule.style)
        const body = rule.style.cssText
        const selectors = scopeSelectors(rule.selectorText, scope)
        if (!body || !selectors) continue
        // Only the rule's own declarations are kept, never nested rules.
        const css = `${selectors} { ${body} }`
        out.push(wrap ? `@media ${wrap} { ${css} }` : css)
      } else if (rule instanceof CSSMediaRule && !wrap) {
        // docx-preview wraps its page styles in "@media not print".
        walk(rule.cssRules, rule.media.mediaText)
      }
      // @font-face, @import, @keyframes and the rest are left out.
    }
  }
  walk(sheet.cssRules)
  return out.join('\n')
}

/** Paragraph style class → heading level, from the style name ("heading 2") or its outline level. */
function headingLevels(styles: DocxStyle[] | undefined): Map<string, number> {
  const levels = new Map<string, number>()
  for (const s of styles ?? []) {
    if (!s.cssName) continue
    const named = /^heading\s*([1-9])$/i.exec(s.name?.trim() ?? '')
    const outline = s.paragraphProps?.outlineLevel
    const level = named ? Number(named[1]) : typeof outline === 'number' && outline >= 0 && outline < 9 ? outline + 1 : 0
    if (level >= 1 && level <= 6) levels.set(s.cssName, level)
  }
  return levels
}

/** Marks heading paragraphs (they stay <p> so the document's styles still apply) for the outline and screen readers. */
function markHeadings(root: Element, levels: Map<string, number>): void {
  if (!levels.size) return
  for (const p of root.querySelectorAll('p')) {
    if (p.closest('header, footer')) continue
    for (const c of p.classList) {
      const level = levels.get(c)
      if (level) {
        p.setAttribute('role', 'heading')
        p.setAttribute('aria-level', String(level))
        break
      }
    }
  }
}

/**
 * docx-preview starts a page for every section, even a "continuous" one that Word places on the page before. An
 * empty one (often a lone section break) then shows as a blank page: those are left out, keeping at least one page.
 */
function dropEmptyPages(root: Element): void {
  const pages = [...root.querySelectorAll(`section.${CLASS}`)]
  const empty = pages.filter((page) => {
    const body = page.querySelector(':scope > article')
    return !body || (!body.textContent?.trim() && !body.querySelector('img, svg, table, math, hr'))
  })
  for (const page of empty.length === pages.length ? empty.slice(1) : empty) page.remove()
}

/**
 * Sanitizes laid-out document nodes in place, keeping their styles (Word pages, PowerPoint slides): only safe
 * declarations stay, and pictures must be embedded in the document.
 */
export function sanitizeStyledNodes(root: HTMLElement): void {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node instanceof Element) {
      const style = (node as HTMLElement).style as CSSStyleDeclaration | undefined
      if (style && node.hasAttribute('style')) {
        cleanDeclarations(style)
        if (!style.length) node.removeAttribute('style')
      }
      if (node.tagName === 'A') {
        const href = node.getAttribute('href') ?? ''
        if (/^(https?:|mailto:)/i.test(href)) node.setAttribute('rel', 'noopener noreferrer')
      }
      if (node.tagName === 'IMG') {
        node.removeAttribute('srcset')
        // Pictures are embedded in the document (data:); anything else is never loaded.
        if (!/^data:image\//i.test(node.getAttribute('src') ?? '')) node.removeAttribute('src')
      }
      if (node.localName === 'image' && node.namespaceURI === 'http://www.w3.org/2000/svg') {
        for (const name of ['href', 'xlink:href']) if (node.hasAttribute(name) && !/^data:image\//i.test(node.getAttribute(name) ?? '')) node.removeAttribute(name)
      }
    }
  })
  try {
    DOMPurify.sanitize(root, {
      IN_PLACE: true,
      USE_PROFILES: { html: true, svg: true, mathMl: true },
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea', 'iframe', 'object', 'embed', 'video', 'audio', 'foreignObject', 'use', 'link', 'meta'],
      ADD_ATTR: ['role', 'aria-level'],
      ALLOWED_URI_REGEXP: URI_RE,
      SANITIZE_NAMED_PROPS: true
    })
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes')
  }
}

type HElement = { ns?: string; tagName: string; className?: string; style?: Record<string, string> | string; children?: Array<HElement | Node | string> } & Record<string, unknown>

/**
 * docx-preview's element factory, building in `doc` instead of the page's document. In an inert document (no
 * window) nothing loads: pictures are fetched only after the nodes were sanitized and mounted in the reader.
 */
function elementFactory(doc: Document): (elem: HElement | Node | string) => Node {
  const h = (elem: HElement | Node | string): Node => {
    if (typeof elem === 'string') return doc.createTextNode(elem)
    if (elem instanceof Node) return elem
    const { ns, tagName, className, style, children, ...props } = elem
    if (tagName === '#fragment') {
      const fragment = doc.createDocumentFragment()
      for (const c of children ?? []) fragment.appendChild(h(c))
      return fragment
    }
    if (tagName === '#comment') return doc.createComment(typeof children?.[0] === 'string' ? children[0] : '')
    const el = ns ? doc.createElementNS(ns, tagName) : doc.createElement(tagName)
    if (className) el.setAttribute('class', className)
    if (typeof style === 'string') el.setAttribute('style', style)
    else if (style) Object.assign((el as HTMLElement).style, style)
    for (const [key, value] of Object.entries(props)) if (value !== undefined) (el as unknown as Record<string, unknown>)[key] = value
    for (const c of children ?? []) el.appendChild(h(c))
    return el
  }
  return h
}

/** Lays out a .docx file as pages and returns sanitized HTML and scoped CSS for the reader. */
export async function renderDocx(data: Uint8Array): Promise<RenderedDocx> {
  const { parseAsync, renderDocument } = await import('docx-preview')
  const inert = document.implementation.createHTMLDocument('')
  const options = {
    h: elementFactory(inert),
    className: CLASS,
    inWrapper: true,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    // Embedded fonts would need @font-face rules, which are never kept; the system's fonts are used.
    ignoreFonts: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    renderComments: false,
    renderChanges: false,
    // Alternative content is shown in an iframe by docx-preview: never.
    renderAltChunks: false,
    useBase64URL: true,
    experimental: false,
    debug: false
  }
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  const doc = await parseAsync(new Blob([buffer]), options)
  const nodes = await renderDocument(doc, options)
  const css: string[] = []
  const body = inert.createElement('div')
  for (const n of nodes) {
    if (n.nodeName === 'STYLE') css.push(n.textContent ?? '')
    else if (n.nodeType === Node.ELEMENT_NODE) body.appendChild(n)
  }
  dropEmptyPages(body)
  markHeadings(body, headingLevels((doc as { stylesPart?: { styles?: DocxStyle[] } }).stylesPart?.styles))
  sanitizeStyledNodes(body)
  const fragment = inert.createDocumentFragment()
  fragment.append(...body.childNodes)
  return { body: fragment, css: sanitizeDocxCss(css.join('\n')) }
}
