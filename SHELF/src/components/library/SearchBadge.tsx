import { Clock, FileX2, ScanText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { searchState, type DocumentRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

/** Why a document cannot be found by search, or null when it can (or when it is missing: that has its own marker). */
export function searchProblem(doc: DocumentRecord): { state: 'pending' | 'no-text' | 'failed'; label: string; hint: string } | null {
  if (doc.missing) return null
  const state = searchState(doc)
  // Comics are pictures by nature: having no text is expected, not a problem to point out.
  if (state === 'no-text' && doc.type === 'cbz') return null
  switch (state) {
    case 'searchable':
      return null
    case 'pending':
      return { state, label: tx('Waiting'), hint: tx('Waiting to be indexed') }
    case 'failed':
      return { state, label: tx('Unreadable'), hint: doc.indexError ? tx('Indexing failed: {error}', { error: doc.indexError }) : tx('Indexing failed') }
    case 'no-text':
      return {
        state,
        label: tx('No text'),
        hint:
          doc.type === 'pdf'
            ? tx('No searchable text. This looks like a scanned PDF: open it and choose “Recognize text”.')
            : doc.type === 'image'
              ? tx('No searchable text. Open the picture and choose “Recognize text”.')
              : tx('No searchable text')
      }
  }
}

const ICON = { pending: Clock, 'no-text': ScanText, failed: FileX2 }

/** Marker on a thumbnail (grid) or next to a name (list) for documents that search cannot find. */
export function SearchBadge({ doc, compact }: { doc: DocumentRecord; compact?: boolean }) {
  const p = searchProblem(doc)
  if (!p) return null
  const Icon = ICON[p.state]
  if (compact) {
    return (
      <span title={p.hint} aria-label={p.hint} data-shelf="search-badge" data-state={p.state} className="inline-flex shrink-0">
        <Icon size={13} className={p.state === 'failed' ? 'text-danger' : 'text-subtle'} />
      </span>
    )
  }
  return (
    <span
      title={p.hint}
      data-shelf="search-badge"
      data-state={p.state}
      className={cn(
        'absolute bottom-2 left-1.5 flex max-w-[calc(100%-12px)] items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium text-white backdrop-blur-sm',
        p.state === 'failed' ? 'bg-danger/90' : 'bg-black/60',
        p.state === 'pending' && 'opacity-80'
      )}
    >
      <Icon size={11} className="shrink-0" />
      <span className="truncate">{p.label}</span>
    </span>
  )
}
