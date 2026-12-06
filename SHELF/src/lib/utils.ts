import { clsx, type ClassValue } from 'clsx'
import { docTypeOfName } from '@shared/types'
import { twMerge } from 'tailwind-merge'
import { format, formatDistanceToNowStrict, isThisYear, isToday, isYesterday, type Locale } from 'date-fns'
import { de, es, fr, it } from 'date-fns/locale'
import { getLanguage, getLocale, plural as tPlural, t } from '@shared/i18n'

export { t } from '@shared/i18n'

const DATE_LOCALES: Partial<Record<string, Locale>> = { fr, es, it, de }
/** date-fns locale of the interface language (undefined = English). */
export const dateLocale = (): Locale | undefined => DATE_LOCALES[getLanguage()]

const LONG_DATE: Record<string, string> = {
  en: "d MMMM yyyy 'at' HH:mm",
  fr: "d MMMM yyyy 'à' HH:mm",
  es: "d 'de' MMMM 'de' yyyy, HH:mm",
  it: "d MMMM yyyy 'alle' HH:mm",
  de: "d. MMMM yyyy 'um' HH:mm"
}

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function formatBytes(n: number): string {
  // French uses "octet": o, Ko, Mo, Go.
  const units = getLanguage() === 'fr' ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB']
  if (!n) return `0 ${units[0]}`
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const v = n / 1024 ** i
  const num = v >= 100 || i === 0 ? Math.round(v) : Number(v.toFixed(1))
  return `${num.toLocaleString(getLocale())} ${units[i]}`
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '—'
  const d = new Date(ts)
  if (isToday(d)) return t('Today, {time}', { time: format(d, 'HH:mm') })
  if (isYesterday(d)) return t('Yesterday, {time}', { time: format(d, 'HH:mm') })
  return format(d, isThisYear(d) ? 'd MMM' : 'd MMM yyyy', { locale: dateLocale() })
}

export function formatDateLong(ts: number | null | undefined): string {
  if (!ts) return '—'
  return format(new Date(ts), LONG_DATE[getLanguage()] ?? LONG_DATE.en, { locale: dateLocale() })
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return t('never')
  if (Date.now() - ts < 60_000) return t('just now')
  return formatDistanceToNowStrict(new Date(ts), { addSuffix: true, locale: dateLocale() })
}

/** Primary label used across the UI: the book title for EPUBs, otherwise the filename without its extension. */
export function displayName(doc: { name: string; title?: string | null; type?: string }): string {
  if (doc.type === 'epub' && doc.title) return doc.title
  const dot = doc.name.lastIndexOf('.')
  return dot > 0 && docTypeOfName(doc.name) ? doc.name.slice(0, dot) : doc.name
}

/** "3 documents" in the interface language. */
export function plural(n: number, word: string, pluralWord = word + 's'): string {
  return tPlural(n, word, pluralWord)
}

export function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

export const TAG_COLORS = ['#c8913f', '#d9677a', '#4f8fe6', '#4fa874', '#8f7ae6', '#3aa6a6', '#d4744a', '#8b95a7']
