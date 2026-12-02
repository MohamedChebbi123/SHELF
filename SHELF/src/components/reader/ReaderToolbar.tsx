import type { ReactNode } from 'react'
import {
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
  const pane = usePane()
  return (
    <div data-shelf="reader-toolbar" className="relative z-10 shrink-0 border-b border-line bg-surface">
      <div className="flex h-11 items-center gap-1 px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
          <DocIcon type={doc.type} size={16} />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium leading-tight text-fg" title={doc.path}>
              {displayName(doc)}
            </p>
            <p className={cn('truncate text-2xs leading-tight text-subtle', pane && 'hidden')}>
              {[doc.folderName, doc.relDir.replaceAll('/', ' › ')].filter(Boolean).join(' › ') || 'Standalone file'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{center}</div>
        <div className="flex flex-1 items-center justify-end gap-0.5">
          {right}
          <ToolbarDivider />
          {pane ? (
            <>
              <ToolButton label="Swap sides" onClick={() => useTabs.getState().swapSplit()}>
                <ArrowLeftRight size={15} />
              </ToolButton>
              <ToolButton label="Close this side (the tab stays open)" onClick={() => useTabs.getState().closePane(pane)}>
                <X size={15} />
              </ToolButton>
            </>
          ) : (
            <ToolButton label="Split view — read another document side by side" shortcut={'Ctrl+\\'} onClick={() => useTabs.getState().openSplit()}>
              <Columns2 size={15} />
            </ToolButton>
          )}
          <ToolButton label="Find in document" shortcut="Ctrl+F" onClick={onFind}>
            <Search size={15} />
          </ToolButton>
          <ToolButton label="Add bookmark" shortcut="Ctrl+D" onClick={onBookmark}>
            <BookmarkPlus size={15} />
          </ToolButton>
          {!pane && (
            <ToolButton label={doc.favorite ? 'Remove from favorites' : 'Add to favorites'} shortcut="Ctrl+B" onClick={() => void setFavorite([doc.id], !doc.favorite)}>
              <Star size={15} className={cn(doc.favorite && 'fill-amber-400 text-amber-400')} />
            </ToolButton>
          )}
          <ToolButton label="Outline, bookmarks & details" onClick={onTogglePanel} active={panelOpen}>
            <PanelRight size={15} />
          </ToolButton>
          {!pane && (
            <ToolButton label={focus ? 'Exit full screen' : 'Full screen'} shortcut="F11" onClick={() => void toggleFullscreen()}>
              {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </ToolButton>
          )}
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More">
                <MoreHorizontal size={15} />
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              {pane && (
                <>
                  <DropdownItem icon={<Star className={cn(doc.favorite && 'fill-amber-400 text-amber-400')} />} onSelect={() => void setFavorite([doc.id], !doc.favorite)}>
                    {doc.favorite ? 'Remove from favorites' : 'Add to favorites'}
                  </DropdownItem>
                  <DropdownItem icon={focus ? <Minimize2 /> : <Maximize2 />} onSelect={() => void toggleFullscreen()}>
                    {focus ? 'Exit full screen' : 'Full screen'}
                  </DropdownItem>
                  <DropdownSeparator />
                </>
              )}
              <DropdownItem icon={<Info />} onSelect={() => useUi.getState().showDetails(doc.id)}>
                Document details
              </DropdownItem>
              <DropdownItem icon={<Tag />} onSelect={() => useUi.getState().showTags([doc.id])}>
                Tags…
              </DropdownItem>
              <DropdownItem icon={<Layers />} onSelect={() => useUi.getState().showCollections([doc.id])}>
                Add to collection…
              </DropdownItem>
              <DropdownSeparator />
              <DropdownItem icon={<ExternalLink />} onSelect={() => void openExternal(doc.id)}>
                Open with default app
              </DropdownItem>
              <DropdownItem icon={<FolderOpen />} onSelect={() => void showInFolder(doc.id)}>
                Show in Explorer
              </DropdownItem>
              <DropdownItem icon={<Clipboard />} onSelect={() => void copyPath([doc.id])}>
                Copy file path
              </DropdownItem>
              <DropdownItem icon={<RefreshCw />} onSelect={() => void reindex([doc.id])}>
                Re-index document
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
