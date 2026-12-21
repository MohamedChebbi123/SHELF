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
  RotateCcw,
  RotateCw,
  Plus,
  Search,
  Star,
  Tag,
  Layers,
  Clipboard,
  Volume2
} from 'lucide-react'
import { copyPath, openExternal, reindex, setFavorite, showInFolder } from '@/lib/actions'
import { cn, displayName } from '@/lib/utils'
import { toggleFullscreen, useShortcutLabel } from '@/hooks/useShortcuts'
import { useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import type { SpeechSource } from '@/lib/speechText'
import { PageHelpButton } from '@/components/help/HelpCenter'
import { usePane } from './pane'
import { Button } from '@/components/ui/button'
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from '@/components/ui/menu'
import { Tip } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { SPLIT_SIDES, type DocumentRecord } from '@shared/types'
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
  onRotate?: (degrees: -90 | 90) => void
  speechSource?: SpeechSource
}

export function ToolbarDivider() {
  return <div className="mx-1 h-4 w-px shrink-0 bg-line-strong" />
}

export function ToolButton({ label, shortcut, onClick, children, active, disabled, tour }: { label: string; shortcut?: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; tour?: string }) {
  return (
    <Tip label={label} shortcut={shortcut}>
      <Button data-tour={tour} variant="ghost" size="icon-sm" onClick={onClick} active={active} disabled={disabled} aria-label={label}>
        {children}
      </Button>
    </Tip>
  )
}

export function ReaderToolbar({ doc, percent, center, right, panelOpen, onTogglePanel, onFind, onBookmark, onRotate, speechSource }: Props) {
  const focus = useUi((s) => s.focusMode)
  const lastSearch = useUi((s) => s.lastSearch)
  const fromSearch = lastSearch !== null && lastSearch.docIds.includes(doc.id)
  const pane = usePane()
  const searchShortcut = useShortcutLabel('search')
  const findShortcut = useShortcutLabel('find')
  const splitShortcut = useShortcutLabel('splitView')
  const bookmarkShortcut = useShortcutLabel('bookmark')
  const favoriteShortcut = useShortcutLabel('favorite')
  const fullscreenShortcut = useShortcutLabel('fullscreen')
  const canAddPane = useTabs((s) => s.split !== null && SPLIT_SIDES.every((side) => s.split?.[side] !== null) && s.split.bottomRight === undefined)
  return (
    <div data-shelf="reader-toolbar" className="relative z-10 shrink-0 border-b border-line bg-surface">
      <div className={cn('flex h-11 items-center gap-1 px-3', pane && 'px-1.5')}>
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
          {fromSearch && (
            <Tip label={tx('Back to results')} shortcut={searchShortcut}>
              <Button data-tour="reader-results" size="sm" variant="ghost" className="shrink-0" onClick={() => useUi.getState().openSearch()}>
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
        {!pane && <div data-tour="reader-navigation" className="flex shrink-0 items-center gap-0.5">{center}</div>}
        <div className="flex flex-1 items-center justify-end gap-0.5">
          {focus && <PageHelpButton page={pane ? 'split' : 'reader'} />}
          {!pane && right}
          {!pane && <ToolbarDivider />}
          {pane ? (
            <>
              {canAddPane && (
                <ToolButton tour="split-add" label={tx('Add split pane')} onClick={() => useTabs.getState().openSplit()}>
                  <Plus size={15} />
                </ToolButton>
              )}
              <ToolButton tour="split-close" label={tx('Close this side (the tab stays open)')} onClick={() => useTabs.getState().closePane(pane)}>
                <X size={15} />
              </ToolButton>
            </>
          ) : (
            <ToolButton tour="reader-split" label={tx('Split view — read another document side by side')} shortcut={splitShortcut} onClick={() => useTabs.getState().openSplit()}>
              <Columns2 size={15} />
            </ToolButton>
          )}
          {!pane && (
            <>
              <ToolButton tour="reader-find" label={tx('Find in document')} shortcut={findShortcut} onClick={onFind}>
                <Search size={15} />
              </ToolButton>
              <ToolButton tour="reader-bookmark" label={tx('Add bookmark')} shortcut={bookmarkShortcut} onClick={onBookmark}>
                <BookmarkPlus size={15} />
              </ToolButton>
            </>
          )}
          {(['pdf', 'epub', 'image'].includes(doc.type)) && <ToolButton label={tx('Read aloud')} onClick={() => {
              const tab = useTabs.getState().tabs.find((item) => item.docId === doc.id)
              useUi.getState().showReadAloud({ docId: doc.id, page: tab?.state.page ?? 1, name: displayName(doc), source: speechSource })
            }}>
              <Volume2 size={15} />
            </ToolButton>}
          {!pane && (
            <ToolButton tour="reader-favorite" label={doc.favorite ? tx('Remove from favorites') : tx('Add to favorites')} shortcut={favoriteShortcut} onClick={() => void setFavorite([doc.id], !doc.favorite)}>
              <Star size={15} className={cn(doc.favorite && 'fill-amber-400 text-amber-400')} />
            </ToolButton>
          )}
          {!pane && (
            <ToolButton tour="reader-panel" label={tx('Outline, bookmarks & details')} onClick={onTogglePanel} active={panelOpen}>
              <PanelRight size={15} />
            </ToolButton>
          )}
          {!pane && (
            <ToolButton tour="reader-fullscreen" label={focus ? tx('Exit full screen') : tx('Full screen')} shortcut={fullscreenShortcut} onClick={() => void toggleFullscreen()}>
              {focus ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </ToolButton>
          )}
          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-sm" data-tour="reader-more" aria-label={tx('More')}>
                <MoreHorizontal size={15} />
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              {onRotate && (
                <>
                  <DropdownItem icon={<RotateCcw />} onSelect={() => onRotate(-90)}>{tx('Rotate left')}</DropdownItem>
                  <DropdownItem icon={<RotateCw />} onSelect={() => onRotate(90)}>{tx('Rotate right')}</DropdownItem>
                  <DropdownSeparator />
                </>
              )}
              {pane && (
                <>
                  <DropdownItem icon={<ArrowLeftRight />} onSelect={() => useTabs.getState().swapSplit()}>{tx('Swap sides')}</DropdownItem>
                  <DropdownItem icon={<Search />} onSelect={onFind}>{tx('Find in document')}</DropdownItem>
                  <DropdownItem icon={<BookmarkPlus />} onSelect={onBookmark}>{tx('Add bookmark')}</DropdownItem>
                  <DropdownItem icon={<PanelRight />} onSelect={onTogglePanel}>{tx('Outline, bookmarks & details')}</DropdownItem>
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
      {pane && (center || right) && (
        <div className="flex items-center gap-0.5 overflow-x-auto px-1.5 [&>*]:shrink-0">
          {center}
          {center && right && <ToolbarDivider />}
          {right}
        </div>
      )}
      <div className="absolute inset-x-0 -bottom-px h-[2px]">
        <div className="h-full bg-accent/80 transition-[width] duration-300" style={{ width: `${Math.round(percent * 1000) / 10}%` }} />
      </div>
    </div>
  )
}
