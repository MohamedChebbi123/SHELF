import { useEffect, useState } from 'react'
import { api, errorMessage } from '@/lib/api'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { toast, useUi } from '@/stores/ui'
import { displayName } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { OCR_QUALITY_LABEL, ocrLanguageOptions } from '@/components/reader/OcrBanner'
import { OCR_QUALITIES, type OcrBatchResult, type OcrQuality, type OcrQueueEntry, type OcrStatus } from '@shared/types'
import { t as tx } from '@shared/i18n'

const close = () => useUi.getState().showOcrPanel(null)
const showQueue = () => useUi.getState().showOcrPanel('queue')
const STATUS: Record<OcrStatus, string> = {
  queued: 'Waiting to recognize text…',
  running: 'Recognizing text on scanned pages…',
  done: 'Finished',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

export function OcrDialogs() {
  const panel = useUi((s) => s.ocrPanel)
  if (!panel) return null
  return panel === 'queue' ? <Queue /> : <Batch ids={panel} />
}

function Batch({ ids }: { ids: number[] }) {
  const settings = useApp((s) => s.settings)
  const cache = useLibrary((s) => s.cache)
  const [language, setLanguage] = useState(settings.ocrLanguage)
  const [quality, setQuality] = useState(settings.ocrQuality)
  const [languages, setLanguages] = useState<ReturnType<typeof ocrLanguageOptions>>([])
  const [results, setResults] = useState<OcrBatchResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void api('ocr:languages').then((items) => {
      if (active) setLanguages(ocrLanguageOptions(items))
    }).catch((cause) => { if (active) setError(errorMessage(cause)) })
    return () => { active = false }
  }, [])

  async function submit() {
    setBusy(true)
    setError(null)
    const submitted: OcrBatchResult[] = []
    try {
      for (let i = 0; i < ids.length; i += 500) {
        submitted.push(...await api('ocr:startBatch', ids.slice(i, i + 500), language, {
          quality, retries: settings.ocrRetries, maxMegapixels: settings.ocrMaxMegapixels
        }))
      }
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      if (submitted.length) setResults(submitted)
      setBusy(false)
    }
  }

  const skipped = results?.filter((item) => item.status === 'skipped') ?? []
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close() }} title={tx('Batch OCR')}
      description={tx('Recognize text in selected PDFs and pictures. Shelf processes one document at a time, offline.')}
      footer={results ? <Button variant="primary" onClick={showQueue}>{tx('OCR queue')}</Button> : <>
        <Button variant="ghost" disabled={busy} onClick={close}>{tx('Cancel')}</Button>
        <Button variant="primary" disabled={busy || !languages.length} onClick={() => void submit()}>{tx('Recognize text')}</Button>
      </>}>
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      {results ? (
        <div className="space-y-2 text-sm text-muted">
          <p role="status">{tx('{queued} queued · {active} already active · {complete} up to date · {skipped} skipped', {
            queued: results.filter((item) => item.status === 'queued').length,
            active: results.filter((item) => item.status === 'active').length,
            complete: results.filter((item) => item.status === 'complete').length,
            skipped: skipped.length
          })}</p>
          {skipped.length > 0 && <ul className="max-h-48 space-y-2 overflow-auto">
            {skipped.map((item) => {
              const doc = cache.get(item.documentId)
              return <li key={item.documentId}><span className="font-medium text-fg">{doc ? displayName(doc) : item.documentId}</span> · {item.error}</li>
            })}
          </ul>}
        </div>
      ) : (
        <fieldset disabled={busy} className="grid grid-cols-2 gap-3 text-sm text-muted">
          <label className="grid gap-1">{tx('OCR language')}
            <select aria-label={tx('OCR language')} className="h-8 min-w-0 rounded-md border border-line bg-surface px-2 text-fg"
              value={language} onChange={(event) => setLanguage(event.target.value)}>
              {!languages.some((option) => option.value === language) && <option value={language}>{language}</option>}
              {languages.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{tx('OCR quality')}
            <select aria-label={tx('OCR quality')} className="h-8 min-w-0 rounded-md border border-line bg-surface px-2 text-fg"
              value={quality} onChange={(event) => setQuality(event.target.value as OcrQuality)}>
              {OCR_QUALITIES.map((value) => <option key={value} value={value}>{tx(OCR_QUALITY_LABEL[value])}</option>)}
            </select>
          </label>
        </fieldset>
      )}
    </Dialog>
  )
}

function Queue() {
  const [rows, setRows] = useState<OcrQueueEntry[]>([])
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [working, setWorking] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pageSize = 50

  useEffect(() => {
    let active = true
    let loading = false
    const load = async () => {
      if (loading) return
      loading = true
      try {
        const result = await api('ocr:queue', offset)
        if (!active) return
        if (!result.entries.length && offset > 0) { setOffset(Math.max(0, offset - pageSize)); return }
        setRows(result.entries)
        setMore(result.more)
        setLoaded(true)
        setError(null)
      } catch (cause) {
        if (active) setError(errorMessage(cause))
      } finally {
        loading = false
      }
    }
    void load()
    const timer = setInterval(() => void load(), 750)
    return () => { active = false; clearInterval(timer) }
  }, [offset, refresh])

  async function act(entry: OcrQueueEntry, cancel: boolean) {
    setWorking(entry.job.documentId)
    try {
      if (cancel) await api('ocr:cancel', entry.job.documentId)
      else await api('ocr:retry', entry.job.documentId)
      setRefresh((value) => value + 1)
    } catch (cause) {
      toast.error(errorMessage(cause))
    } finally {
      setWorking(null)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }} title={tx('OCR queue')} className="w-[640px]"
      footer={<>
        {offset > 0 && <Button variant="ghost" onClick={() => setOffset(offset - pageSize)}>{tx('Previous')}</Button>}
        {more && <Button variant="ghost" onClick={() => setOffset(offset + pageSize)}>{tx('Next')}</Button>}
        <Button onClick={close}>{tx('Close')}</Button>
      </>}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {loaded && !rows.length && <p className="text-sm text-muted">{tx('No OCR jobs yet.')}</p>}
      <ul className="max-h-[55vh] divide-y divide-line overflow-auto">
        {rows.map((entry) => {
          const { job } = entry
          const busy = job.status === 'queued' || job.status === 'running'
          const problems = (job.pageStates?.failed ?? 0) + (job.pageStates?.['low-confidence'] ?? 0)
          const resume = job.status === 'cancelled'
          return <li key={job.documentId} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-fg" title={entry.name}>{entry.name}</p>
              <p className="text-xs text-muted">{tx(STATUS[job.status])} · {job.pagesDone} / {job.pagesTotal}</p>
              {job.status === 'running' && <progress className="h-2 w-full accent-[var(--accent)]"
                aria-label={entry.name} max={Math.max(1, job.pagesTotal)} value={job.pagesDone} />}
              {problems > 0 && <p className="text-xs text-danger">{tx('{count} problem pages', { count: problems })}</p>}
              {job.error && <p className="text-xs text-danger">{job.error}</p>}
            </div>
            {(busy || (!entry.missing && (resume || problems > 0 || job.status === 'failed'))) &&
              <Button variant="ghost" size="sm" disabled={working !== null} onClick={() => void act(entry, busy)}>
                {busy ? tx('Cancel') : resume ? tx('Resume OCR') : tx('Retry problem pages')}
              </Button>}
          </li>
        })}
      </ul>
    </Dialog>
  )
}
