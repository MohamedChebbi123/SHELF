import { useCallback, useEffect, useState } from 'react'
import { ScanText } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { useApp } from '@/stores/app'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/misc'
import { OCR_QUALITIES, type DocumentRecord, type OcrLanguage, type OcrOptions, type OcrQuality } from '@shared/types'
import { t as tx } from '@shared/i18n'

export const OCR_QUALITY_LABEL = { fast: 'Fast', balanced: 'Balanced', high: 'High accuracy' } as const

export function ocrLanguageOptions(languages: OcrLanguage[]) {
  const options = languages.map((language) => ({ value: language.code, label: tx(language.name) }))
  const names = new Map(options.map(({ value, label }) => [value, label]))
  for (const codes of [['eng', 'fra'], ['ara', 'eng'], ['ara', 'fra'], ['ara', 'eng', 'fra']]) {
    if (codes.every((code) => names.has(code))) options.push({ value: codes.join('+'), label: codes.map((code) => names.get(code)).join(' + ') })
  }
  return options
}

const control = 'h-8 rounded-md border border-line bg-surface px-2 text-xs text-fg'

export function OcrBanner({ doc }: { doc: DocumentRecord }) {
  const settings = useApp((s) => s.settings)
  const [details, setDetails] = useState<Awaited<ReturnType<typeof api<'docs:details'>>> | null>(null)
  const [languages, setLanguages] = useState<OcrLanguage[]>([])
  const [language, setLanguage] = useState(settings.ocrLanguage)
  const [quality, setQuality] = useState(settings.ocrQuality)
  const [mode, setMode] = useState<NonNullable<OcrOptions['mode']>>('auto')
  const [startPage, setStartPage] = useState('')
  const [endPage, setEndPage] = useState('')
  const [selection, setSelection] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [working, setWorking] = useState(false)
  const load = useCallback(() => {
    void api('docs:details', doc.id).then(setDetails).catch(() => undefined)
  }, [doc.id])

  useEffect(load, [load, doc.indexStatus])
  useEffect(() => {
    void api('ocr:languages').then(setLanguages).catch(() => undefined)
  }, [expanded])
  useEffect(() => window.shelf.on('ocr:progress', (job) => {
    if (job.documentId !== doc.id) return
    setDetails((previous) => previous ? { ...previous, ocr: job } : previous)
    if (job.status !== 'queued' && job.status !== 'running') load()
  }), [doc.id, load])
  if ((doc.type !== 'pdf' && doc.type !== 'image') || !doc.pageCount || doc.indexStatus === 'pending' || !details) return null

  const job = details.ocr
  const busy = job?.status === 'running' || job?.status === 'queued'
  const states = job?.pageStates
  const from = startPage ? Number(startPage) : undefined
  const to = endPage ? Number(endPage) : undefined
  const selected = new Set<number>()
  let invalidSelection = false
  for (const part of selection.trim() ? selection.split(',') : []) {
    const bounds = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part.trim())
    const first = Number(bounds?.[1]), last = Number(bounds?.[2] ?? first)
    if (!bounds || first < 1 || last < first || last > doc.pageCount || last - first >= 10000) { invalidSelection = true; break }
    for (let page = first; page <= last && selected.size <= 10000; page++) selected.add(page)
  }
  const invalid = invalidSelection || selected.size > 10000 || (!selected.size && Boolean((from !== undefined && (!Number.isInteger(from) || from < 1 || from > doc.pageCount)) ||
    (to !== undefined && (!Number.isInteger(to) || to < (from ?? 1) || to > doc.pageCount)))
  )
  const run = async (action: NonNullable<OcrOptions['mode']>, reprocess = false) => {
    setWorking(true)
    try {
      const updated = await api('ocr:start', doc.id, language, {
        mode: action, quality, from: selected.size ? undefined : from, to: selected.size ? undefined : to,
        pages: selected.size ? [...selected] : undefined, reprocess, retries: settings.ocrRetries, maxMegapixels: settings.ocrMaxMegapixels
      })
      setDetails((previous) => previous ? { ...previous, ocr: updated } : previous)
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setWorking(false)
    }
  }
  const open = expanded || busy || Boolean(job?.error)
  const languageOptions = ocrLanguageOptions(languages)
  return (
    <div data-tour="reader-ocr" className="shrink-0 border-b border-line bg-surface-2 px-3 py-1.5 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <ScanText size={15} className="text-accent" />
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setExpanded(!expanded)}>{tx('Text recognition (OCR)')}</Button>
        {busy && (
          <>
            <Spinner className="size-3" />
            <span role="status">{job.status === 'queued' ? tx('Waiting to recognize text…') : tx('Recognizing text on scanned pages…')}</span>
            <progress className="w-24 accent-[var(--accent)]" max={Math.max(job.pagesTotal, 1)} value={job.pagesDone}
              aria-label={tx('Text recognition (OCR)')} />
            <span className="tabular-nums">{job.pagesDone} / {job.pagesTotal}</span>
          </>
        )}
        {states && Object.keys(states).length > 0 && <span role="status">{tx('{done} recognized · {low} low confidence · {failed} failed · {blank} blank · {skipped} skipped', {
          done: (states.completed ?? 0) + (states['low-confidence'] ?? 0), low: states['low-confidence'] ?? 0,
          failed: states.failed ?? 0, blank: states.blank ?? 0, skipped: states.skipped ?? 0
        })}</span>}
        <div className="flex-1" />
        {busy ? <Button size="sm" onClick={() => void api('ocr:cancel', doc.id).catch((error) => toast.error(errorMessage(error)))}>{tx('Cancel')}</Button>
          : !open && details.textPages + details.ocrPages < doc.pageCount && (
            <Button size="sm" variant="primary" disabled={working} onClick={() => setExpanded(true)}>{tx('Recognize text')}</Button>
          )}
      </div>
      {job?.error && <p className="mt-1 text-danger" role="status">{job.error}</p>}
      {expanded && Boolean(job?.pageErrors?.length) && (
        <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-danger">
          {job?.pageErrors?.map(({ page, message }) => <li key={page}>{tx('Page {page}', { page })} · {message}</li>)}
        </ul>
      )}
      {open && !busy && (
        <div className="mt-1 flex flex-wrap items-end gap-2 pb-1">
          <label className="grid gap-1">{tx('OCR language')}
            <select className={control} aria-label={tx('OCR language')} value={language} onChange={(e) => setLanguage(e.target.value)}>
              {!languageOptions.some((option) => option.value === language) && <option value={language}>{language}</option>}
              {languageOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{tx('OCR quality')}
            <select className={control} aria-label={tx('OCR quality')} value={quality} onChange={(e) => setQuality(e.target.value as OcrQuality)}>
              {OCR_QUALITIES.map((value) => <option key={value} value={value}>{tx(OCR_QUALITY_LABEL[value])}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{tx('Mode')}
            <select className={control} aria-label={tx('Mode')} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
              <option value="auto">{tx('Automatic detection')}</option>
              <option value="force">{tx('Force OCR')}</option>
            </select>
          </label>
          {doc.pageCount > 1 && (
            <>
              <label className="grid gap-1">{tx('From page')}<input type="number" min={1} max={doc.pageCount} placeholder="1" className={control + ' w-16'} value={startPage} onChange={(e) => setStartPage(e.target.value)} /></label>
              <label className="grid gap-1">{tx('To page')}<input type="number" min={1} max={doc.pageCount} placeholder={String(doc.pageCount)} className={control + ' w-16'} value={endPage} onChange={(e) => setEndPage(e.target.value)} /></label>
              <label className="grid gap-1">{tx('Selected pages')}<input className={control + ' w-24'} value={selection} maxLength={160} placeholder="1, 3–5" onChange={(e) => setSelection(e.target.value)} /></label>
            </>
          )}
          <Button size="sm" variant="primary" disabled={working || invalid} onClick={() => void run(mode)}>{tx('Recognize text')}</Button>
          {job?.status === 'cancelled' && <Button size="sm" disabled={working} onClick={() => void run('resume')}>{tx('Resume OCR')}</Button>}
          {Boolean(states?.failed || states?.['low-confidence']) && <Button size="sm" disabled={working || invalid} onClick={() => void run('retry')}>{tx('Retry problem pages')}</Button>}
          {details.ocrPages > 0 && <Button size="sm" disabled={working || invalid} onClick={() => void run(mode, true)}>{tx('Reprocess pages')}</Button>}
        </div>
      )}
      {open && invalid && <p role="status" className="mt-1 text-danger">{tx('Choose a valid OCR page range.')}</p>}
    </div>
  )
}
