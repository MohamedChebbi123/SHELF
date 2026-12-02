// Validation for user CSS. Custom CSS may restyle Shelf, but it can never load resources, run code,
// or hide the application / confirmation dialogs. It is inserted as text into a <style> element only.
import { MAX_CUSTOM_CSS } from '@shared/appearance'

export interface CssProblem {
  line: number
  message: string
}
export interface CssReport {
  ok: boolean
  errors: CssProblem[]
  warnings: CssProblem[]
  rules: number
}

const ALLOWED_AT = new Set(['media', 'supports', 'keyframes', '-webkit-keyframes', 'container', 'layer', 'property'])
const NESTING_AT = new Set(['media', 'supports', 'container', 'layer'])
const RESOURCE_FN = /(?:^|[^a-z0-9_-])(url|image-set|-webkit-image-set|image|cross-fade|element|paint|expression|env)\s*\(/i
const DANGEROUS = /javascript:|vbscript:|behavior\s*:|-moz-binding|@import|@font-face|@namespace|@charset/i
const LOCKED_PROPS = new Set(['display', 'visibility', 'opacity', 'pointer-events', 'transform', 'filter', 'zoom', 'content', 'position', 'clip-path', 'mask', 'scale'])
/** Elements whose hiding would hide the whole interface. */
const ROOT_ELEMENTS = new Set(['*', 'html', 'body', ':root', '#root'])
const ROOT_HOOKS = ['app', 'backdrop']
/** Recovery and confirmation UI must always stay visible and usable. */
const PROTECTED_HOOKS = ['dialog', 'overlay', 'recovery']
const PROTECTED_ROLES = ['dialog', 'alertdialog']

/**
 * Canonical form of a selector: no comments or quotes, no spaces around attribute syntax, lower case,
 * :is()/:where() unwrapped — so `[ data-shelf = "APP" i ]` and `:is([data-shelf=app])` are recognised.
 */
export function normalizeSelector(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+[is]\s*\]/gi, ']') // attribute case flags: [data-shelf="APP" i]
    .replace(/["']/g, '')
    .replace(/:(?:is|where|matches|-webkit-any)\(/gi, '(')
    .replace(/\s+/g, ' ')
    .replace(/\s*([[\]=~|^$*()])\s*/g, '$1')
    .toLowerCase()
    .trim()
}

/** True when an attribute selector on `attr` in a normalized selector could match one of `names` (any operator). */
function targets(sel: string, attr: string, names: string[]): boolean {
  const re = new RegExp('\\[' + attr + '([~|^$*]?)=([^\\]]*)\\]', 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(sel))) {
    const op = m[1]
    const value = m[2]
    if (!value) continue
    for (const n of names) {
      const hit =
        op === '' || op === '~'
          ? n === value
          : op === '|'
            ? n === value || n.startsWith(value + '-')
            : op === '^'
              ? n.startsWith(value)
              : op === '$'
                ? n.endsWith(value)
                : n.includes(value)
      if (hit) return true
    }
  }
  return false
}

/** A selector that targets the document root or the app shell (hiding it would hide all of Shelf). */
function isRootish(sel: string): boolean {
  const s = normalizeSelector(sel).replace(/[()]/g, '')
  if (ROOT_ELEMENTS.has(s)) return true
  if (/^(?:\*|html|body|:root|#root)(?::[a-z-]+)*$/.test(s)) return true
  // A compound made of an optional element and attribute selectors only, e.g. "div[data-shelf=app]".
  return /^[a-z*]*(?:\[[^\]]*\])+(?::[a-z-]+)*$/.test(s) && targets(s, 'data-shelf', ROOT_HOOKS)
}

/** Any selector that could reach a dialog, its overlay or the recovery bar. */
function isProtected(prelude: string): boolean {
  const s = normalizeSelector(prelude)
  return targets(s, 'data-shelf', PROTECTED_HOOKS) || targets(s, 'role', PROTECTED_ROLES) || /\[(?:role|data-shelf)\]/.test(s)
}

interface Block {
  prelude: string
  body: string
  line: number
  /** Absolute index in the source where the block body starts. */
  bodyLine: number
  /** The selector as written (string contents intact), for selector checks. */
  rawPrelude: string
  statement?: boolean
}

function lineAt(src: string, index: number): number {
  let n = 1
  for (let i = 0; i < index && i < src.length; i++) if (src.charCodeAt(i) === 10) n++
  return n
}

/** Replaces comments with spaces and string contents with 'x' (keeping offsets), reporting lexical errors. */
function mask(src: string, errors: CssProblem[]): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      if (end === -1) {
        errors.push({ line: lineAt(src, i), message: 'Comment is never closed (missing */).' })
        out += src.slice(i).replace(/[^\n]/g, ' ')
        break
      }
      out += src.slice(i, end + 2).replace(/[^\n]/g, ' ')
      i = end + 2
      continue
    }
    if (c === '"' || c === "'") {
      let j = i + 1
      let closed = false
      while (j < src.length) {
        if (src[j] === '\\') {
          j += 2
          continue
        }
        if (src[j] === '\n') break
        if (src[j] === c) {
          closed = true
          break
        }
        j++
      }
      if (!closed) {
        errors.push({ line: lineAt(src, i), message: 'String is never closed.' })
        out += c + src.slice(i + 1, j).replace(/[^\n]/g, 'x')
        i = j
        continue
      }
      out += c + src.slice(i + 1, j).replace(/[^\n]/g, 'x') + c
      i = j + 1
      continue
    }
    if (c === '\\') errors.push({ line: lineAt(src, i), message: 'Backslash escapes are only allowed inside strings.' })
    if (c === '<') errors.push({ line: lineAt(src, i), message: 'HTML is not allowed in custom CSS.' })
    out += c
    i++
  }
  return out
}

