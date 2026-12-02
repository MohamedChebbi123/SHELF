import { useEffect, useState, type ReactNode } from 'react'
import { Clipboard, ExternalLink, FolderOpen, Link2, RefreshCw, Trash2 } from 'lucide-react'
import { api, errorMessage } from '@/lib/api'
import { copyPath, openExternal, reindex, relink, removeDocs, showInFolder } from '@/lib/actions'
import { formatBytes, formatDateLong, plural } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { DocIcon } from '@/components/shared/DocIcon'
import { Spinner } from '@/components/ui/misc'
import { DOC_TYPE_LABEL, type DocumentDetails } from '@shared/types'

export function DetailsDialog() {
  const id = useUi((s) => s.detailsDocId)
  const close = (): void => useUi.getState().showDetails(null)
  return (
    <Dialog open={id !== null} onOpenChange={(o) => !o && close()} title="Document details" className="w-[560px]">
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
      <dt className="w-28 shrink-0 text-subtle">{label}</dt>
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
          This file is no longer at its original location. Its metadata, tags and reading history are preserved — relink it to restore access.
        </div>
      )}
      <dl className="mt-3 divide-y divide-line">
        {row('Type', DOC_TYPE_LABEL[d.type])}
        {row('Size', formatBytes(d.size))}
        {d.pageCount !== null && row('Pages', d.pageCount.toLocaleString())}
        {row('Location', <span className="font-mono text-[11.5px]">{d.path}</span>)}
        {!compact && d.createdAt && row('Created', formatDateLong(d.createdAt))}
        {row('Modified', formatDateLong(d.modifiedAt))}
        {row('Added to Shelf', formatDateLong(d.addedAt))}
        {row('Last opened', formatDateLong(d.lastOpenedAt))}
        {row('Progress', details.progress ? `${Math.round(details.progress.percent * 100)}%${details.progress.page ? ` · page ${details.progress.page}` : ''}` : 'Not started')}
        {row(
          'Search index',
          <span>
            {STATUS[d.indexStatus] ?? d.indexStatus}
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
            <span className="text-subtle">None</span>
          )
        )}
        {row('Collections', details.collections.length ? details.collections.map((c) => c.name).join(', ') : <span className="text-subtle">None</span>)}
      </dl>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => void copyPath([d.id])}>
          <Clipboard size={13} /> Copy path
        </Button>
        {d.missing ? (
          <Button size="sm" variant="primary" onClick={() => void relink(d)}>
            <Link2 size={13} /> Relink…
          </Button>
        ) : (
          <>
            <Button size="sm" onClick={() => void openExternal(d.id)}>
              <ExternalLink size={13} /> Open original
            </Button>
            <Button size="sm" onClick={() => void showInFolder(d.id)}>
              <FolderOpen size={13} /> Show in Explorer
            </Button>
            <Button size="sm" onClick={() => void reindex([d.id])}>
              <RefreshCw size={13} /> Re-index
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
          <Trash2 size={13} /> Remove
        </Button>
      </div>
    </div>
  )
}
