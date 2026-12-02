import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp, Check, Folder, Star, TriangleAlert } from 'lucide-react'
import { cn, displayName, formatBytes, formatDate, plural } from '@/lib/utils'
import { setFavorite } from '@/lib/actions'
import { useLibrary } from '@/stores/library'
import { ContextContent, ContextMenu, ContextTrigger } from '@/components/ui/menu'
import { DocIcon } from '@/components/shared/DocIcon'
import { DocumentMenu } from './DocumentMenu'
import { itemHandlers, targetsFor } from './interaction'
import { openSubfolder } from './FolderTile'
import { SearchBadge } from './SearchBadge'
import { useLayoutMetrics } from '@/themes/engine/runtime'
import { DOC_TYPE_LABEL, type DocumentRecord, type SortKey, type SubfolderEntry } from '@shared/types'
import { t as tx } from '@shared/i18n'

interface Col {
  key: string
  label: string
  width: number
  minWidth: number
  sort?: SortKey
  render: (d: DocumentRecord) => React.ReactNode
  align?: 'right'
}

const COLUMNS: Col[] = [
  { key: 'type', label: 'Type', width: 84, minWidth: 0, render: (d) => tx(DOC_TYPE_LABEL[d.type]) },
  {
    key: 'folder',
    label: 'Folder',
    width: 170,
    minWidth: 760,
    render: (d) => <span title={d.relDir ? `${d.folderName}/${d.relDir}` : d.folderName ?? ''}>{d.relDir.split('/').pop() || d.folderName || '—'}</span>
  },
  { key: 'modified', label: 'Modified', width: 120, minWidth: 900, sort: 'modified', render: (d) => formatDate(d.modifiedAt) },
  { key: 'added', label: 'Added', width: 120, minWidth: 1020, sort: 'added', render: (d) => formatDate(d.addedAt) },
  { key: 'opened', label: 'Last opened', width: 130, minWidth: 640, sort: 'opened', render: (d) => formatDate(d.lastOpenedAt) },
  {
    key: 'progress',
    label: 'Progress',
    width: 76,
    minWidth: 1120,
    align: 'right',
    render: (d) => (d.progress && d.progress > 0.005 ? `${Math.round(d.progress * 100)}%` : '')
  },
  { key: 'size', label: 'Size', width: 80, minWidth: 0, sort: 'size', align: 'right', render: (d) => formatBytes(d.size) }
]

