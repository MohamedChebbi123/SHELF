import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  BookOpen,
  Clock,
  FileSearch,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  FolderTree,
  ChevronRight,
  LayoutGrid,
  ListFilter,
  List as ListIcon,
  Search,
  Settings,
  Star,
  TriangleAlert,
  X
} from 'lucide-react'
import { addFolder, openDoc, openFiles, removeDocs } from '@/lib/actions'
import { isEditableTarget, plural } from '@/lib/utils'
import { useShortcutLabel } from '@/hooks/useShortcuts'
import { saveLibraryView } from '@/lib/savedViews'
import { useApp } from '@/stores/app'
import { EMPTY_FILTERS, filterCount as countFilters, useLibrary, type Source } from '@/stores/library'
import { api } from '@/lib/api'
import { useUi } from '@/stores/ui'
import { useTabs } from '@/stores/tabs'
import { Button } from '@/components/ui/button'
import {
  Dropdown,
  DropdownCheck,
  DropdownContent,
  DropdownLabel,
  DropdownRadio,
  DropdownRadioGroup,
  DropdownSeparator,
  DropdownSub,
  DropdownTrigger
} from '@/components/ui/menu'
import { EmptyState, Kbd, Segmented, Tip } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { GridView } from './GridView'
import { ListView } from './ListView'
import { BulkBar } from './BulkBar'
import { DOC_TYPES, DOC_TYPE_LABEL, DOC_TYPE_TITLE, SORT_KEYS, SORT_LABELS, type FolderOtherFiles, type LibraryFacets, type SortKey } from '@shared/types'
import { getLocale, t as tx } from '@shared/i18n'

const SORTS: Array<{ key: SortKey; label: string }> = SORT_KEYS.map((key) => ({ key, label: SORT_LABELS[key] }))

/** "fr" → "French" in the interface language (the code itself if unknown). */
function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames([getLocale()], { type: 'language' }).of(code)
    return name && name.toLowerCase() !== code ? name.charAt(0).toLocaleUpperCase() + name.slice(1) : code
  } catch {
    return code
  }
}

const decadeLabel = (d: number): string => `${d}–${d + 9}`

function useSourceMeta(source: Source): { title: string; subtitle?: string } {
  const folders = useApp((s) => s.folders)
  const collections = useApp((s) => s.collections)
  const tags = useApp((s) => s.tags)
  switch (source.kind) {
    case 'nav':
      return {
        all: { title: tx('All Documents') },
        recent: { title: tx('Recently Opened') },
        favorites: { title: tx('Favorites') },
        reading: { title: tx('Reading Now'), subtitle: tx('Documents you started and have not finished') },
        missing: { title: tx('Unavailable'), subtitle: tx('Files that were moved or deleted outside Shelf') }
      }[source.key]
    case 'type':
      return { title: tx(DOC_TYPE_TITLE[source.type]) }
    case 'collection':
      return { title: collections.find((c) => c.id === source.id)?.name ?? tx('Collection'), subtitle: tx('Collection') }
    case 'tag':
      return { title: tags.find((t) => t.id === source.id)?.name ?? tx('Tag'), subtitle: tx('Tag') }
    case 'folder': {
      const f = folders.find((x) => x.id === source.id)
      const title = source.dir ? source.dir.split('/').pop()! : f?.name ?? tx('Folder')
      const subtitle = f ? (source.dir ? `${f.path}\\${source.dir.replaceAll('/', '\\')}` : f.path) : undefined
      return { title, subtitle }
    }
  }
}

