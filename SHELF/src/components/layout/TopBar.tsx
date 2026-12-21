import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, BarChart3, ChevronDown, Columns2, Highlighter, Library, Palette, Settings, X } from 'lucide-react'
import { cn, displayName } from '@/lib/utils'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { copyPath, showInFolder } from '@/lib/actions'
import { useLibrary } from '@/stores/library'
import { inSplit, splitSideFor, useTabs, type Tab } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { TAB_MIME } from '@/components/reader/pane'
import { DocIcon } from '@/components/shared/DocIcon'
import {
  ContextContent,
  ContextItem,
  ContextMenu,
  ContextSeparator,
  ContextTrigger,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownTrigger
} from '@/components/ui/menu'
import { Tip } from '@/components/ui/misc'
import { PageHelpButton } from '@/components/help/HelpCenter'
import { t as tx } from '@shared/i18n'

const VIEW_LABEL = { library: 'Library', settings: 'Settings', highlights: 'Highlights', stats: 'Statistics', appearance: 'Appearance Studio' } as const

/** The draggable title bar, which doubles as the document tab strip. */
export function TopBar() {
  const tabs = useTabs((s) => s.tabs)
  const activeId = useTabs((s) => s.activeId)
  const view = useTabs((s) => s.view)
  const split = useTabs((s) => s.split)
  const scroller = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  /** Insertion point while a tab is dragged along the strip. */
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const dragTab = useUi((s) => s.dragTab)
  useEffect(() => {
    if (!dragTab) setDropIndex(null)
  }, [dragTab])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const check = (): void => setOverflow(el.scrollWidth > el.clientWidth + 2)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [tabs.length])

  useEffect(() => {
    // Keep the active tab visible.
    scroller.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  const homeActive = activeId === null
  return (
    <header data-shelf="titlebar" className="drag flex h-10 shrink-0 items-end gap-1 border-b border-line bg-titlebar pl-2 pr-[146px]">
      <div className="no-drag mb-1 flex items-center">
        <Tip label={tx(VIEW_LABEL[view])}>
          <button
            onClick={() => useTabs.getState().activate(null)}
            aria-label={tx(VIEW_LABEL[view])}
            data-testid="home-tab"
            data-shelf="tab-home"
            data-active={homeActive}
            className={cn(
              'flex h-[30px] items-center gap-2 rounded-md px-2.5 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg',
              homeActive && 'bg-active text-fg'
            )}
          >
            {view === 'settings' ? <Settings size={15} /> : view === 'highlights' ? <Highlighter size={15} /> : view === 'stats' ? <BarChart3 size={15} /> : view === 'appearance' ? <Palette size={15} /> : <Library size={15} />}
            {tabs.length === 0 && <span>{tx(VIEW_LABEL[view])}</span>}
          </button>
        </Tip>
      </div>
      {tabs.length > 0 && <div className="mb-2.5 h-4 w-px bg-line-strong" />}
      <div
        ref={scroller}
        className="no-drag flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onWheel={(e) => {
          if (scroller.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scroller.current.scrollLeft += e.deltaY
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(TAB_MIME)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          // Past the last tab: insert at the end.
          const all = scroller.current?.querySelectorAll<HTMLElement>('[data-shelf="tab"]')
          const last = all?.[all.length - 1]
          if (last && e.clientX > last.getBoundingClientRect().right) setDropIndex(tabs.length)
        }}
        onDragLeave={(e) => {
          if (!scroller.current?.contains(e.relatedTarget as Node | null)) setDropIndex(null)
        }}
        onDrop={(e) => {
          const id = e.dataTransfer.getData(TAB_MIME)
          if (!id) return
          e.preventDefault()
          if (dropIndex !== null) useTabs.getState().moveTab(id, dropIndex)
          setDropIndex(null)
          useUi.getState().setDragTab(null)
        }}
      >
        {tabs.map((t, i) => (
          <TabItem
            key={t.id}
            tab={t}
            active={t.id === activeId}
            paired={inSplit(split, t.id)}
            visible={inSplit(split, activeId) && inSplit(split, t.id)}
            dropBefore={dropIndex === i}
            dropAfter={dropIndex === tabs.length && i === tabs.length - 1}
            onDragOverTab={(after) => setDropIndex(after ? i + 1 : i)}
          />
        ))}
        <div className="drag h-full min-w-6 flex-1" />
      </div>
      {overflow && (
        <Dropdown>
          <DropdownTrigger asChild>
            <button className="no-drag mb-1 flex h-[30px] w-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg" aria-label={tx('All tabs')}>
              <ChevronDown size={15} />
            </button>
          </DropdownTrigger>
          <DropdownContent align="end" className="w-72">
            {tabs.map((t) => (
              <TabListItem key={t.id} tab={t} />
            ))}
          </DropdownContent>
        </Dropdown>
      )}
      <PageHelpButton page={homeActive ? view : inSplit(split, activeId) ? 'split' : 'reader'} className="no-drag mb-1" />
    </header>
  )
}

function TabListItem({ tab }: { tab: Tab }) {
  const doc = useLibrary((s) => s.cache.get(tab.docId))
  return (
    <DropdownItem icon={doc ? <DocIcon type={doc.type} /> : undefined} onSelect={() => useTabs.getState().activate(tab.id)}>
      {doc ? displayName(doc) : tx('Loading…')}
    </DropdownItem>
  )
}

