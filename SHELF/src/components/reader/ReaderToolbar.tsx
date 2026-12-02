import type { ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  BookmarkPlus,
  Columns2,
  X,
  ExternalLink,
  FolderOpen,
  Info,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelRight,
  RefreshCw,
  Search,
  Star,
  Tag,
  Layers,
  Clipboard
} from 'lucide-react'
import { copyPath, openExternal, reindex, setFavorite, showInFolder } from '@/lib/actions'
import { cn, displayName } from '@/lib/utils'
import { toggleFullscreen } from '@/hooks/useShortcuts'
import { useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { usePane } from './pane'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from '@/components/ui/menu'
import { Tip } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import type { DocumentRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

interface Props {
  doc: DocumentRecord
  percent: number
  center?: ReactNode
  right?: ReactNode
  panelOpen: boolean
  onTogglePanel: () => void
  onFind: () => void
  onBookmark: () => void
}

export function ToolbarDivider() {
  return <div className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
}

export function ToolButton({ label, shortcut, onClick, children, active, disabled }: { label: string; shortcut?: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean }) {
  return (
    <Tip label={label} shortcut={shortcut}>
      <Button variant="ghost" size="icon-sm" onClick={onClick} active={active} disabled={disabled} aria-label={label}>
        {children}
      </Button>
    </Tip>
  )
}

export function ReaderToolbar({ doc, percent, center, right, panelOpen, onTogglePanel, onFind, onBookmark }: Props) {
  const focus = useUi((s) => s.focusMode)
  const lastSearch = useUi((s) => s.lastSearch)
  const fromSearch = lastSearch !== null && lastSearch.docIds.includes(doc.id)
  const pane = usePane()
  return (
    <div data-shelf="reader-toolbar" className="relative z-10 shrink-0 border-b border-line bg-surface">
      <div className="flex h-11 items-center gap-1 px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
          {fromSearch && (
            <Tip label={tx('Back to the results for “{query}” (Ctrl+Shift+F)', { query: lastSearch.q })}>
              <Button size="sm" variant="ghost" className="shrink-0" onClick={() => useUi.getState().openSearch()}>
                <ArrowLeft size={14} />
                <span className={cn(pane && 'hidden')}>{tx('Results')}</span>
              </Button>
            </Tip>
          )}
          <DocIcon type={doc.type} size={16} />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium leading-tight text-fg" title={doc.path}>
              {displayName(doc)}
            </p>
            <p className={cn('truncate text-2xs leading-tight text-subtle', pane && 'hidden')}>
              {[doc.folderName, doc.relDir.replaceAll('/', ' › ')].filter(Boolean).join(' › ') || tx('Standalone file')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{center}</div>
        <div className="flex flex-1 items-center justify-end gap-0.5">
          {right}
          <ToolbarDivider />
          {pane ? (
            <>
              <ToolButton label={tx('Swap sides')} onClick={() => useTabs.getState().swapSplit()}>
                <ArrowLeftRight size={15} />
              </ToolButton>
              <ToolButton label={tx('Close this side (the tab stays open)')} onClick={() => useTabs.getState().closePane(pane)}>
                <X size={15} />
              </ToolButton>
            </>
          ) : (
            <ToolButton label={tx('Split view — read another document side by side')} shortcut={'Ctrl+\\'} onClick={() => useTabs.getState().openSplit()}>
              <Columns2 size={15} />
            </ToolButton>
          )}
          <ToolButton label={tx('Find in document')} shortcut="Ctrl+F" onClick={onFind}>
            <Search size={15} />
          </ToolButton>
          <ToolButton label={tx('Add bookmark')} shortcut="Ctrl+D" onClick={onBookmark}>
            <BookmarkPlus size={15} />
          </ToolButton>
          {!pane && (
            <ToolButton label={doc.favorite ? tx('Remove from favorites') : tx('Add to favorites')} shortcut="Ctrl+B" onClick={() => void setFavorite([doc.id], !doc.favorite)}>
              <Star size={15} className={cn(doc.favorite && 'fill-amber-400 text-amber-400')} />
            </ToolButton>
          )}
          <ToolButton label={tx('Outline, bookmarks & details')} onClick={onTogglePanel} active={panelOpen}>
            <PanelRight size={15} />
          </ToolButton>
          {!pane && (
            <ToolButton label={focus ? tx('Exit full screen') : tx('Full screen')} shortcut="F11" onClick={() => void toggleFullscreen()}>
              {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </ToolButton>
          )}
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={tx('More')}>
                <MoreHorizontal size={15} />
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              {pane && (
                <>
                  <DropdownItem icon={<Star className={cn(doc.favorite && 'fill-amber-400 text-amber-400')} />} onSelect={() => void setFavorite([doc.id], !doc.favorite)}>
                    {doc.favorite ? tx('Remove from favorites') : tx('Add to favorites')}
                  </DropdownItem>
                  <DropdownItem icon={focus ? <Minimize2 /> : <Maximize2 />} onSelect={() => void toggleFullscreen()}>
                    {focus ? tx('Exit full screen') : tx('Full screen')}
                  </DropdownItem>
                  <DropdownSeparator />
                </>
              )}
              <DropdownItem icon={<Info />} onSelect={() => useUi.getState().showDetails(doc.id)}>
                {tx('Document details')}
              </DropdownItem>
              <DropdownItem icon={<Tag />} onSelect={() => useUi.getState().showTags([doc.id])}>
                {tx('Tags…')}
              </DropdownItem>
              <DropdownItem icon={<Layers />} onSelect={() => useUi.getState().showCollections([doc.id])}>
                {tx('Add to collection…')}
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem icon={<ExternalLink />} onSelect={() => void openExternal(doc.id)}>
                {tx('Open with default app')}
              </DropdownItem>
              <DropdownItem icon={<FolderOpen />} onSelect={() => void showInFolder(doc.id)}>
                {tx('Show in Explorer')}
              </DropdownItem>
              <DropdownItem icon={<Clipboard />} onSelect={() => void copyPath([doc.id])}>
                {tx('Copy file path')}
              </DropdownItem>
              <DropdownItem icon={<RefreshCw />} onSelect={() => void reindex([doc.id])}>
                {tx('Re-index document')}
              </DropdownItem>
            </DropdownContent>
          </Dropdown>
        </div>
      </div>
      <div className="absolute inset-x-0 -bottom-px h-[2px]">
        <div className="h-full bg-accent/80 transition-[width] duration-300" style={{ width: `${Math.round(percent * 1000) / 10}%` }} />
      </div>
    </div>
  )
}