export function LibraryView() {
  const source = useLibrary((s) => s.source)
  const docs = useLibrary((s) => s.docs)
  const subfolders = useLibrary((s) => s.subfolders)
  const flat = useLibrary((s) => s.flat)
  const loaded = useLibrary((s) => s.loaded)
  const view = useLibrary((s) => s.view)
  const text = useLibrary((s) => s.text)
  const filters = useLibrary((s) => s.filters)
  const selection = useLibrary((s) => s.selection)
  const folders = useApp((s) => s.folders)
  const scan = useApp((s) => s.scan)
  const savedViewId = useLibrary((s) => s.savedViewId)
  const savedView = useApp((s) => s.settings.savedViews.find((view) => view.id === savedViewId))
  const openShortcut = useShortcutLabel('openFiles')
  const folderShortcut = useShortcutLabel('addFolder')
  const searchShortcut = useShortcutLabel('find')
  const meta = useSourceMeta(source)
  const [draft, setDraft] = useState(text)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => setDraft(text), [text])
  useEffect(() => {
    const t = setTimeout(() => {
      if (draft !== useLibrary.getState().text) useLibrary.getState().setText(draft)
    }, 160)
    return () => clearTimeout(t)
  }, [draft])

  // Library-level keys: Enter opens, Delete removes, Escape clears selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isEditableTarget(e.target) || document.querySelector('[role="dialog"],[role="menu"]')) return
      const lib = useLibrary.getState()
      if (e.key === 'Escape' && lib.selection.size) {
        lib.clearSelection()
      } else if (e.key === 'Delete' && lib.selection.size) {
        removeDocs([...lib.selection])
      } else if (e.key === 'Enter' && lib.selection.size) {
        const sel = lib.docs.filter((d) => lib.selection.has(d.id))
        sel.forEach((d, i) => openDoc(d, { background: i < sel.length - 1 }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const nav = source.kind === 'nav' ? source.key : null
  const filterCount = countFilters(filters)
  const empty = loaded && docs.length === 0 && subfolders.length === 0
  const noLibrary = folders.length === 0 && empty && !text && filterCount === 0 && nav === 'all'

  const countLabel = useMemo(() => {
    if (!loaded) return tx('Loading…')
    const n = plural(docs.length, 'document')
    if (text || filterCount) return tx('{count} matching', { count: n })
    if (!subfolders.length) return n
    const inside = subfolders.reduce((sum, f) => sum + f.docCount, 0) + docs.length
    return docs.length
      ? tx('{folders} · {docs} here · {total} in total', { folders: plural(subfolders.length, 'folder'), docs: n, total: inside.toLocaleString(getLocale()) })
      : tx('{folders} · {docs} inside', { folders: plural(subfolders.length, 'folder'), docs: plural(inside, 'document') })
  }, [loaded, docs.length, text, filterCount, subfolders])

  return (
    <div className="flex h-full flex-col bg-bg">
      <div data-shelf="page-header" className="shrink-0 px-6 pb-3 pt-5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            {source.kind === 'folder' && <Breadcrumb folderId={source.id} dir={source.dir} />}
            <h1 data-shelf="page-title" className="truncate font-display text-[22px] font-semibold tracking-tight text-fg">{savedView?.name ?? meta.title}</h1>
            <p className="mt-0.5 truncate text-[12.5px] text-muted" title={meta.subtitle}>
              {countLabel}
              {meta.subtitle && <span className="text-subtle"> · {meta.subtitle}</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <Tip label={tx('Open documents')} shortcut={openShortcut}>
              <Button data-tour="open" variant="ghost" size="md" onClick={() => void openFiles()}>
                <FilePlus2 size={15} /> {tx('Open')}
              </Button>
            </Tip>
            <Tip label={tx('Add a folder to your library')} shortcut={folderShortcut}>
              <Button data-tour="add-folder" variant="primary" onClick={() => void addFolder()}>
                <FolderPlus size={15} /> {tx('Add Folder')}
              </Button>
            </Tip>
          </div>
        </div>

        {!noLibrary && (
          <div data-shelf="toolbar" className="@container/toolbar mt-4 flex flex-wrap items-center gap-2">
            {/* Below ~760 px the toolbar switches to icon buttons (labels stay available to screen readers and in tooltips). */}
            <div className="relative w-72 max-w-[40%] @max-[760px]/toolbar:w-auto @max-[760px]/toolbar:max-w-none @max-[760px]/toolbar:min-w-[150px] @max-[760px]/toolbar:flex-1">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-subtle" />
              <input
                data-tour="name-filter"
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setDraft('')
                  if (e.key === 'Enter' && draft.trim()) useUi.getState().openSearch(draft)
                }}
                placeholder={tx('Filter by name…')}
                spellCheck={false}
                className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-8 text-[13px] text-fg outline-none placeholder:text-subtle focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
              />
              {draft && (
                <button onClick={() => setDraft('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle hover:text-fg" aria-label={tx('Clear')}>
                  <X size={14} />
                </button>
              )}
            </div>
            <Tip label={tx('Search inside documents')} shortcut={searchShortcut}>
              <Button data-tour="content-search" variant="ghost" aria-label={tx('Search contents')} onClick={() => useUi.getState().openSearch(draft)}>
                <FileSearch size={15} /> <span className="@max-[760px]/toolbar:sr-only">{tx('Search contents')}</span>
              </Button>
            </Tip>
            <div className="flex-1 @max-[760px]/toolbar:hidden" />
            {source.kind === 'folder' && (
              <Tip label={flat ? tx('Browse folder by folder') : tx('Show every document, including all subfolders')}>
                <Button data-tour="subfolders" variant="ghost" active={flat} aria-label={flat ? tx('All subfolders') : tx('Folders')} onClick={() => useLibrary.getState().setFlat(!flat)}>
                  <FolderTree size={15} /> <span className="@max-[760px]/toolbar:sr-only">{flat ? tx('All subfolders') : tx('Folders')}</span>
                </Button>
              </Tip>
            )}
            <FilterMenu count={filterCount} />
            <Button data-tour="save-view" size="sm" onClick={() => saveLibraryView(draft, savedView)}>{savedView ? tx('Update saved view') : tx('Save library view')}</Button>
            <SortMenu />
            <Segmented
              value={view}
              onChange={(v) => {
                useLibrary.getState().setView(v)
                void useApp.getState().updateSettings({ defaultView: v })
              }}
              options={[
                { value: 'grid', label: <LayoutGrid />, title: tx('Grid view') },
                { value: 'list', label: <ListIcon />, title: tx('List view') }
              ]}
            />
          </div>
        )}
        {filterCount > 0 && <FilterChips />}
      </div>

      {selection.size > 0 && <BulkBar />}

      <div data-tour="library-items" className="relative min-h-0 flex-1">
        {!loaded ? (
          <LoadingGrid />
        ) : noLibrary ? (
          <Welcome />
        ) : empty ? (
          <EmptyFor
            nav={nav}
            folder={source.kind === 'folder' ? { id: source.id, dir: source.dir ?? '' } : null}
            filtered={Boolean(text || filterCount)}
            scanning={scan.phase !== 'idle'}
          />
        ) : view === 'grid' ? (
          <GridView docs={docs} nav={nav} folders={subfolders} />
        ) : (
          <ListView docs={docs} folders={subfolders} />
        )}
      </div>
    </div>
  )
}

function SortMenu() {
  const sort = useLibrary((s) => s.sort)
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" data-tour="sort" size="md" aria-label={tx('Sort: {order}', { order: tx(SORTS.find((s) => s.key === sort)?.label ?? '') })} title={tx('Sort')}>
          <ArrowDownUp size={15} /> <span className="@max-[760px]/toolbar:sr-only">{tx(SORTS.find((s) => s.key === sort)?.label ?? '')}</span>
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end">
        <DropdownLabel>{tx('Sort by')}</DropdownLabel>
        <DropdownRadioGroup
          value={sort}
          onValueChange={(v) => {
            useLibrary.getState().setSort(v as SortKey)
            void useApp.getState().updateSettings({ defaultSort: v as SortKey })
          }}
        >
          {SORTS.map((s) => (
            <DropdownRadio key={s.key} value={s.key}>
              {tx(s.label)}
            </DropdownRadio>
          ))}
        </DropdownRadioGroup>
      </DropdownContent>
    </Dropdown>
  )
}

function FilterMenu({ count }: { count: number }) {
  const filters = useLibrary((s) => s.filters)
  const setFilters = useLibrary((s) => s.setFilters)
  const tags = useApp((s) => s.tags)
  const folders = useApp((s) => s.folders)
  const collections = useApp((s) => s.collections)
  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const [facets, setFacets] = useState<LibraryFacets | null>(null)
  return (
    <Dropdown
      onOpenChange={(open) => {
        if (open) void api('docs:facets').then(setFacets, () => setFacets(null))
      }}
    >
      <DropdownTrigger asChild>
        <Button variant="ghost" data-tour="filter" size="md" active={count > 0} aria-label={count > 0 ? tx('Filter ({count} active)', { count }) : tx('Filter')} title={tx('Filter')}>
          <ListFilter size={15} /> <span className="@max-[760px]/toolbar:sr-only">{tx('Filter')}</span>
          {count > 0 && <span className="rounded bg-accent px-1 text-2xs font-semibold text-accent-fg">{count}</span>}
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end" className="w-60">
        <DropdownLabel>{tx('File type')}</DropdownLabel>
        {DOC_TYPES.map((t) => (
          <DropdownCheck key={t} checked={filters.types.includes(t)} onCheckedChange={() => setFilters({ types: toggle(filters.types, t) })}>
            <span className="inline-flex items-center gap-2">
              <DocIcon type={t} size={14} /> {tx(DOC_TYPE_LABEL[t])}
            </span>
          </DropdownCheck>
        ))}
        <DropdownSeparator />
        <DropdownCheck checked={filters.favoritesOnly} onCheckedChange={(v) => setFilters({ favoritesOnly: Boolean(v) })}>
          {tx('Favorites only')}
        </DropdownCheck>
        <DropdownCheck checked={filters.unsearchableOnly} onCheckedChange={(v) => setFilters({ unsearchableOnly: Boolean(v) })}>
          <span title={tx('Scanned without OCR, unreadable, or not indexed yet')}>{tx('Not searchable')}</span>
        </DropdownCheck>
        {facets && (facets.authors.length > 0 || facets.languages.length > 0 || facets.decades.length > 0) && <DropdownSeparator />}
        {facets && facets.authors.length > 0 && (
          <DropdownSub label={filters.author ? `${tx('Author')}: ${filters.author}` : tx('Author')}>
            {facets.authors.map((a) => (
              <DropdownCheck
                key={a.value}
                checked={filters.author?.toLowerCase() === a.value.toLowerCase()}
                onCheckedChange={(v) => setFilters({ author: v ? a.value : null })}
              >
                <span className="flex w-full max-w-[320px] justify-between gap-3">
                  <span className="truncate">{a.value}</span>
                  <span className="text-subtle">{a.count}</span>
                </span>
              </DropdownCheck>
            ))}
          </DropdownSub>
        )}
        {facets && facets.languages.length > 0 && (
          <DropdownSub label={filters.language ? `${tx('Language')}: ${languageLabel(filters.language)}` : tx('Language')}>
            {facets.languages.map((l) => (
              <DropdownCheck key={l.value} checked={filters.language === l.value} onCheckedChange={(v) => setFilters({ language: v ? l.value : null })}>
                <span className="flex w-full justify-between gap-3">
                  <span className="truncate">{languageLabel(l.value)}</span>
                  <span className="text-subtle">{l.count}</span>
                </span>
              </DropdownCheck>
            ))}
          </DropdownSub>
        )}
        {facets && facets.decades.length > 0 && (
          <DropdownSub label={filters.decade !== null ? `${tx('Year')}: ${decadeLabel(filters.decade)}` : tx('Year')}>
            {facets.decades.map((d) => (
              <DropdownCheck key={d.value} checked={filters.decade === d.value} onCheckedChange={(v) => setFilters({ decade: v ? d.value : null })}>
                <span className="flex w-full justify-between gap-3">
                  <span>{decadeLabel(d.value)}</span>
                  <span className="text-subtle">{d.count}</span>
                </span>
              </DropdownCheck>
            ))}
          </DropdownSub>
        )}
        {tags.length > 0 && (
          <>
            <DropdownSeparator />
            <DropdownLabel>{tx('Tags (all selected)')}</DropdownLabel>
            {tags.map((t) => (
              <DropdownCheck key={t.id} checked={filters.tagIds.includes(t.id)} onCheckedChange={() => setFilters({ tagIds: toggle(filters.tagIds, t.id) })}>
                <span className="mr-2 inline-block size-2 rounded-full" style={{ background: t.color ?? 'var(--fg-subtle)' }} />
                {t.name}
              </DropdownCheck>
            ))}
          </>
        )}
        {folders.length > 1 && (
          <>
            <DropdownSeparator />
            <DropdownLabel>{tx('Folder')}</DropdownLabel>
            {folders.map((f) => (
              <DropdownCheck
                key={f.id}
                checked={filters.folderId === f.id}
                onCheckedChange={(v) => setFilters({ folderId: v ? f.id : null })}
              >
                {f.name}
              </DropdownCheck>
            ))}
          </>
        )}
        {collections.length > 0 && (
          <>
            <DropdownSeparator />
            <DropdownLabel>{tx('Collection')}</DropdownLabel>
            {collections.map((c) => (
              <DropdownCheck
                key={c.id}
                checked={filters.collectionId === c.id}
                onCheckedChange={(v) => setFilters({ collectionId: v ? c.id : null })}
              >
                {c.name}
              </DropdownCheck>
            ))}
          </>
        )}
      </DropdownContent>
    </Dropdown>
  )
}

function FilterChips() {
  const filters = useLibrary((s) => s.filters)
  const setFilters = useLibrary((s) => s.setFilters)
  const tags = useApp((s) => s.tags)
  const folders = useApp((s) => s.folders)
  const collections = useApp((s) => s.collections)
  const chip = (key: string, label: React.ReactNode, onRemove: () => void) => (
    <span key={key} className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface pl-2.5 pr-1 text-xs text-muted">
      {label}
      <button onClick={onRemove} className="flex size-4 items-center justify-center rounded-full hover:bg-hover hover:text-fg" aria-label={tx('Remove filter')}>
        <X size={11} />
      </button>
    </span>
  )
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {filters.types.map((t) => chip(`t${t}`, tx(DOC_TYPE_LABEL[t]), () => setFilters({ types: filters.types.filter((x) => x !== t) })))}
      {filters.favoritesOnly && chip('fav', tx('Favorites'), () => setFilters({ favoritesOnly: false }))}
      {filters.unsearchableOnly && chip('unsearchable', tx('Not searchable'), () => setFilters({ unsearchableOnly: false }))}
      {filters.tagIds.map((id) => {
        const t = tags.find((x) => x.id === id)
        return chip(
          `g${id}`,
          <>
            <span className="size-1.5 rounded-full" style={{ background: t?.color ?? 'var(--fg-subtle)' }} />
            {t?.name ?? tx('Tag')}
          </>,
          () => setFilters({ tagIds: filters.tagIds.filter((x) => x !== id) })
        )
      })}
      {filters.folderId !== null && chip('f', folders.find((f) => f.id === filters.folderId)?.name ?? tx('Folder'), () => setFilters({ folderId: null }))}
      {filters.author !== null && chip('author', filters.author, () => setFilters({ author: null }))}
      {filters.language !== null && chip('lang', languageLabel(filters.language), () => setFilters({ language: null }))}
      {filters.decade !== null && chip('decade', decadeLabel(filters.decade), () => setFilters({ decade: null }))}
      {filters.collectionId && chip('c', collections.find((c) => c.id === filters.collectionId)?.name ?? tx('Collection'), () => setFilters({ collectionId: null }))}
      <button onClick={() => useLibrary.getState().setFilters(EMPTY_FILTERS)} className="ml-1 text-xs text-subtle hover:text-fg">
        {tx('Clear all')}
      </button>
    </div>
  )
}

function LoadingGrid() {
  return (
    <div className="grid gap-5 px-6 pt-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(164px, 1fr))' }}>
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="skeleton aspect-[1/1.3] rounded-md" />
          <div className="skeleton mt-2.5 h-3 w-4/5 rounded" />
          <div className="skeleton mt-1.5 h-2.5 w-1/2 rounded" />
        </div>
      ))}
    </div>
  )
}

