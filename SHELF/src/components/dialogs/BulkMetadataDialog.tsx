// Edits author, publisher, year and language of several documents at once.
import { useEffect, useMemo, useState } from 'react'
import { api, errorMessage } from '@/lib/api'
import { useLibrary } from '@/stores/library'
import { useUi, toast } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { METADATA_MAX, type DocumentMetadata, type DocumentRecord } from '@shared/types'
import { plural, t as tx } from '@shared/i18n'

/** Fields that usually make sense for a group of documents (titles and descriptions are per document). */
const BULK_FIELDS = ['author', 'publisher', 'year', 'language'] as const
type BulkField = (typeof BULK_FIELDS)[number]

const LABEL: Record<BulkField, string> = { author: 'Author', publisher: 'Publisher', year: 'Year', language: 'Language' }

/** The value all documents share, '' when none has one, or null when they differ. */
function common(docs: DocumentRecord[], f: BulkField): string | null {
  const values = new Set(docs.map((d) => d[f] ?? ''))
  return values.size === 1 ? [...values][0] : null
}

export function BulkMetadataDialog() {
  const ids = useUi((s) => s.metadataDocIds)
  const cache = useLibrary((s) => s.cache)
  const close = (): void => useUi.getState().editMetadata(null)
  const docs = useMemo(() => (ids ?? []).map((id) => cache.get(id)).filter((d): d is DocumentRecord => Boolean(d)), [ids, cache])
  const [values, setValues] = useState<Record<BulkField, string>>({ author: '', publisher: '', year: '', language: '' })
  const [touched, setTouched] = useState<Set<BulkField>>(new Set())
  const [writeFiles, setWriteFiles] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!ids) return
    void useLibrary.getState().ensureDocs(ids)
    setTouched(new Set())
    setWriteFiles(false)
    setBusy(false)
  }, [ids])
  useEffect(() => {
    // Start from the values the documents share; differing fields start empty.
    setValues(Object.fromEntries(BULK_FIELDS.map((f) => [f, common(docs, f) ?? ''])) as Record<BulkField, string>)
    // Only when the dialog opens or the documents load, not after each edit elsewhere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, docs.length])

  const writable = docs.filter((d) => !d.missing && (d.type === 'pdf' || d.type === 'epub' || d.type === 'docx')).length

  const save = async (): Promise<void> => {
    if (!ids || !touched.size) return close()
    const patch: Partial<DocumentMetadata> = {}
    for (const f of touched) patch[f] = values[f].trim() || null
    setBusy(true)
    try {
      const n = await api('docs:setMetadataMany', ids, patch)
      if (writeFiles) {
        const r = await api('docs:writeMetadataToFiles', ids)
        if (r.failed.length) {
          const first = r.failed[0]
          toast.error(
            tx('{written} written into their files; {failed} could not be written ({name}: {message})', {
              written: r.written.length,
              failed: r.failed.length,
              name: first.name,
              message: first.message
            })
          )
        } else toast.success(tx('Details saved and written into {count}', { count: plural(r.written.length, 'file') }))
      } else toast.success(tx('Details saved for {count}', { count: plural(n, 'document') }))
      close()
    } catch (e) {
      toast.error(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={Boolean(ids)}
      onOpenChange={(o) => !o && !busy && close()}
      title={tx('Edit details of {count}', { count: plural(ids?.length ?? 0, 'document') })}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            {tx('Cancel')}
          </Button>
          <Button variant="primary" disabled={busy || !touched.size} onClick={() => void save()}>
            {tx('Save')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {BULK_FIELDS.map((f) => {
          const shared = common(docs, f)
          return (
            <label key={f} className="flex items-center gap-4 text-[12.5px]">
              <span className="w-24 shrink-0 text-subtle">
                {tx(LABEL[f])}
                {touched.has(f) && <span className="text-accent"> •</span>}
              </span>
              <Input
                value={values[f]}
                maxLength={METADATA_MAX[f]}
                placeholder={shared === null ? tx('Several values — unchanged') : f === 'language' ? tx('e.g. fr') : f === 'year' ? tx('e.g. 1862') : ''}
                spellCheck
                onChange={(e) => {
                  setValues({ ...values, [f]: e.target.value })
                  setTouched(new Set(touched).add(f))
                }}
              />
            </label>
          )
        })}
        <p className="pt-1 text-xs leading-relaxed text-subtle">
          {tx('Only the fields you change are applied to every selected document. Emptying a field brings back what each file says.')}
        </p>
        {writable > 0 && (
          <label className="flex items-start gap-2 pt-1 text-[12.5px] text-muted">
            <input
              type="checkbox"
              checked={writeFiles}
              onChange={(e) => setWriteFiles(e.target.checked)}
              className="mt-0.5 accent-[var(--shelf-accent)]"
            />
            <span>
              {tx('Also write the details into the files ({count} PDF, EPUB or Word). The files are modified.', { count: writable })}
            </span>
          </label>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
