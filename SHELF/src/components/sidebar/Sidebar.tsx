import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  BookOpen,
  BookMarked,
  BookmarkCheck,
  Clock,
  FolderPlus,
  Layers,
  BarChart3,
  Highlighter,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ScanText,
  Star,
  Tag as TagIcon,
  TriangleAlert
} from 'lucide-react'
import { cn, plural } from '@/lib/utils'
import { addFolder, addToCollection, deleteCollection, newCollection, newTag, renameCollection } from '@/lib/actions'
import { api } from '@/lib/api'
import { useApp } from '@/stores/app'
import { openLibraryView, renameLibraryView, deleteLibraryView } from '@/lib/savedViews'
import { useLibrary, type Source } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { useUi, toast } from '@/stores/ui'
import { DocIcon } from '@/components/shared/DocIcon'
import { ContextContent, ContextItem, ContextMenu, ContextSeparator, ContextTrigger } from '@/components/ui/menu'
import { Kbd, Tip } from '@/components/ui/misc'
import { FolderTree } from './FolderTree'
import { SidebarItem } from './SidebarItem'
import { LibraryStatus } from './LibraryStatus'
import { TagMenuItems } from './TagMenu'
import { CLASSIC_TYPES, DOC_TYPES, DOC_TYPE_TITLE, type DocType, type NavKey } from '@shared/types'
import { t as tx } from '@shared/i18n'

const NAV: Array<{ key: NavKey; label: string; icon: ReactNode }> = [
  { key: 'all', label: 'All Documents', icon: <Library /> },
  { key: 'recent', label: 'Recently Opened', icon: <Clock /> },
  { key: 'favorites', label: 'Favorites', icon: <Star /> },
  { key: 'reading', label: 'Reading Now', icon: <BookOpen /> }
]

function sameSource(a: Source, b: Source): boolean {
  if (a.kind !== b.kind) return false
  switch (a.kind) {
    case 'nav':
      return a.key === (b as typeof a).key
    case 'type':
      return a.type === (b as typeof a).type
    case 'folder':
      return a.id === (b as typeof a).id && a.dir === (b as typeof a).dir
    default:
      return a.id === (b as { id: number }).id
  }
}

export function useGoTo(): (s: Source) => void {
  return useCallback((s: Source) => {
    useTabs.getState().showView('library')
    useLibrary.getState().setSource(s)
  }, [])
}

export function Section({ title, action, children, collapsed }: { title: string; action?: ReactNode; children: ReactNode; collapsed?: boolean }) {
  if (collapsed) return <div className="mt-2 border-t border-line pt-2">{children}</div>
  return (
    <div className="mt-4">
      <div className="group/section mb-0.5 flex h-6 items-center justify-between px-2">
        <span data-shelf="nav-section" className="text-2xs font-semibold uppercase tracking-[0.08em] text-subtle">{title}</span>
        {action && <span className="opacity-0 transition-opacity group-hover/section:opacity-100">{action}</span>}
      </div>
      {children}
    </div>
  )
}

function SectionButton({ label, onClick, icon = <Plus size={14} /> }: { label: string; onClick: () => void; icon?: ReactNode }) {
  return (
    <Tip label={label}>
      <button onClick={onClick} className="flex size-5 items-center justify-center rounded text-subtle hover:bg-hover hover:text-fg" aria-label={label}>
        {icon}
      </button>
    </Tip>
  )
}