function Welcome() {
  return (
    <EmptyState
      icon={<FolderPlus />}
      title={tx('Bring your documents to Shelf')}
      action={
        <>
          <Button variant="primary" onClick={() => void addFolder()}>
            <FolderPlus size={15} /> {tx('Add a folder')}
          </Button>
          <Button onClick={() => void openFiles()}>
            <FilePlus2 size={15} /> {tx('Open files')}
          </Button>
        </>
      }
    >
      {tx('Add a folder and Shelf will find every document inside it that it can read — PDF, EPUB, Word, OpenDocument, text and more — including subfolders. Your files stay exactly where they are. You can also drop folders anywhere in this window.')}
      <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-subtle">
        <Kbd>{tx('Ctrl Shift O')}</Kbd> {tx('add folder')} · <Kbd>{tx('Ctrl O')}</Kbd> {tx('open file')}
      </div>
    </EmptyState>
  )
}

/** An empty library folder: says what the folder holds instead, so it does not look like Shelf missed something. */
function FolderEmpty({ id, dir }: { id: number; dir: string }) {
  const [info, setInfo] = useState<FolderOtherFiles | null>(null)
  useEffect(() => {
    let live = true
    setInfo(null)
    api('folders:otherFiles', id, dir).then(
      (r) => live && setInfo(r),
      () => live && setInfo({ other: 0, extensions: [], optional: 0, partial: false })
    )
    return () => {
      live = false
    }
  }, [id, dir])
  if (!info) return <EmptyState icon={<FileSearch />} title={tx('No documents here')} />
  const openLibrarySettings = (): void => {
    useTabs.getState().showView('settings')
    setTimeout(() => document.getElementById('settings-Library')?.scrollIntoView({ behavior: 'smooth' }), 150)
  }
  const nothing = !info.other && !info.optional
  return (
    <EmptyState
      icon={nothing ? <FolderOpen /> : <FileSearch />}
      title={nothing ? tx('This folder is empty') : tx('No documents here')}
      action={
        info.optional > 0 ? (
          <Button onClick={openLibrarySettings}>
            <Settings size={14} /> {tx('Library settings')}
          </Button>
        ) : undefined
      }
    >
      {nothing && tx('There are no files in this folder.')}
      {info.other > 0 && (
        <p>
          {tx('Shelf found no documents it can open here, only {count} of other kinds ({extensions}).', {
            count: plural(info.other, 'file'),
            extensions: info.extensions.join(', ') || '—'
          })}{' '}
          {tx('Shelf opens PDF, EPUB, Kindle, Word, OpenDocument, RTF, Markdown and text files, spreadsheets, slides, pictures and comics.')}
        </p>
      )}
      {info.optional > 0 && (
        <p className={info.other > 0 ? 'mt-2' : undefined}>
          {tx('{count} here are pictures, web pages or CSV files, which folder scans skip until you turn them on in Settings → Library.', {
            count: plural(info.optional, 'file')
          })}
        </p>
      )}
      {info.partial && <p className="mt-2">{tx('This folder is very large: only part of it was looked at.')}</p>}
    </EmptyState>
  )
}

