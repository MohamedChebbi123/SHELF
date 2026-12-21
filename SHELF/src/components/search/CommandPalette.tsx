import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog as D } from 'radix-ui'
import { ArrowLeftRight, BarChart3, BookOpen, Clock, Columns2, FilePlus2, FileSearch, FolderPlus, Highlighter, Layers, Library, Maximize2, Moon, Palette, PanelLeft, RefreshCw, RotateCcw, Search, Settings, Star, Sun, Tag } from 'lucide-react'
import { api } from '@/lib/api'
import { addFolder, newCollection, newTag, openDoc, openFiles, refreshAll } from '@/lib/actions'
import { openShelfLinks } from '@/lib/readerLinks'
import { shelfLinkToken } from '@shared/readerLinks'
import { cn, displayName } from '@/lib/utils'
import { toggleFullscreen } from '@/hooks/useShortcuts'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { inSplit, useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { Kbd } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import type { DocumentRecord } from '@shared/types'
import { shortcutLabel } from '@shared/shortcuts'
import { t as tx } from '@shared/i18n'

interface Item {
  id: string
  label: string
  hint?: string
  icon: ReactNode
  shortcut?: string
  group: 'Documents' | 'Go to' | 'Actions'
  run: () => void
}

function splitCommands(): Item[] {
  const t = useTabs.getState()
  if (!t.activeId) return []
  if (!inSplit(t.split, t.activeId))
    return [{ id: 'split-open', label: tx('Split view: read another document side by side'), icon: <Columns2 />, group: 'Actions', run: () => useTabs.getState().openSplit() }]
  return [
    { id: 'split-swap', label: tx('Split view: swap sides'), icon: <ArrowLeftRight />, group: 'Actions', run: () => useTabs.getState().swapSplit() },
    { id: 'split-close', label: tx('Close split view'), icon: <Columns2 />, group: 'Actions', run: () => useTabs.getState().closeSplit() }
  ]
}

function commands(): Item[] {
  const go = (key: 'all' | 'recent' | 'favorites' | 'reading') => () => {
    useTabs.getState().showView('library')
    useLibrary.getState().setSource({ kind: 'nav', key })
  }
  const app = useApp.getState()
  const dark = app.settings.theme !== 'light'
  const keys = app.settings.shortcuts
  const items: Item[] = [
    { id: 'study-sessions', label: tx('Study sessions'), icon: <Layers />, group: 'Actions', run: () => useUi.getState().showLibraryTool('study') },
    { id: 'find-duplicates', label: tx('Duplicate finder'), icon: <FileSearch />, group: 'Actions', run: () => useUi.getState().showLibraryTool('duplicates') },
    { id: 'go-all', label: tx('All Documents'), icon: <Library />, group: 'Go to', run: go('all') },
    { id: 'go-recent', label: tx('Recently Opened'), icon: <Clock />, group: 'Go to', run: go('recent') },
    { id: 'go-fav', label: tx('Favorites'), icon: <Star />, group: 'Go to', run: go('favorites') },
    { id: 'go-reading', label: tx('Reading Now'), icon: <BookOpen />, group: 'Go to', run: go('reading') },
    { id: 'go-highlights', label: tx('Highlights'), icon: <Highlighter />, group: 'Go to', run: () => useTabs.getState().showView('highlights') },
    { id: 'go-stats', label: tx('Reading statistics'), icon: <BarChart3 />, group: 'Go to', run: () => useTabs.getState().showView('stats') },
    { id: 'go-appearance', label: tx('Appearance Studio'), hint: tx('Themes'), icon: <Palette />, group: 'Go to', run: () => useTabs.getState().showView('appearance') },
    { id: 'go-settings', label: tx('Settings'), icon: <Settings />, shortcut: shortcutLabel(keys, 'settings'), group: 'Go to', run: () => useTabs.getState().showView('settings') },
    ...splitCommands(),
    ...app.collections.map<Item>((c) => ({
      id: `col-${c.id}`,
      label: c.name,
      hint: tx('Collection'),
      icon: <Layers />,
      group: 'Go to',
      run: () => {
        useTabs.getState().showView('library')
        useLibrary.getState().setSource({ kind: 'collection', id: c.id })
      }
    })),
    ...app.tags.map<Item>((t) => ({
      id: `tag-${t.id}`,
      label: t.name,
      hint: tx('Tag'),
      icon: <Tag />,
      group: 'Go to',
      run: () => {
        useTabs.getState().showView('library')
        useLibrary.getState().setSource({ kind: 'tag', id: t.id })
      }
    })),
    { id: 'search', label: tx('Search inside documents'), icon: <FileSearch />, shortcut: shortcutLabel(keys, 'search'), group: 'Actions', run: () => useUi.getState().openSearch() },
    { id: 'getting-started', label: tx('Getting started'), icon: <BookOpen />, group: 'Actions', run: () => useUi.getState().showHelp('tutorials') },
    { id: 'add-folder', label: tx('Add folder…'), icon: <FolderPlus />, shortcut: shortcutLabel(keys, 'addFolder'), group: 'Actions', run: () => void addFolder() },
    { id: 'open-file', label: tx('Open documents…'), icon: <FilePlus2 />, shortcut: shortcutLabel(keys, 'openFiles'), group: 'Actions', run: () => void openFiles() },
    { id: 'refresh', label: tx('Refresh all folders'), icon: <RefreshCw />, group: 'Actions', run: () => void refreshAll() },
    { id: 'new-col', label: tx('New collection…'), icon: <Layers />, group: 'Actions', run: () => newCollection() },
    { id: 'new-tag', label: tx('New tag…'), icon: <Tag />, group: 'Actions', run: () => newTag() },
    {
      id: 'theme',
      label: dark ? tx('Switch to light theme') : tx('Switch to dark theme'),
      icon: dark ? <Sun /> : <Moon />,
      group: 'Actions',
      run: () => void app.updateSettings({ theme: dark ? 'light' : 'dark' })
    },
    {
      id: 'sidebar',
      label: tx('Toggle sidebar'),
      icon: <PanelLeft />,
      group: 'Actions',
      run: () => void app.updateSettings({ sidebarCollapsed: !app.settings.sidebarCollapsed })
    },
    { id: 'reopen', label: tx('Reopen closed tab'), icon: <RotateCcw />, shortcut: shortcutLabel(keys, 'reopenTab'), group: 'Actions', run: () => useTabs.getState().reopenClosed() },
    { id: 'fullscreen', label: tx('Toggle full screen'), icon: <Maximize2 />, shortcut: shortcutLabel(keys, 'fullscreen'), group: 'Actions', run: () => void toggleFullscreen() }
  ]
  return items
}

export function CommandPalette() {
  const open = useUi((s) => s.palette)
  const setOpen = useUi((s) => s.setPalette)
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay data-shelf="overlay" className="fixed inset-0 z-50 bg-black/40 animate-fade-in" />
        <D.Content
          data-shelf="palette"
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12%] z-50 flex max-h-[70vh] w-[600px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line-strong bg-elevated shadow-pop animate-pop-in outline-none"
        >
          <D.Title className="sr-only">{tx('Command palette')}</D.Title>
          {open && <PaletteBody onClose={() => setOpen(false)} />}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [docs, setDocs] = useState<DocumentRecord[]>([])
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const all = useMemo(commands, [])

  useEffect(() => {
    const query = q.trim()
    if (!query) {
      // Recently opened documents give a quick way back.
      void api('docs:query', { nav: 'recent', sort: 'opened' }).then((d) => setDocs(d.slice(0, 6)))
      return
    }
    let alive = true
    const t = setTimeout(() => {
      void api('docs:query', { nav: 'all', sort: 'opened', text: query }).then((d) => alive && setDocs(d.slice(0, 8)))
    }, 90)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [q])

  const items = useMemo(() => {
    const url = q.trim()
    if (shelfLinkToken(url)) {
      const item: Item = { id: 'open-link', label: tx('Open Shelf link'), icon: <BookOpen />, group: 'Actions', run: () => void openShelfLinks([url]) }
      return [item]
    }
    const query = q.trim().toLowerCase()
    const cmd = query ? all.filter((c) => c.label.toLowerCase().includes(query) || c.hint?.toLowerCase().includes(query)) : all.filter((c) => c.group === 'Actions').slice(0, 5)
    const docItems: Item[] = docs.map((d) => ({
      id: `doc-${d.id}`,
      label: displayName(d),
      hint: d.folderName ?? undefined,
      icon: <DocIcon type={d.type} />,
      group: 'Documents',
      run: () => openDoc(d)
    }))
    const extra: Item[] = query
      ? [{ id: 'search-q', label: tx('Search contents for “{query}”', { query: q.trim() }), icon: <Search />, group: 'Actions', run: () => useUi.getState().openSearch(q.trim()) }]
      : []
    return [...docItems, ...cmd, ...extra]
  }, [q, docs, all])

  useEffect(() => setActive(0), [q])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (it: Item): void => {
    onClose()
    it.run()
  }

  let lastGroup = ''
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
        <Search size={16} className="text-subtle" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(items.length - 1, a + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, a - 1))
            } else if (e.key === 'Enter' && items[active]) {
              e.preventDefault()
              run(items[active])
            }
          }}
          placeholder={tx('Type a command or document name…')}
          spellCheck={false}
          className="h-full flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-subtle"
        />
        <Kbd>{tx('Esc')}</Kbd>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {items.length === 0 && <p className="py-10 text-center text-[13px] text-subtle">{tx('No matching commands or documents.')}</p>}
        {items.map((it, i) => {
          const header = it.group !== lastGroup ? (lastGroup = it.group) : null
          return (
            <div key={it.id}>
              {header && <p className="px-2.5 pb-1 pt-2.5 text-2xs font-semibold uppercase tracking-wider text-subtle">{header === 'Documents' && !q.trim() ? tx('Recent documents') : tx(header)}</p>}
              <button
                data-idx={i}
                onMouseMove={() => setActive(i)}
                onClick={() => run(it)}
                className={cn('flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-left text-[13px] text-fg [&>svg]:size-4 [&>svg]:text-muted', i === active && 'bg-hover')}
              >
                {it.icon}
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                {it.hint && <span className="truncate text-xs text-subtle">{it.hint}</span>}
                {it.shortcut && <Kbd>{it.shortcut}</Kbd>}
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}
