import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { AppWindowMac, Clipboard, ExternalLink, FolderOpen, Link2, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { canOpenWith, copyPath, openExternal, openWith, reindex, relink, removeDocs, showInFolder } from '@/lib/actions'
import { formatBytes, formatDateLong, plural } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import { toast, useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog } from '@/components/ui/dialog'
import { DocIcon } from '@/components/shared/DocIcon'
import { Spinner } from '@/components/ui/misc'
import { DOC_TYPE_LABEL, METADATA_FIELDS, type DocumentDetails, type DocumentMetadata } from '@shared/types'
import { getLocale, t as tx } from '@shared/i18n'

export function DetailsDialog() {
  const id = useUi((s) => s.detailsDocId)
  const close = (): void => useUi.getState().showDetails(null)
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && close()} title={tx('Document details')} className="w-[560px]">
      {id !== null && <DetailsBody id={id} onClose={close} />}
    </Dialog>
  )
}

const STATUS: Record<string, string> = {
  pending: 'Waiting to be indexed',
  indexed: 'Indexed for search',
  empty: 'No searchable text',
  failed: 'Indexing failed',
  skipped: 'Not indexed'
}

export function DetailsBody({ id, onClose, compact }: { id: number; onClose?: () => void; compact?: boolean }) {
  const [details, setDetails] = useState<DocumentDetails | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const cached = useLibrary((s) => s.cache.get(id))

  useEffect(() => {
    let alive = true
    api('docs:details', id)
      .then((d) => alive && setDetails(d))
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [id, cached])

  if (error) return <p className="text-[13px] text-danger">{error}</p>
  if (!details) return <Spinner />
  const d = details.document

  const row = (label: string, value: ReactNode) => (
    <div className="flex gap-4 py-1.5 text-[12.5px]">
      <dt className="w-28 shrink-0 text-subtle">{tx(label)}</dt>
      <dd className="min-w-0 flex-1 select-text break-words text-fg">{value}</dd>
    </div>
  )

  return (
    <div>
      <div className="flex items-start gap-3">
        <DocIcon type={d.type} size={28} />
        <div className="min-w-0">
          <p className="select-text break-words text-[14px] font-semibold text-fg">{d.name}</p>
          {d.title && d.title !== d.name && <p className="mt-0.5 select-text text-[12.5px] text-muted">{d.title}</p>}
        </div>
      </div>
      {d.missing && (
        <div className="mt-3 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-[12.5px] text-danger">
          {tx('This file is no longer at its original location. Its metadata, tags and reading history are preserved — relink it to restore access.')}
        </div>
      )}
      {editing ? (
        <MetadataEditor
          details={details}
          onDone={(next) => {
            if (next) setDetails(next)
            setEditing(false)
          }}
        />
      ) : (
        <dl className="mt-3 divide-y divide-line">
          {METADATA_FIELDS.map((f) => (
            <Fragment key={f}>
              {row(
                tx(FIELD_LABEL[f]),
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1">{d[f] ?? <span className="text-subtle">—</span>}</span>
                  {details.userMetadata[f] !== null && <span className="shrink-0 text-2xs text-subtle">{tx('edited')}</span>}
                </span>
              )}
            </Fragment>
          ))}
          <div className="py-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <Pencil size={13} /> {tx('Edit metadata')}
            </Button>
          </div>
        </dl>
      )}
      <dl className="mt-3 divide-y divide-line">
        {row('Type', tx(DOC_TYPE_LABEL[d.type]))}
        {row('Size', formatBytes(d.size))}
        {d.pageCount !== null && row('Pages', d.pageCount.toLocaleString(getLocale()))}
        {row('Location', <span className="font-mono text-[11.5px]">{d.path}</span>)}
        {!compact && d.createdAt && row('Created', formatDateLong(d.createdAt))}
        {row('Modified', formatDateLong(d.modifiedAt))}
        {row('Added to Shelf', formatDateLong(d.addedAt))}
        {row('Last opened', formatDateLong(d.lastOpenedAt))}
        {row('Progress', details.progress ? `${Math.round(details.progress.percent * 100)}%${details.progress.page ? ` · ${tx('page {page}', { page: details.progress.page })}` : ''}` : tx('Not started'))}
        {row(
          tx('Search index'),
          <span>
            {tx(STATUS[d.indexStatus] ?? d.indexStatus)}
            {details.textLength > 0 && <span className="text-subtle"> · {plural(details.textLength, 'character')}</span>}
            {d.indexError && <span className="mt-0.5 block text-xs text-muted">{d.indexError}</span>}
          </span>
        )}
        {row(
          'Tags',
          details.tags.length ? (
            <span className="flex flex-wrap gap-1">
              {details.tags.map((t) => (
                <span key={t.id} className="inline-flex items-center gap-1 rounded-full border border-line px-2 text-xs">
                  <span className="size-1.5 rounded-full" style={{ background: t.color ?? 'var(--fg-subtle)' }} />
                  {t.name}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-subtle">{tx('None')}</span>
          )
        )}
        {row('Collections', details.collections.length ? details.collections.map((c) => c.name).join(', ') : <span className="text-subtle">{tx('None')}</span>)}
      </dl>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => void copyPath([d.id])}>
          <Clipboard size={13} /> {tx('Copy path')}
        </Button>
        {d.missing ? (
          <Button size="sm" variant="primary" onClick={() => void relink(d)}>
            <Link2 size={13} /> {tx('Relink…')}
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={() => void openExternal(d.id)}>
              <ExternalLink size={13} /> {tx('Open original')}
            </Button>
            {canOpenWith && (
              <Button size="sm" onClick={() => void openWith(d.id)}>
                <AppWindowMac size={13} /> {tx('Open with…')}
              </Button>
            )}
            <Button size="sm" onClick={() => void showInFolder(d.id)}>
              <FolderOpen size={13} /> {tx('Show in Explorer')}
            </Button>
            <Button size="sm" onClick={() => void reindex([d.id])}>
              <RefreshCw size={13} /> {tx('Re-index')}
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="hover:text-danger"
          onClick={() => {
            onClose?.()
            removeDocs([d.id])
          }}
        >
          <Trash2 size={13} /> {tx('Remove')}
        </Button>
      </div>
    </div>
  )
}

const FIELD_LABEL: Record<keyof DocumentMetadata, string> = {
  title: 'Title',
  author: 'Author',
  publisher: 'Publisher',
  language: 'Language'
}

/**
 * Edits the descriptive fields. Values are stored in Shelf's database only; the file is never modified, and a
 * blank field shows the value read from the file again.
 */
function MetadataEditor({ details, onDone }: { details: DocumentDetails; onDone: (next: DocumentDetails | null) => void }) {
  const { fileMetadata, userMetadata } = details
  const [values, setValues] = useState<DocumentMetadata>(() => ({
    title: userMetadata.title ?? fileMetadata.title ?? '',
    author: userMetadata.author ?? fileMetadata.author ?? '',
    publisher: userMetadata.publisher ?? fileMetadata.publisher ?? '',
    language: userMetadata.language ?? fileMetadata.language ?? ''
  }))
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    // A value equal to the file's own value is not an edit: store null so later file changes still show.
    const patch: Partial<DocumentMetadata> = {}
    for (const f of METADATA_FIELDS) {
      const v = (values[f] ?? '').trim()
      patch[f] = v && v !== (fileMetadata[f] ?? '') ? v : null
    }
    setSaving(true)
    try {
      onDone(await api('docs:setMetadata', details.document.id, patch))
      toast.success(tx('Metadata saved'))
    } catch (e) {
      toast.error(errorMessage(e))
      setSaving(false)
    }
  }

  return (
    <form
      className="mt-3 space-y-2 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {METADATA_FIELDS.map((f) => (
        <label key={f} className="flex items-center gap-4 text-[12.5px]">
          <span className="w-24 shrink-0 text-subtle">{tx(FIELD_LABEL[f])}</span>
          <Input
            value={values[f] ?? ''}
            maxLength={f === 'language' ? 64 : 500}
            placeholder={fileMetadata[f] ?? (f === 'language' ? tx('e.g. fr') : '')}
            spellCheck
            autoFocus={f === 'title'}
            onChange={(e) => setValues({ ...values, [f]: e.target.value })}
          />
        </label>
      ))}
      <p className="text-xs text-subtle">
        {tx('Saved in Shelf only — the file itself is not changed. Clear a field to go back to the value read from the file.')}
      </p>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => onDone(null)} disabled={saving}>
          {tx('Cancel')}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={saving}>
          {tx('Save')}
        </Button>
      </div>
    </form>
  )
}
