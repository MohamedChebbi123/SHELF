// Small helpers for the descriptive metadata the indexer reads from files (title, author, year, description…).

/** The publication year in a date such as "1862", "2005-06-01" or "D:20210512…". Null when there is none. */
export function yearFrom(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const pdf = /^D:(\d{4})/.exec(value) // PDF dates: D:YYYYMMDDHHmmSS…
  const m = pdf ?? /(?:^|\D)(1\d{3}|2[01]\d{2})(?:\D|$)/.exec(value) // a 4-digit year on its own
  return m && +m[1] >= 1000 && +m[1] < 2200 ? m[1] : null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Plain text from a description that may contain HTML (EPUB descriptions often do). Paragraphs are kept. */
export function descriptionFrom(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' '
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text ? text.slice(0, 5000) : null
}

export function cleanTitle(t: unknown): string | null {
  if (typeof t !== 'string') return null
  const s = t.replace(/^Microsoft (Word|PowerPoint) - /i, '').replace(/\s+/g, ' ').trim()
  if (!s || s.length > 200 || /^(untitled( document)?|sans titre|document ?\d*|slide \d+|powerpoint presentation)$/i.test(s)) return null
  return s
}

/** An author name from file properties, ignoring placeholders that authoring tools fill in. */
export function cleanAuthor(a: unknown): string | null {
  const s = descriptionFrom(a)?.replace(/\s+/g, ' ')
  if (!s || s.length > 300 || /^(admin(istrator)?|user|owner|unknown|author|auteur|utilisateur|root|default)$/i.test(s)) return null
  return s
}

export interface DocxProperties {
  title: string | null
  author: string | null
  language: string | null
  description: string | null
}

/** Title, author, language and description (or else subject) from a Word file's docProps/core.xml. */
export function docxCoreProperties(core: string): DocxProperties {
  // Any namespace prefix (Word and Shelf write "dc:", other tools may not). String.raw keeps the backslashes.
  const field = (name: string): string | undefined =>
    new RegExp(String.raw`<(?:[\w.-]+:)?${name}(?:\s[^>]*)?>([\s\S]*?)</(?:[\w.-]+:)?${name}>`).exec(core)?.[1]
  const line = (name: string): string | null => descriptionFrom(field(name))?.replace(/\s+/g, ' ') ?? null
  return {
    title: cleanTitle(line('title')),
    author: cleanAuthor(field('creator')),
    language: line('language')?.slice(0, 64) ?? null,
    description: descriptionFrom(field('description')) ?? descriptionFrom(field('subject'))
  }
}