export function Sidebar() {
  const settings = useApp((s) => s.settings)
  const savedViewId = useLibrary((s) => s.savedViewId)
  const updateSettings = useApp((s) => s.updateSettings)
  const folders = useApp((s) => s.folders)
  const collections = useApp((s) => s.collections)
  const tags = useApp((s) => s.tags)
  const source = useLibrary((s) => s.source)
  const view = useTabs((s) => s.view)
  const goTo = useGoTo()
  const collapsed = settings.sidebarCollapsed
  const [width, setWidth] = useState(settings.sidebarWidth)
  const [missingCount, setMissingCount] = useState(0)
  const [present, setPresent] = useState<DocType[]>([])
  const resizing = useRef(false)

  useEffect(() => setWidth(settings.sidebarWidth), [settings.sidebarWidth])
  const total = folders.reduce((n, f) => n + f.docCount, 0)

  useEffect(() => {
    let alive = true
    void api('app:stats')
      .then((s) => {
        if (!alive) return
        setMissingCount(s.missing)
        setPresent(s.types)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [folders])

  // The library source stays highlighted while a document opened from it is shown, so the reader keeps
  // their place in the folder tree. `view` keeps its value while a tab is active.
  const libraryActive = view === 'library'
  const isActive = (s: Source): boolean => libraryActive && savedViewId === null && sameSource(source, s)

  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault()
    resizing.current = true
    const startX = e.clientX
    const startW = width
    let latest = startW
    const move = (ev: MouseEvent): void => {
      latest = Math.min(380, Math.max(208, startW + ev.clientX - startX))
      setWidth(latest)
    }
    const up = (): void => {
      resizing.current = false
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.style.cursor = ''
      void updateSettings({ sidebarWidth: Math.round(latest) })
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <aside
      data-shelf="sidebar"
      className="relative flex h-full shrink-0 flex-col border-r border-line bg-sidebar transition-[width] duration-150"
      style={{ width: collapsed ? 56 : width, transitionDuration: resizing.current ? '0ms' : undefined }}
    >
      {/* Title area — aligned with the tab bar, draggable */}
      <div className={cn('drag flex h-10 shrink-0 items-center gap-2 px-3', collapsed && 'justify-center px-0')}>
        {!collapsed && (
          <div className="flex items-center gap-2 pl-0.5">
            <div className="flex size-[22px] items-center justify-center rounded-md bg-accent text-accent-fg">
              <BookMarked size={13} strokeWidth={2.4} />
            </div>
            <span data-shelf="brand" className="font-display text-[14px] font-semibold tracking-tight">{tx('Shelf')}</span>
          </div>
        )}
        <div className={cn('no-drag', !collapsed && 'ml-auto')}>
          <Tip label={collapsed ? tx('Expand sidebar') : tx('Collapse sidebar')} side="right">
            <button
              onClick={() => void updateSettings({ sidebarCollapsed: !collapsed })}
              className="flex size-7 items-center justify-center rounded-md text-subtle hover:bg-hover hover:text-fg"
              aria-label={tx('Toggle sidebar')}
            >
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </Tip>
        </div>
      </div>

      <div className={cn('px-2 pb-1', collapsed && 'px-2')}>
        {collapsed ? (
          <SidebarItem collapsed icon={<Search />} label={tx('Search')} onClick={() => useUi.getState().openSearch()} />
        ) : (
          <button
            data-shelf="sidebar-search"
            onClick={() => useUi.getState().openSearch()}
            className="flex h-8 w-full items-center gap-2 rounded-md border border-line bg-surface/60 px-2.5 text-[13px] text-subtle transition-colors hover:border-line-strong hover:text-muted"
          >
            <Search size={14} />
            <span className="flex-1 text-left">{tx('Search everything')}</span>
            <Kbd>{tx('Ctrl F')}</Kbd>
          </button>
        )}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3">
        <div className="mt-2 space-y-px">
          {NAV.map((n) => (
            <SidebarItem
              key={n.key}
              collapsed={collapsed}
              icon={n.icon}
              label={tx(n.label)}
              count={n.key === 'all' ? total : undefined}
              active={isActive({ kind: 'nav', key: n.key })}
              onClick={() => goTo({ kind: 'nav', key: n.key })}
              onDropDocs={
                n.key === 'favorites'
                  ? (ids) => void api('docs:favorite', ids, true).then(() => toast.success(tx('Added {count} to Favorites', { count: plural(ids.length, 'document') })))
                  : undefined
              }
            />
          ))}
          <SidebarItem
            collapsed={collapsed}
            icon={<Highlighter />}
            label={tx('Highlights')}
            active={view === 'highlights'}
            onClick={() => useTabs.getState().showView('highlights')}
          />
          <SidebarItem
            collapsed={collapsed}
            icon={<BarChart3 />}
            label={tx('Statistics')}
            active={view === 'stats'}
            onClick={() => useTabs.getState().showView('stats')}
          />
          {missingCount > 0 && (
            <SidebarItem
              collapsed={collapsed}
              icon={<TriangleAlert className="!text-danger" />}
              label={tx('Unavailable')}
              count={missingCount}
              active={isActive({ kind: 'nav', key: 'missing' })}
              onClick={() => goTo({ kind: 'nav', key: 'missing' })}
            />
          )}
        </div>

        <Section title={tx('Library')} collapsed={collapsed}>
          <div className="space-y-px">
            {/* The classic types always; the others once the library holds one. */}
            {DOC_TYPES.filter((t) => CLASSIC_TYPES.includes(t) || present.includes(t)).map((t) => (
              <SidebarItem
                key={t}
                collapsed={collapsed}
                icon={<DocIcon type={t} size={16} />}
                label={tx(DOC_TYPE_TITLE[t])}
                active={isActive({ kind: 'type', type: t })}
                onClick={() => goTo({ kind: 'type', type: t })}
              />
            ))}
          </div>
        </Section>

        <Section title={tx('Collections')} collapsed={collapsed} action={<SectionButton label={tx('New collection')} onClick={() => newCollection()} />}>
          <div className="space-y-px">
            {collections.map((c) => (
              <ContextMenu key={c.id}>
                <ContextTrigger asChild>
                  <div>
                    <SidebarItem
                      collapsed={collapsed}
                      icon={<Layers />}
                      label={c.name}
                      count={c.count}
                      active={isActive({ kind: 'collection', id: c.id })}
                      onClick={() => goTo({ kind: 'collection', id: c.id })}
                      onDropDocs={(ids) => void addToCollection(c.id, ids)}
                    />
                  </div>
                </ContextTrigger>
                <ContextContent>
                  <ContextItem onSelect={() => goTo({ kind: 'collection', id: c.id })}>{tx('Open')}</ContextItem>
                  <ContextItem onSelect={() => renameCollection(c.id, c.name)}>{tx('Rename…')}</ContextItem>
                  <ContextSeparator />
                  <ContextItem danger onSelect={() => deleteCollection(c.id, c.name)}>
                    {tx('Delete collection')}
                  </ContextItem>
                </ContextContent>
              </ContextMenu>
            ))}
            {!collapsed && collections.length === 0 && (
              <button onClick={() => newCollection()} className="flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-subtle hover:bg-hover hover:text-muted">
                <Plus size={16} /> {tx('New collection')}
              </button>
            )}
          </div>
        </Section>

        {settings.savedViews.length > 0 && (
          <Section title={tx('Saved views')} collapsed={collapsed}>
            {settings.savedViews.map((view) => (
              <ContextMenu key={view.id}>
                <ContextTrigger asChild>
                  <div>
                    <SidebarItem collapsed={collapsed} icon={<BookmarkCheck />} label={view.name} active={libraryActive && savedViewId === view.id} onClick={() => openLibraryView(view)} />
                  </div>
                </ContextTrigger>
                <ContextContent>
                  <ContextItem onSelect={() => renameLibraryView(view)}>{tx('Rename…')}</ContextItem>
                  <ContextItem danger onSelect={() => deleteLibraryView(view)}>{tx('Delete saved view')}</ContextItem>
                </ContextContent>
              </ContextMenu>
            ))}
          </Section>
        )}

        <Section title={tx('Tags')} collapsed={collapsed} action={<SectionButton label={tx('New tag')} onClick={() => newTag()} />}>
          <div className="space-y-px">
            {tags.map((t) => (
              <ContextMenu key={t.id}>
                <ContextTrigger asChild>
                  <div>
                    <SidebarItem
                      collapsed={collapsed}
                      icon={
                        collapsed ? (
                          <TagIcon style={{ color: t.color ?? undefined }} />
                        ) : (
                          <span className="flex size-4 items-center justify-center">
                            <span className="size-2 rounded-full" style={{ background: t.color ?? 'var(--fg-subtle)' }} />
                          </span>
                        )
                      }
                      label={t.name}
                      count={t.count}
                      active={isActive({ kind: 'tag', id: t.id })}
                      onClick={() => goTo({ kind: 'tag', id: t.id })}
                      onDropDocs={(ids) =>
                        void api('tags:assign', ids, t.id, true).then(() => toast.success(tx('Tagged {count} “{tag}”', { count: plural(ids.length, 'document'), tag: t.name })))
                      }
                    />
                  </div>
                </ContextTrigger>
                <ContextContent>
                  <TagMenuItems tag={t} />
                </ContextContent>
              </ContextMenu>
            ))}
            {!collapsed && tags.length === 0 && (
              <button onClick={() => newTag()} className="flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-subtle hover:bg-hover hover:text-muted">
                <Plus size={16} /> {tx('New tag')}
              </button>
            )}
          </div>
        </Section>

        <Section
          title={tx('Folders')}
          collapsed={collapsed}
          action={<SectionButton label={tx('Add folder')} icon={<FolderPlus size={14} />} onClick={() => void addFolder()} />}
        >
          {folders.length === 0 && !collapsed ? (
            <button onClick={() => void addFolder()} className="flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-[13px] text-subtle hover:bg-hover hover:text-muted">
              <FolderPlus size={16} /> {tx('Add a folder')}
            </button>
          ) : (
            <FolderTree folders={folders} collapsed={collapsed} isActive={isActive} goTo={goTo} />
          )}
        </Section>
      </nav>

      <div className="shrink-0 border-t border-line px-2 py-2">
        {!collapsed && <LibraryStatus total={total} />}
        <SidebarItem collapsed={collapsed} icon={<Layers />} label={tx('Study sessions')} onClick={() => useUi.getState().showLibraryTool('study')} />
        <SidebarItem collapsed={collapsed} icon={<Search />} label={tx('Duplicate finder')} onClick={() => useUi.getState().showLibraryTool('duplicates')} />
        <SidebarItem collapsed={collapsed} icon={<ScanText />} label={tx('OCR queue')} onClick={() => useUi.getState().showOcrPanel('queue')} />
        <SidebarItem
          collapsed={collapsed}
          icon={<Settings />}
          label={tx('Settings')}
          active={view === 'settings'}
          onClick={() => useTabs.getState().showView('settings')}
        />
      </div>

      {!collapsed && (
        <div onMouseDown={startResize} className="absolute -right-1 top-0 z-10 h-full w-2 cursor-col-resize" title={tx('Drag to resize')} />
      )}
    </aside>
  )
}
