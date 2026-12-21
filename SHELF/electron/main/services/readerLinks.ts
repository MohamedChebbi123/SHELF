import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { shelfLinkToken, shelfLinkUrl } from '../../../shared/readerLinks'
import type { Highlight, LinkDestination, PassageAnchor, PdfAnchor } from '../../../shared/types'
import { t as tx } from '../../../shared/i18n'
import { getDb } from '../db/database'
import { getDocument } from './documents'
import { notifyChanged } from '../events'
import { scanner } from './library'
import { getSettings } from './settings'
import { withTimeout } from './fsGuard'

type Target = {
  passage: PassageAnchor
  highlight?: { id: number; createdAt: number }
}

function storeLink(documentId: number, target: Target): string {
  const row = getDb().prepare(`INSERT INTO reader_links (token, document_id, target) VALUES (?, ?, ?)
    ON CONFLICT(document_id, target) DO UPDATE SET target = excluded.target RETURNING token`)
    .get(randomUUID(), documentId, JSON.stringify(target)) as { token: string }
  return shelfLinkUrl(row.token)
}

export function passageLink(documentId: number, anchor: PassageAnchor): string {
  const { page, text, before, after, position } = anchor
  return storeLink(documentId, { passage: { page, text, before, after, position } })
}

export function highlightLink(highlight: Highlight): string {
  let quote = highlight.text
  let before = ''
  let after = ''
  if (highlight.location.startsWith('{')) {
    try {
      const anchor = JSON.parse(highlight.location) as Partial<PdfAnchor>
      const first = anchor.parts?.[0]
      if (first && typeof first.n === 'number' && first.n > 0) quote = quote.slice(0, first.n)
      const context = first ?? anchor
      if (typeof context.prefix === 'string') before = context.prefix.slice(-80)
      if (typeof context.suffix === 'string' && quote.length <= 500) after = context.suffix.slice(0, 80)
    } catch {
      // Older or externally imported highlights can lack a readable text anchor.
    }
  }
  return storeLink(highlight.documentId, {
    highlight: { id: highlight.id, createdAt: highlight.createdAt },
    passage: { page: highlight.page ?? 1, text: quote.replace(/\s+/g, ' ').trim().slice(0, 500), before, after }
  })
}

const fileAvailable = (path: string): Promise<boolean> =>
  withTimeout(stat(path), 3000, 'stat', path).then((info) => info.isFile(), () => false)

export async function resolveReaderLink(url: string): Promise<LinkDestination> {
  const token = shelfLinkToken(url)
  const db = getDb()
  const row = token
    ? db.prepare('SELECT document_id, target FROM reader_links WHERE token = ?').get(token) as { document_id: number; target: string } | undefined
    : undefined
  if (!row) throw new Error(tx('This Shelf link is not available in this library.'))
  let document = getDocument(row.document_id)
  let available = await fileAvailable(document.path)
  if (!available && document.folderId !== null && getSettings().autoRefresh) {
    // An OS link may arrive before the startup scan has recognized a move or rename.
    scanner.enqueueAll()
    await withTimeout(scanner.whenIdle(), 8000, 'scan', '<library>').catch(() => undefined)
    document = getDocument(row.document_id)
    available = await fileAvailable(document.path)
  }
  if (!db.prepare('SELECT 1 FROM reader_links WHERE token = ?').get(token)) throw new Error(tx('This Shelf link is not available in this library.'))
  if (!available) throw new Error(tx('This file is unavailable. Relink it in the library, then open the link again.'))
  if (document.missing && db.prepare('UPDATE documents SET missing = 0 WHERE id = ? AND path = ?').run(document.id, document.path).changes) {
    notifyChanged(['documents'])
  }
  const target = JSON.parse(row.target) as Target
  if (target.highlight) {
    const found = db.prepare('SELECT 1 FROM highlights WHERE id = ? AND document_id = ? AND created_at = ?')
      .get(target.highlight.id, document.id, target.highlight.createdAt)
    if (found) return { documentId: document.id, highlightId: target.highlight.id }
  }
  return { documentId: document.id, passage: target.passage, highlightMissing: Boolean(target.highlight) }
}
