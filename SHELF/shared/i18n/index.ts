// Interface translation shared by the main process and the renderer.
// The English text is the key: t('Add folder') returns the translated text when another language is active and a
// translation exists, and the English text otherwise, so a missing translation never breaks the interface.
// Placeholders use braces: t('Installed OCR language: {name}', { name }).
import { fr, FR_NOUNS } from './fr'
import { es, ES_NOUNS } from './es'
import { it, IT_NOUNS } from './it'
import { de, DE_NOUNS } from './de'

export type Language = 'en' | 'fr' | 'es' | 'it' | 'de'
export type LanguageSetting = 'auto' | Language

/** Language names are shown in their own language (except "System language", which is translated). */
export const LANGUAGES: { value: LanguageSetting; label: string }[] = [
  { value: 'auto', label: 'System language' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'es', label: 'Español' },
  { value: 'it', label: 'Italiano' },
  { value: 'de', label: 'Deutsch' }
]

const SUPPORTED: Language[] = ['en', 'fr', 'es', 'it', 'de']

const DICTIONARIES: Record<Language, Record<string, string> | null> = { en: null, fr, es, it, de }

/** Singular / plural forms for counted nouns, per language. */
const NOUNS: Record<Language, Record<string, [string, string]> | null> = { en: null, fr: FR_NOUNS, es: ES_NOUNS, it: IT_NOUNS, de: DE_NOUNS }

const LOCALES: Record<Language, string> = { en: 'en-US', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', de: 'de-DE' }

let current: Language = 'en'

export function setLanguage(lang: Language): void {
  current = lang
}

export function getLanguage(): Language {
  return current
}

/** BCP 47 locale for number and date formatting. */
export function getLocale(): string {
  return LOCALES[current]
}

/** "auto" follows the system language when Shelf has it, and English otherwise. */
export function resolveLanguage(setting: LanguageSetting | undefined, systemLocale: string): Language {
  if (setting && setting !== 'auto' && SUPPORTED.includes(setting)) return setting
  const base = systemLocale.toLowerCase().split(/[-_]/)[0] as Language
  return SUPPORTED.includes(base) ? base : 'en'
}

export function t(text: string, vars?: Record<string, string | number>): string {
  const s = DICTIONARIES[current]?.[text] ?? text
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

/** "3 documents" — counts with the noun in the right form (French uses the singular for 0 and 1). */
export function plural(n: number, word: string, pluralWord = word + 's'): string {
  const num = n.toLocaleString(getLocale())
  const forms = NOUNS[current]?.[word]
  if (forms) {
    const singular = current === 'fr' ? n <= 1 : n === 1
    return `${num} ${singular ? forms[0] : forms[1]}`
  }
  return `${num} ${n === 1 ? word : pluralWord}`
}
