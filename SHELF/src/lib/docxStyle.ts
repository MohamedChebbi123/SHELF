// Safety rules for the CSS of a Word document laid out by docx-preview (src/components/reader/docxRender.ts).
// docx-preview writes values taken from the document's XML straight into CSS text, so a crafted file could write any
// CSS. The browser parses that text; only plain style rules survive, each selector is confined to the document's
// container, and declarations that load resources or escape the page are dropped.

/** Functions that load a resource or run code. A `url()` is kept only when it holds a picture inside the document. */
const RESOURCE_FN = /(?:^|[^a-z0-9_-])(image-set|-webkit-image-set|image|cross-fade|element|paint|expression|env|src)\s*\(/i
const DANGEROUS = /javascript:|vbscript:|-moz-binding|behavior\s*:|@import/i
const URL_FN = /url\(\s*(['"]?)(.*?)\1\s*\)/gi
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml)[;,]/i

/** True when a declaration may stay in the document's styles (stylesheet or style attribute). */
export function safeDeclaration(property: string, value: string): boolean {
  const prop = property.trim().toLowerCase()
  const v = value.trim()
  if (prop === 'behavior' || prop === '-moz-binding') return false
  if (DANGEROUS.test(v) || RESOURCE_FN.test(v)) return false
  // Fixed and sticky boxes could cover Shelf's own interface; the container also clips what it paints.
  if (prop === 'position' && /fixed|sticky/i.test(v)) return false
  if (/url\(/i.test(v)) {
    const urls = [...v.matchAll(URL_FN)]
    // Every url( must be a complete url(...) holding a picture embedded in the document.
    if (urls.length !== (v.match(/url\(/gi) ?? []).length) return false
    if (!urls.every((m) => SAFE_DATA_IMAGE.test(m[2].trim()))) return false
  }
  return true
}

/** Splits a selector list at its top-level commas (not inside parentheses, brackets or quotes). */
export function splitSelectors(list: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
    } else if (c === '"' || c === "'") quote = c
    else if (c === '\\') i++
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1)
    else if (c === ',' && depth === 0) {
      out.push(list.slice(start, i))
      start = i + 1
    }
  }
  out.push(list.slice(start))
  return out.map((s) => s.trim()).filter(Boolean)
}

/**
 * Confines every selector of a list to descendants of `scope`. Selectors aimed at the page itself (`:root`, `html`,
 * `body`, anywhere in the selector) are left out: docx-preview never writes them, so only a crafted file would.
 * Returns '' when no selector is left.
 */
export function scopeSelectors(list: string, scope: string): string {
  return splitSelectors(list)
    .filter((sel) => !/(?:^|[\s>+~,(])(?::root|html|body)(?![\w-])/i.test(sel))
    .map((sel) => `${scope} ${sel}`)
    .join(', ')
}
