// External links from document content (DOCX, Markdown, EPUB…). They never load inside Shelf: a link is either
// rejected or handed to the system browser / mail client — after a confirmation that shows the exact address.
import { BrowserWindow, dialog, shell } from 'electron'
import { getSettings, setSettings } from './settings'
import { t as tx } from '../../../shared/i18n'

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])
const MAX_URL_LENGTH = 2048

/**
 * Returns a normalized URL if it may be opened outside Shelf, or null. Only http, https and mailto are allowed;
 * javascript:, file:, data:, custom app protocols (ms-…, steam:…) and malformed or oversized URLs are rejected.
 */
export function parseExternalUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text || text.length > MAX_URL_LENGTH) return null
  // Control characters (including line breaks) have no place in a link a person is asked to approve.
  if (/[\u0000-\u001f\u007f]/.test(text)) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null
  if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.hostname) return null
  return url
}

/** What the confirmation shows: the full normalized address (internationalized host names in punycode). */
export function describeUrl(url: URL): { title: string; detail: string } {
  if (url.protocol === 'mailto:') return { title: tx('Write an email?'), detail: `${tx('Shelf will open your mail app for:')}\n${url.href}` }
  const userinfo = url.username || url.password ? `\n\n${tx('Warning: this address contains a user name or password.')}` : ''
  return {
    title: tx('Open this link in your browser?'),
    detail: `${url.href}\n\n${tx('Site: {host}', { host: url.hostname })}${userinfo}`
  }
}

let prompting = false

/** Opens a link from document content outside Shelf, asking first unless the user turned that off. */
export async function openExternalLink(raw: unknown, win: BrowserWindow | null): Promise<'opened' | 'cancelled' | 'rejected'> {
  const url = parseExternalUrl(raw)
  if (!url) {
    console.warn('[shelf] blocked link:', typeof raw === 'string' ? raw.slice(0, 200) : typeof raw)
    return 'rejected'
  }
  if (getSettings().confirmExternalLinks) {
    if (prompting) return 'cancelled' // one question at a time; a document cannot queue up prompts
    prompting = true
    try {
      const { title, detail } = describeUrl(url)
      const opts: Electron.MessageBoxOptions = {
        type: 'question',
        title: tx('Shelf'),
        message: title,
        detail,
        buttons: [url.protocol === 'mailto:' ? tx('Open mail app') : tx('Open in browser'), tx('Cancel')],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        checkboxLabel: tx('Do not ask again (can be changed in Settings → Reader)'),
        checkboxChecked: false
      }
      const res = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
      if (res.response !== 0) return 'cancelled'
      if (res.checkboxChecked) setSettings({ confirmExternalLinks: false })
    } finally {
      prompting = false
    }
  }
  await shell.openExternal(url.href)
  return 'opened'
}
