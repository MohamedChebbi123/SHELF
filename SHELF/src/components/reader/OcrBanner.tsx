import { useCallback, useEffect, useState } from 'react'
import { ScanText, X } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/misc'
import type { DocumentRecord, OcrJob, OcrLanguage } from '@shared/types'
import { t as tx } from '@shared/i18n'

/**
 * Shown above a PDF when some pages have no text layer (scanned pages), and above pictures. OCR is never automatic:
 * the user starts it, can cancel it, and recognized pages become searchable as they finish.
 */
export function OcrBanner({ doc }: { doc: DocumentRecord }) {
  const defaultLang = useApp((s) => s.settings.ocrLanguage)
  const [info, setInfo] = useState<{ textPages: number; ocrPages: number; job: OcrJob | null } | null>(null)
  const [languages, setLanguages] = useState<OcrLanguage[]>([])
  const [lang, setLang] = useState(defaultLang)
  const [dismissed, setDismissed] = useState(false)

  const load = useCallback(() => {
    if (doc.type !== 'pdf' && doc.type !== 'image') return
    void api('docs:details', doc.id)
      .then((d) => setInfo({ textPages: d.textPages, ocrPages: d.ocrPages, job: d.ocr }))
      .catch(() => undefined)
  }, [doc.id, doc.type])

  useEffect(load, [load, doc.indexStatus])
  useEffect(() => setLang(defaultLang), [defaultLang])
  useEffect(() => {
    void api('ocr:languages').then(setLanguages).catch(() => undefined)
  }, [])
  useEffect(
    () =>
      window.shelf.on('ocr:progress', (job) => {
        if (job.documentId !== doc.id) return
        setInfo((i) => (i ? { ...i, job } : i))
        if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') load()
      }),
    [doc.id, load]
  )

  if ((doc.type !== 'pdf' && doc.type !== 'image') || !doc.pageCount || doc.indexStatus === 'pending' || !info || dismissed) return null
  const scanned = doc.pageCount - info.textPages
  if (scanned <= 0) return null
  const job = info.job
  const busy = job && (job.status === 'queued' || job.status === 'running')
  const remaining = scanned - info.ocrPages

  const start = async (): Promise<void> => {
    try {
      const j = await api('ocr:start', doc.id, lang)
      setInfo((i) => (i ? { ...i, job: j } : i))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const wrap = (children: React.ReactNode, tone: 'info' | 'error' = 'info') => (
    <div
      role="status"
      className={`flex shrink-0 items-center gap-3 border-b px-4 py-2 text-[12.5px] ${tone === 'error' ? 'border-danger/30 bg-danger/10 text-fg' : 'border-line bg-surface-2 text-muted'}`}
    >
      <ScanText size={16} className={tone === 'error' ? 'text-danger' : 'text-accent'} />
      {children}
    </div>
  )

  if (busy) {
    const pct = job.pagesTotal ? Math.round((job.pagesDone / job.pagesTotal) * 100) : 0
    return wrap(
      <>
        <Spinner className="size-3.5 text-accent" />
        <span className="text-fg">{job.status === 'queued' ? tx('Waiting to recognize text…') : tx('Recognizing text on scanned pages…')}</span>
        <div className="h-1 w-40 overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        <span className="tabular-nums">
          {job.pagesDone} / {job.pagesTotal} pages
        </span>
        <div className="flex-1" />
        <span className="hidden text-2xs text-subtle lg:inline">{tx('Runs locally in the background — you can keep reading.')}</span>
        <Button size="sm" variant="ghost" onClick={() => void api('ocr:cancel', doc.id)}>
          {tx('Cancel')}
        </Button>
      </>
    )
  }

  if (job?.status === 'failed') {
    return wrap(
      <>
        <span className="min-w-0 flex-1 truncate text-fg" title={job.error ?? ''}>
          {tx('Text recognition failed: {error}', { error: job.error ?? '' })}
        </span>
        <Button size="sm" onClick={() => void start()}>
          {tx('Try again')}
        </Button>
      </>,
      'error'
    )
  }

  if (remaining <= 0) {
    return wrap(
      <>
        <span className="flex-1">
          {tx('Text recognized on {pages} with OCR — it is searchable now. Recognized text has no selectable layer.', { pages: plural(info.ocrPages, 'scanned page') })}
        </span>
        <button onClick={() => setDismissed(true)} className="flex size-6 items-center justify-center rounded text-subtle hover:text-fg" aria-label={tx('Dismiss')}>
          <X size={14} />
        </button>
      </>
    )
  }

  return wrap(
    <>
      <span className="min-w-0 flex-1 truncate">
        {doc.type === 'image'
          ? tx('Text in this picture cannot be searched until it is recognized.')
          : scanned === doc.pageCount
            ? tx('This PDF looks scanned — its text cannot be searched yet.')
            : scanned === 1
              ? tx('1 page of {total} has no text layer and cannot be searched yet.', { total: doc.pageCount })
              : tx('{pages} of {total} have no text layer and cannot be searched yet.', { pages: plural(scanned, 'page'), total: doc.pageCount })}
        {info.ocrPages > 0 ? ' ' + tx('{count} still to recognize.', { count: remaining }) : ''}
      </span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value)}
        aria-label={tx('OCR language')}
        title={tx('Language of the scanned text (English, French and Arabic are built in)')}
        className="h-7 rounded-md border border-line bg-surface px-1.5 text-xs text-fg outline-none"
      >
        {languages.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
        {languages.some((l) => l.code === 'eng') && languages.some((l) => l.code === 'fra') && <option value="eng+fra">{tx('English + French')}</option>}
      </select>
      <Button size="sm" variant="primary" onClick={() => void start()}>
        {job?.status === 'cancelled' && info.ocrPages > 0 ? tx('Resume OCR') : tx('Recognize text')}
      </Button>
      <button onClick={() => setDismissed(true)} className="flex size-6 items-center justify-center rounded text-subtle hover:text-fg" aria-label={tx('Dismiss')}>
        <X size={14} />
      </button>
    </>
  )
}