function blocks(masked: string, base: number, src: string, errors: CssProblem[]): Block[] {
  const out: Block[] = []
  let i = 0
  let start = 0
  while (i < masked.length) {
    const c = masked[i]
    if (c === '{') {
      let depth = 1
      let j = i + 1
      while (j < masked.length && depth) {
        if (masked[j] === '{') depth++
        else if (masked[j] === '}') depth--
        j++
      }
      if (depth) {
        errors.push({ line: lineAt(src, base + i), message: 'Block is never closed (missing }).' })
        return out
      }
      out.push({ prelude: masked.slice(start, i).trim(), rawPrelude: src.slice(base + start, base + i).trim(), body: masked.slice(i + 1, j - 1), line: lineAt(src, base + start + (masked.slice(start, i).length - masked.slice(start, i).trimStart().length)), bodyLine: base + i + 1 })
      i = j
      start = i
      continue
    }
    if (c === '}') {
      errors.push({ line: lineAt(src, base + i), message: 'Unexpected } (no matching {).' })
      start = i + 1
    }
    if (c === ';') {
      const stmt = masked.slice(start, i).trim()
      // Statement at-rules (no block), e.g. "@layer base, theme;"
      if (stmt.startsWith('@')) out.push({ prelude: stmt, rawPrelude: stmt, body: '', line: lineAt(src, base + start), bodyLine: base + i, statement: true })
      start = i + 1
    }
    i++
  }
  const rest = masked.slice(start).trim()
  if (rest && !rest.startsWith('@')) errors.push({ line: lineAt(src, base + start), message: `Unexpected text outside a rule: "${rest.slice(0, 40)}".` })
  return out
}