export function ListView({ docs, folders = [] }: { docs: DocumentRecord[]; folders?: SubfolderEntry[] }) {
  const rowH = Math.round(34 * useLayoutMetrics().density)
  const parentRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1200)
  const sort = useLibrary((s) => s.sort)
  const setSort = useLibrary((s) => s.setSort)

  useLayoutEffect(() => {
    const el = parentRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const cols = COLUMNS.filter((c) => width >= c.minWidth)
  const virtualizer = useVirtualizer({
    count: folders.length + docs.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowH,
    overscan: 12,
    paddingEnd: 24
  })
  useEffect(() => virtualizer.measure(), [rowH, virtualizer])

  const header = (label: string, key: SortKey | undefined, desc: SortKey | undefined, extra?: string, align?: 'right') => {
    const activeAsc = key && sort === key
    const activeDesc = desc && sort === desc
    return (
      <button
        type="button"
        disabled={!key}
        onClick={() => key && setSort(activeAsc && desc ? desc : key)}
        className={cn('flex h-full items-center gap-1 text-left hover:text-fg disabled:hover:text-subtle', align === 'right' && 'justify-end', extra)}
      >
        {label}
        {activeAsc && (key === 'name-asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
        {activeDesc && <ArrowDown size={12} />}
      </button>
    )
  }

  return (
    <div ref={parentRef} className="h-full overflow-y-auto">
      <div className="sticky top-0 z-10 flex h-8 items-center border-b border-line bg-bg/95 px-6 text-2xs font-medium uppercase tracking-wider text-subtle backdrop-blur">
        <div className="w-7 shrink-0" />
        <div className="min-w-0 flex-1">{header('Name', 'name-asc', 'name-desc')}</div>
        {cols.map((c) => (
          <div key={c.key} style={{ width: c.width }} className={cn('h-full shrink-0 px-2', c.align === 'right' && 'text-right')}>
            {header(tx(c.label), c.sort, undefined, 'w-full', c.align)}
          </div>
        ))}
        <div className="w-8 shrink-0" />
      </div>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => (
          v.index < folders.length ? (
            <FolderRow key={'f:' + folders[v.index].path} folder={folders[v.index]} top={v.start} rowH={rowH} />
          ) : (
            <Row
              rowH={rowH}
              key={docs[v.index - folders.length].id}
              doc={docs[v.index - folders.length]}
              top={v.start}
              cols={cols}
              odd={v.index % 2 === 1}
            />
          )
        ))}
      </div>
    </div>
  )
}

const Row = memo(function Row({ doc, top, cols, odd, rowH }: { doc: DocumentRecord; top: number; cols: Col[]; odd: boolean; rowH: number }) {
  const selected = useLibrary((s) => s.selection.has(doc.id))
  const selecting = useLibrary((s) => s.selection.size > 0)
  const h = itemHandlers(doc)
  return (
    <ContextMenu>
      <ContextTrigger asChild>
        <div
          draggable
          {...h}
          style={{ top, height: rowH }}
          title={doc.path}
          data-shelf="list-row"
          data-selected={selected}
          className={cn(
            'group absolute inset-x-0 flex items-center px-6 text-[13px]',
            selected ? 'bg-accent-soft' : odd ? 'bg-fg/[0.015] hover:bg-hover' : 'hover:bg-hover',
            doc.missing && 'text-subtle'
          )}
        >
          <div className="flex w-7 shrink-0 items-center">
            <button
              aria-label={selected ? tx('Deselect') : tx('Select')}
              onClick={(e) => {
                e.stopPropagation()
                useLibrary.getState().select(doc.id, e.shiftKey ? 'range' : 'toggle')
              }}
              className={cn(
                'flex size-4 items-center justify-center rounded border',
                selected ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong text-transparent opacity-0 group-hover:opacity-100',
                selecting && 'opacity-100'
              )}
            >
              <Check size={11} strokeWidth={3} />
            </button>
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-3">
            <DocIcon type={doc.type} />
            <span className={cn('truncate', doc.missing ? 'line-through' : 'text-fg')}>{displayName(doc)}</span>
            {doc.missing && <TriangleAlert size={13} className="shrink-0 text-danger" />}
            <SearchBadge doc={doc} compact />
          </div>
          {cols.map((c) => (
            <div key={c.key} style={{ width: c.width }} className={cn('shrink-0 truncate px-2 text-xs text-muted tabular-nums', c.align === 'right' && 'text-right')}>
              {c.render(doc)}
            </div>
          ))}
          <div className="flex w-8 shrink-0 justify-end">
            <button
              aria-label={tx('Toggle favorite')}
              onClick={(e) => {
                e.stopPropagation()
                void setFavorite([doc.id], !doc.favorite)
              }}
              className={cn('flex size-6 items-center justify-center rounded text-subtle hover:text-fg', !doc.favorite && 'opacity-0 group-hover:opacity-100')}
            >
              <Star size={14} className={doc.favorite ? 'fill-amber-400 text-amber-400' : ''} />
            </button>
          </div>
        </div>
      </ContextTrigger>
      <ContextContent>
        <DocumentMenu docs={targetsFor(doc)} />
      </ContextContent>
    </ContextMenu>
  )
})

/** A subfolder row while browsing a library folder. */
function FolderRow({ folder, top, rowH }: { folder: SubfolderEntry; top: number; rowH: number }) {
  return (
    <button
      type="button"
      onClick={() => openSubfolder(folder.path)}
      title={folder.path}
      style={{ top, height: rowH }}
      className="absolute inset-x-0 flex items-center px-6 text-left text-[13px] hover:bg-hover"
    >
      <div className="w-7 shrink-0" />
      <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-3">
        <Folder size={15} className="shrink-0 fill-accent/20 text-accent" />
        <span className="truncate font-medium text-fg">{folder.name}</span>
      </div>
      <span className="shrink-0 pr-10 text-xs text-muted">{plural(folder.docCount, 'document')}</span>
    </button>
  )
}
