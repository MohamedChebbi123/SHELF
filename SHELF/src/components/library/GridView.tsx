import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Check, Star, TriangleAlert } from 'lucide-react'
import { cn, displayName, formatBytes, timeAgo } from '@/lib/utils'
import { setFavorite } from '@/lib/actions'
import { useLibrary } from '@/stores/library'
import { ContextContent, ContextMenu, ContextTrigger } from '@/components/ui/menu'
import { TypeBadge } from '@/components/shared/DocIcon'
import { Cover } from './Cover'
import { DocumentMenu } from './DocumentMenu'
import { itemHandlers, targetsFor } from './interaction'
import { FolderTile } from './FolderTile'
import { SearchBadge } from './SearchBadge'
import { useLayoutMetrics } from '@/themes/engine/runtime'
import type { DocumentRecord, NavKey, SubfolderEntry } from '@shared/types'
import { t as tx } from '@shared/i18n'

const FOLDER_H = 58
const FOLDER_MIN = 220

export function GridView({ docs, nav, folders = [] }: { docs: DocumentRecord[]; nav: NavKey | null; folders?: SubfolderEntry[] }) {
  const m = useLayoutMetrics()
  const MIN_CARD = Math.round(164 * m.density)
  const GAP = m.cardGap
  const PAD = Math.round(24 * m.spacing)
  const parentRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = parentRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - PAD * 2))
    ro.observe(el)
    setWidth(el.clientWidth - PAD * 2)
    return () => ro.disconnect()
  }, [PAD])

  const cols = Math.max(1, Math.floor((width + GAP) / (MIN_CARD + GAP)))
  const cardW = cols ? (width - GAP * (cols - 1)) / cols : MIN_CARD
  const rowH = Math.round(cardW * 1.3) + 58
  const docRows = Math.ceil(docs.length / cols)
  // Subfolders come first, as compact tiles in their own rows.
  const fCols = Math.max(1, Math.floor((width + 12) / (FOLDER_MIN + 12)))
  const folderRows = Math.ceil(folders.length / fCols)
  const rows = folderRows + docRows

  const virtualizer = useVirtualizer({
    count: rows,
    getScrollElement: () => parentRef.current,
    estimateSize: (i) => (i < folderRows ? FOLDER_H + (i === folderRows - 1 ? 24 : 10) : rowH + GAP),
    overscan: 3,
    paddingStart: 4,
    paddingEnd: 32
  })
  useEffect(() => virtualizer.measure(), [rowH, GAP, folderRows, fCols, virtualizer])

  return (
    <div ref={parentRef} className="h-full overflow-y-auto" style={{ paddingLeft: PAD, paddingRight: PAD }}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {width > 0 &&
          virtualizer.getVirtualItems().map((row) =>
            row.index < folderRows ? (
              <div
                key={row.key}
                className="absolute left-0 grid w-full"
                style={{ top: row.start, height: FOLDER_H, gridTemplateColumns: `repeat(${fCols}, minmax(0, 1fr))`, columnGap: 12 }}
              >
                {folders.slice(row.index * fCols, row.index * fCols + fCols).map((f) => (
                  <FolderTile key={f.path} folder={f} />
                ))}
              </div>
            ) : (
              <div
                key={row.key}
                className="absolute left-0 grid w-full"
                style={{ top: row.start, height: rowH, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: GAP }}
              >
                {docs.slice((row.index - folderRows) * cols, (row.index - folderRows) * cols + cols).map((d) => (
                  <Card key={d.id} doc={d} coverH={Math.round(cardW * 1.3)} showOpened={nav === 'recent'} />
                ))}
              </div>
            )
          )}
      </div>
    </div>
  )
}

const Card = memo(function Card({ doc, coverH, showOpened }: { doc: DocumentRecord; coverH: number; showOpened: boolean }) {
  const selected = useLibrary((s) => s.selection.has(doc.id))
  const selecting = useLibrary((s) => s.selection.size > 0)
  const h = itemHandlers(doc)
  const progress = doc.progress ?? 0

  return (
    <ContextMenu>
      <ContextTrigger asChild>
        <div
          draggable
          {...h}
          data-shelf="document-card"
          data-selected={selected}
          className={cn('group relative flex min-w-0 flex-col rounded-lg p-1.5 -m-1.5 transition-colors', selected ? 'bg-accent-soft' : 'hover:bg-hover')}
          title={doc.path}
        >
          <div className="relative" style={{ height: coverH }}>
            <Cover doc={doc} className={cn('h-full w-full transition-shadow group-hover:shadow-md', doc.missing && 'opacity-40 grayscale')} />
            {progress > 0.005 && (
              <div className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-md bg-black/20">
                <div className="h-full bg-accent" style={{ width: `${Math.max(3, progress * 100)}%` }} />
              </div>
            )}
            <button
              aria-label={selected ? tx('Deselect') : tx('Select')}
              onClick={(e) => {
                e.stopPropagation()
                useLibrary.getState().select(doc.id, e.shiftKey ? 'range' : 'toggle')
              }}
              className={cn(
                'absolute left-1.5 top-1.5 flex size-5 items-center justify-center rounded-full border transition-opacity',
                selected ? 'border-accent bg-accent text-accent-fg opacity-100' : 'border-white/70 bg-black/30 text-transparent opacity-0 group-hover:opacity-100',
                selecting && 'opacity-100'
              )}
            >
              <Check size={12} strokeWidth={3} />
            </button>
            <button
              aria-label={doc.favorite ? tx('Remove from favorites') : tx('Add to favorites')}
              onClick={(e) => {
                e.stopPropagation()
                void setFavorite([doc.id], !doc.favorite)
              }}
              className={cn(
                'absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-md bg-black/35 text-white backdrop-blur-sm transition-opacity hover:bg-black/55',
                doc.favorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              )}
            >
              <Star size={13} className={doc.favorite ? 'fill-amber-400 text-amber-400' : ''} />
            </button>
            {doc.missing && (
              <span className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1 rounded bg-danger/90 px-1.5 py-0.5 text-2xs font-medium text-white">
                <TriangleAlert size={11} /> {tx('Unavailable')}
              </span>
            )}
            <SearchBadge doc={doc} />
          </div>
          <div className="mt-2 min-w-0 px-0.5">
            <p className="line-clamp-2 text-[12.5px] font-medium leading-snug text-fg [overflow-wrap:anywhere]" title={doc.name}>
              {displayName(doc)}
            </p>
            <div className="mt-1 flex items-center gap-1.5 text-2xs text-subtle">
              <TypeBadge type={doc.type} />
              <span className="truncate">
                {showOpened && doc.lastOpenedAt ? timeAgo(doc.lastOpenedAt) : doc.author || doc.relDir.split('/').pop() || doc.folderName || tx('Files')}
              </span>
              <span className="ml-auto shrink-0 tabular-nums">{formatBytes(doc.size)}</span>
            </div>
          </div>
        </div>
      </ContextTrigger>
      <ContextContent>
        <DocumentMenu docs={targetsFor(doc)} />
      </ContextContent>
    </ContextMenu>
  )
})
