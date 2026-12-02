import { CheckCircle2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { Spinner, Tip } from '@/components/ui/misc'

export function LibraryStatus({ total }: { total: number }) {
  const scan = useApp((s) => s.scan)
  const busy = scan.phase !== 'idle'

  if (!busy) {
    return (
      <div className="mb-1 flex h-7 items-center gap-2 px-2 text-2xs text-subtle">
        <CheckCircle2 size={13} className="text-success/80" />
        <span className="truncate">
          {plural(total, 'document')} · {scan.operation === 'Cancelled' ? 'Scan cancelled' : 'Up to date'}
        </span>
      </div>
    )
  }

  const indexing = scan.phase === 'indexing'
  const pct = indexing && scan.indexTotal ? Math.round((scan.indexDone / scan.indexTotal) * 100) : null
  const detail = indexing
    ? `${scan.indexDone.toLocaleString()} of ${scan.indexTotal.toLocaleString()} indexed`
    : `${scan.discovered.toLocaleString()} found · ${scan.processed.toLocaleString()} new or changed`

  return (
    <div className="mb-1.5 rounded-md border border-line bg-surface/70 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <Spinner className="size-3.5 text-accent" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">
          {scan.phase === 'cancelling' ? 'Cancelling…' : indexing ? 'Indexing documents' : 'Scanning folders'}
        </span>
        <Tip label="Cancel">
          <button
            onClick={() => void api('scan:cancel')}
            className="flex size-5 items-center justify-center rounded text-subtle hover:bg-hover hover:text-fg"
            aria-label="Cancel scan"
          >
            <X size={13} />
          </button>
        </Tip>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
        {pct === null ? (
          <div className="skeleton h-full w-full rounded-full" />
        ) : (
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
        )}
      </div>
      <p className="mt-1.5 truncate text-2xs text-muted" title={scan.currentFile ?? scan.currentFolder ?? ''}>
        {detail}
      </p>
      {(scan.currentFile || scan.currentFolder) && (
        <p className="truncate text-2xs text-subtle" title={scan.currentFolder ?? ''}>
          {scan.currentFile ?? scan.currentFolder}
        </p>
      )}
      {(scan.failed > 0 || scan.skipped > 0) && (
        <p className="truncate text-2xs text-subtle">
          {scan.skipped > 0 && `${scan.skipped.toLocaleString()} unchanged/skipped`}
          {scan.skipped > 0 && scan.failed > 0 && ' · '}
          {scan.failed > 0 && <span className="text-danger">{scan.failed} failed</span>}
        </p>
      )}
    </div>
  )
}