function EmptyFor({
  nav,
  folder,
  filtered,
  scanning
}: {
  nav: string | null
  folder: { id: number; dir: string } | null
  filtered: boolean
  scanning: boolean
}) {
  if (filtered)
    return (
      <EmptyState
        icon={<Search />}
        title={tx('No documents match')}
        action={
          <Button
            onClick={() => {
              useLibrary.getState().setText('')
              useLibrary.getState().clearFilters()
            }}
          >
            {tx('Clear filters')}
          </Button>
        }
      >
        {tx('Try a different name, or search inside documents with')} <Kbd>{tx('Ctrl F')}</Kbd>.
      </EmptyState>
    )
  if (nav === 'favorites')
    return (
      <EmptyState icon={<Star />} title={tx('No favorites yet')}>
        {tx('Star documents from the library or reader to keep them close.')} (<Kbd>{tx('Ctrl B')}</Kbd>)
      </EmptyState>
    )
  if (nav === 'recent')
    return (
      <EmptyState icon={<Clock />} title={tx('Nothing opened yet')}>
        {tx('Documents you open will show up here.')}
      </EmptyState>
    )
  if (nav === 'reading')
    return (
      <EmptyState icon={<BookOpen />} title={tx('Nothing in progress')}>
        {tx('Start reading a document and Shelf will remember where you stopped.')}
      </EmptyState>
    )
  if (nav === 'missing')
    return (
      <EmptyState icon={<TriangleAlert />} title={tx('Everything is available')}>
        {tx('No documents are missing.')}
      </EmptyState>
    )
  if (folder && !scanning) return <FolderEmpty id={folder.id} dir={folder.dir} />
  return (
    <EmptyState icon={<FileSearch />} title={scanning ? tx('Looking for documents…') : tx('No documents here')}>
      {scanning ? tx('Shelf is scanning your folders. Documents appear as they are found.') : tx('Drag documents onto a collection or tag in the sidebar to add them here.')}
    </EmptyState>
  )
}


/** Clickable path from the library folder down to the current subfolder. */
function Breadcrumb({ folderId, dir }: { folderId: number; dir: string | null }) {
  const folder = useApp((s) => s.folders.find((f) => f.id === folderId))
  if (!folder || !dir) return null
  const parts = dir.split('/')
  const go = (d: string | null): void => useLibrary.getState().setSource({ kind: 'folder', id: folderId, dir: d })
  return (
    <nav aria-label={tx('Folder path')} className="mb-1 flex min-w-0 flex-wrap items-center gap-0.5 text-xs text-muted">
      <button onClick={() => go(null)} className="rounded px-1 py-0.5 hover:bg-hover hover:text-fg">
        {folder.name}
      </button>
      {parts.slice(0, -1).map((p, i) => (
        <span key={i} className="flex items-center gap-0.5">
          <ChevronRight size={12} className="text-subtle" />
          <button onClick={() => go(parts.slice(0, i + 1).join('/'))} className="rounded px-1 py-0.5 hover:bg-hover hover:text-fg">
            {p}
          </button>
        </span>
      ))}
      <ChevronRight size={12} className="text-subtle" />
    </nav>
  )
}