interface TabItemProps {
  tab: Tab
  active: boolean
  /** Part of the split-view pair. */
  paired: boolean
  /** Shown on screen in the split view without having focus. */
  visible: boolean
  dropBefore: boolean
  dropAfter: boolean
  onDragOverTab: (after: boolean) => void
}

function TabItem({ tab, active, paired, visible, dropBefore, dropAfter, onDragOverTab }: TabItemProps) {
  const doc = useLibrary((s) => s.cache.get(tab.docId))
  const split = useTabs((s) => s.split)
  const tabs = useTabs.getState
  const title = doc ? displayName(doc) : tx('Loading…')
  const closeShortcut = useShortcutLabel('closeTab')
  const reopenShortcut = useShortcutLabel('reopenTab')
  const side = splitSideFor(split, tab.id)
  return (
    <ContextMenu>
      <ContextTrigger asChild>
        <div
          data-shelf="tab"
          data-active={active}
          data-split={side ?? undefined}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(TAB_MIME, tab.id)
            e.dataTransfer.effectAllowed = 'move'
            // Let the drag image be taken before overlays appear.
            requestAnimationFrame(() => useUi.getState().setDragTab(tab.id))
          }}
          onDragEnd={() => useUi.getState().setDragTab(null)}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(TAB_MIME)) return
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            onDragOverTab(e.clientX > r.left + r.width / 2)
          }}
          title={doc ? `${doc.name}\n${doc.path}${paired ? `\n${side === 'left' ? tx('Shown on the left of the split view') : side === 'right' ? tx('Shown on the right of the split view') : tx('Split view')}` : ''}` : undefined}
          onMouseDown={(e) => {
            if (e.button === 1) {
              e.preventDefault()
              tabs().close(tab.id)
            }
          }}
          onClick={() => tabs().activate(tab.id)}
          className={cn(
            'group relative flex h-[33px] min-w-[120px] max-w-[220px] flex-1 basis-[200px] items-center gap-2 rounded-t-lg pl-3 pr-1.5 text-[12.5px] transition-colors',
            active
              ? 'bg-bg-solid text-fg shadow-[0_-1px_0_0_var(--border),1px_0_0_0_var(--border),-1px_0_0_0_var(--border)] after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-bg-solid'
              : visible
                ? 'bg-hover text-fg'
                : 'text-muted hover:bg-hover hover:text-fg'
          )}
        >
          {dropBefore && <span className="pointer-events-none absolute -left-[2px] top-1 bottom-1 w-[3px] rounded-full bg-accent" aria-hidden />}
          {dropAfter && <span className="pointer-events-none absolute -right-[2px] top-1 bottom-1 w-[3px] rounded-full bg-accent" aria-hidden />}
          {doc ? <DocIcon type={doc.type} size={14} /> : <span className="size-3.5" />}
          <span className={cn('min-w-0 flex-1 truncate', doc?.missing && 'line-through opacity-60')}>{title}</span>
          {paired && <Columns2 size={12} className="shrink-0 text-accent" aria-label={`Split view, ${side} side`} />}
          <button
            onClick={(e) => {
              e.stopPropagation()
              tabs().close(tab.id)
            }}
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded text-subtle hover:bg-active hover:text-fg',
              !active && 'opacity-0 group-hover:opacity-100'
            )}
            aria-label={tx('Close tab')}
            title={closeShortcut ? `${tx('Close tab')} (${closeShortcut})` : tx('Close tab')}
          >
            <X size={13} />
          </button>
        </div>
      </ContextTrigger>
      <ContextContent>
        <ContextItem shortcut={closeShortcut} onSelect={() => tabs().close(tab.id)}>
          {tx('Close tab')}
        </ContextItem>
        <ContextItem onSelect={() => tabs().closeOthers(tab.id)}>{tx('Close other tabs')}</ContextItem>
        <ContextItem onSelect={() => tabs().closeRight(tab.id)}>{tx('Close tabs to the right')}</ContextItem>
        <ContextItem shortcut={reopenShortcut} disabled={tabs().closed.length === 0} onSelect={() => tabs().reopenClosed()}>
          {tx('Reopen closed tab')}
        </ContextItem>
        <ContextSeparator />
        {side ? (
          <>
            {(side === 'left' || side === 'right') && <ContextItem icon={<ArrowLeftRight />} onSelect={() => tabs().placeInSplit(tab.id, side === 'left' ? 'right' : 'left')}>
              Move to the {side === 'left' ? 'right' : 'left'} side
            </ContextItem>}
            <ContextItem onSelect={() => tabs().closeSplit()}>{tx('Close split view')}</ContextItem>
          </>
        ) : (
          <>
            <ContextItem
              icon={<Columns2 />}
              onSelect={() => {
                const t = tabs()
                if (t.activeId === tab.id) t.openSplit()
                else t.placeInSplit(tab.id)
              }}
            >
              {tx('Open in split view')}
            </ContextItem>
            {split && (
              <ContextItem onSelect={() => tabs().placeInSplit(tab.id, 'left')}>{tx('Replace the left side')}</ContextItem>
            )}
          </>
        )}
        {doc && (
          <>
            <ContextSeparator />
            <ContextItem onSelect={() => void copyPath([doc.id])}>{tx('Copy file path')}</ContextItem>
            <ContextItem onSelect={() => void showInFolder(doc.id)}>{tx('Show in Explorer')}</ContextItem>
          </>
        )}
      </ContextContent>
    </ContextMenu>
  )
}