function checkDeclarations(b: Block, src: string, selectors: string[], errors: CssProblem[], warnings: CssProblem[]): void {
  const rootish = selectors.some((s) => isRootish(s))
  let offset = 0
  for (const raw of b.body.split(';')) {
    const decl = raw.trim()
    const at = b.bodyLine + offset + (raw.length - raw.trimStart().length)
    offset += raw.length + 1
    if (!decl) continue
    const colon = decl.indexOf(':')
    if (colon < 1) {
      warnings.push({ line: lineAt(src, at), message: `"${decl.slice(0, 40)}" is not a declaration (expected property: value).` })
      continue
    }
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const value = src.slice(at + colon + 1, at + decl.length).replace(/!important\s*$/i, '').trim()
    if (rootish && LOCKED_PROPS.has(prop)) {
      errors.push({ line: lineAt(src, at), message: `"${prop}" cannot be changed on the application root — it could make Shelf unusable.` })
      continue
    }
    if (!prop.startsWith('--') && typeof CSS !== 'undefined' && !CSS.supports(prop, value || 'initial')) {
      warnings.push({ line: lineAt(src, at), message: `Unknown property or invalid value: ${prop}: ${value.slice(0, 50)}` })
    }
  }
}

function walk(list: Block[], src: string, errors: CssProblem[], warnings: CssProblem[], depth: number): number {
  let rules = 0
  for (const b of list) {
    rules++
    if (b.prelude.startsWith('@')) {
      const name = /^@([-a-z]+)/i.exec(b.prelude)?.[1]?.toLowerCase() ?? ''
      if (b.statement ? name !== 'layer' : !ALLOWED_AT.has(name)) {
        errors.push({ line: b.line, message: `@${name || '?'} is not allowed. Allowed: @media, @supports, @container, @layer, @keyframes, @property.` })
        continue
      }
      if (NESTING_AT.has(name) && depth < 4) rules += walk(blocks(b.body, b.bodyLine, src, errors), src, errors, warnings, depth + 1)
      continue
    }
    if (!b.prelude) {
      errors.push({ line: b.line, message: 'A rule is missing its selector.' })
      continue
    }
    if (isProtected(b.rawPrelude)) {
      errors.push({ line: b.line, message: 'Dialogs and recovery controls cannot be restyled by custom CSS.' })
      continue
    }
    checkDeclarations(b, src, b.rawPrelude.split(','), errors, warnings)
  }
  return rules
}

export function validateCss(src: string): CssReport {
  const errors: CssProblem[] = []
  const warnings: CssProblem[] = []
  if (src.length > MAX_CUSTOM_CSS) return { ok: false, errors: [{ line: 1, message: `Custom CSS is limited to ${MAX_CUSTOM_CSS / 1000} KB.` }], warnings, rules: 0 }
  if (DANGEROUS.test(src)) {
    const idx = src.search(DANGEROUS)
    errors.push({ line: lineAt(src, idx), message: `"${src.slice(idx).match(DANGEROUS)![0]}" is not allowed (no imports, external fonts or scripts).` })
  }
  const masked = mask(src, errors)
  // Resource-loading functions are blocked wherever they appear (the CSP would block them too).
  const re = new RegExp(RESOURCE_FN.source, 'gi')
  let m: RegExpExecArray | null
  while ((m = re.exec(masked))) {
    errors.push({ line: lineAt(src, m.index), message: `${m[1]}() is not allowed — custom CSS cannot load images, fonts or other resources.` })
  }
  const top = blocks(masked, 0, src, errors)
  const rules = walk(top, src, errors, warnings, 0)

  // Defense in depth: let the browser parse it and re-check what it understood.
  if (!errors.length && typeof CSSStyleSheet !== 'undefined') {
    try {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(src)
      const serialized = [...sheet.cssRules].map((r) => r.cssText).join('\n')
      if (RESOURCE_FN.test(serialized) || DANGEROUS.test(serialized)) errors.push({ line: 1, message: 'The stylesheet contains a blocked resource reference.' })
    } catch (e) {
      errors.push({ line: 1, message: `The stylesheet could not be parsed: ${(e as Error).message}` })
    }
  }
  const dedupe = (list: CssProblem[]): CssProblem[] => [...new Map(list.map((p) => [`${p.line}:${p.message}`, p])).values()].sort((a, b) => a.line - b.line)
  return { ok: errors.length === 0, errors: dedupe(errors), warnings: dedupe(warnings), rules }
}
