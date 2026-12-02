import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  BookOpen,
  Clock,
  FileSearch,
  FilePlus2,
  FolderPlus,
  FolderTree,
  ChevronRight,
  LayoutGrid,
  ListFilter,
  List as ListIcon,
  Search,
  Star,
  TriangleAlert,
  X
} from 'lucide-react'
import { addFolder, openDoc, openFiles, removeDocs } from '@/lib/actions'
import { isEditableTarget, plural } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { EMPTY_FILTERS, useLibrary, type Source } from '@/stores/library'
import { useUi } from '@/stores/ui'
import { Button } from '@/components/ui/button'
import {
  Dropdown,
  DropdownCheck,
  DropdownContent,
  DropdownLabel,
  DropdownRadio,
  DropdownRadioGroup,
  DropdownSeparator,
  DropdownTrigger
} from '@/components/ui/menu'
import { EmptyState, Kbd, Segmented, Tip } from '@/components/ui/misc'
import { DocIcon } from '@/components/shared/DocIcon'
import { GridView } from './GridView'
import { ListView } from './ListView'
import { BulkBar } from './BulkBar'
import { DOC_TYPES, DOC_TYPE_LABEL, type SortKey } from '@shared/types'

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'name-asc', label: 'Name (A–Z)' },
  { key: 'name-desc', label: 'Name (Z–A)' },
  { key: 'added', label: 'Recently added' },
  { key: 'opened', label: 'Recently opened' },
  { key: 'modified', label: 'Date modified' },
  { key: 'size', label: 'File size' }
]

function useSourceMeta(source: Source): { title: string; subtitle?: string } {
  const folders = useApp((s) => s.folders)
  const collections = useApp((s) => s.collections)
  const tags = useApp((s) => s.tags)
  switch (source.kind) {
    case 'nav':
      return {
        all: { title: 'All Documents' },
        recent: { title: 'Recently Opened' },
        favorites: { title: 'Favorites' },
        reading: { title: 'Reading Now', subtitle: 'Documents you started and have not finished' },
        missing: { title: 'Unavailable', subtitle: 'Files that were moved or deleted outside Shelf' }
      }[source.key]
    case 'type':
      return { title: { pdf: 'PDFs', epub: 'EPUB Books', docx: 'Word Documents', txt: 'Text Files', md: 'Markdown' }[source.type] }
    case 'collection':
      return { title: collections.find((c) => c.id === source.id)?.name ?? 'Collection', subtitle: 'Collection' }
    case 'tag':
      return { title: tags.find((t) => t.id === source.id)?.name ?? 'Tag', subtitle: 'Tag' }
    case 'folder': {
      const f = folders.find((x) => x.id === source.id)
      const title = source.dir ? source.dir.split('/').pop()! : f?.name ?? 'Folder'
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
  const filterCount =
    filters.types.length + filters.tagIds.length + (filters.favoritesOnly ? 1 : 0) + (filters.folderId !== null ? 1 : 0) + (filters.collectionId ? 1 : 0)
  const empty = loaded && docs.length === 0 && subfolders.length === 0
  const noLibrary = folders.length === 0 && empty && !text && filterCount === 0 && nav === 'all'

  const countLabel = useMemo(() => {
    if (!loaded) return 'Loading…'
    const n = plural(docs.length, 'document')
    if (text || filterCount) return `${n} matching`
    if (!subfolders.length) return n
    const inside = subfolders.reduce((sum, f) => sum + f.docCount, 0) + docs.length
    return docs.length
      ? `${plural(subfolders.length, 'folder')} · ${n} here · ${inside.toLocaleString()} in total`
      : `${plural(subfolders.length, 'folder')} · ${plural(inside, 'document')} inside`
  }, [loaded, docs.length, text, filterCount, subfolders.length])

  return (
    <div className="flex h-full flex-col bg-bg">
      <div data-shelf="page-header" className="shrink-0 px-6 pb-3 pt-5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            {source.kind === 'folder' && <Breadcrumb folderId={source.id} dir={source.dir} />}
            <h1 data-shelf="page-title" className="truncate font-display text-[22px] font-semibold tracking-tight text-fg">{meta.title}</h1>
            <p className="mt-0.5 truncate text-[12.5px] text-muted" title={meta.subtitle}>
              {countLabel}
              {meta.subtitle && <span className="text-subtle"> · {meta.subtitle}</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <Tip label="Open documents" shortcut="Ctrl+O">
              <Button variant="ghost" size="md" onClick={() => void openFiles()}>
                <FilePlus2 size={15} /> Open
              </Button>
            </Tip>
            <Tip label="Add a folder to your library" shortcut="Ctrl+Shift+O">
              <Button variant="primary" onClick={() => void addFolder()}>
                <FolderPlus size={15} /> Add Folder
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
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setDraft('')
                  if (e.key === 'Enter' && draft.trim()) useUi.getState().openSearch(draft)
                }}
                placeholder="Filter by name…"
                spellCheck={false}
                className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-8 text-[13px] text-fg outline-none placeholder:text-subtle focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
              />
              {draft && (
                <button onClick={() => setDraft('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-subtle hover:text-fg" aria-label="Clear">
                  <X size={14} />
                </button>
              )}
            </div>
            <Tip label="Search inside documents" shortcut="Ctrl+F">
              <Button variant="ghost" aria-label="Search contents" onClick={() => useUi.getState().openSearch(draft)}>
                <FileSearch size={15} /> <span className="@max-[760px]/toolbar:sr-only">Search contents</span>
              </Button>
            </Tip>
            <div className="flex-1 @max-[760px]/toolbar:hidden" />
            {source.kind === 'folder' && (
              <Tip label={flat ? 'Browse folder by folder' : 'Show every document, including all subfolders'}>
                <Button variant="ghost" active={flat} aria-label={flat ? 'All subfolders' : 'Folders'} onClick={() => useLibrary.getState().setFlat(!flat)}>
                  <FolderTree size={15} /> <span className="@max-[760px]/toolbar:sr-only">{flat ? 'All subfolders' : 'Folders'}</span>
                </Button>
              </Tip>
            )}
            <FilterMenu count={filterCount} />
            <SortMenu />
            <Segmented
              value={view}
              onChange={(v) => {
                useLibrary.getState().setView(v)
                void useApp.getState().updateSettings({ defaultView: v })
              }}
              options={[
                { value: 'grid', label: <LayoutGrid />, title: 'Grid view' },
                { value: 'list', label: <ListIcon />, title: 'List view' }
              ]}
            />
          </div>
        )}
        {filterCount > 0 && <FilterChips />}
      </div>

      {selection.size > 0 && <BulkBar />}

      <div className="relative min-h-0 flex-1">
        {!loaded ? (
          <LoadingGrid />
        ) : noLibrary ? (
          <Welcome />
        ) : empty ? (
          <EmptyFor nav={nav} filtered={Boolean(text || filterCount)} scanning={scan.phase !== 'idle'} />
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
        <Button variant="ghost" size="md" aria-label={`Sort: ${SORTS.find((s) => s.key === sort)?.label ?? ''}`} title="Sort">
          <ArrowDownUp size={15} /> <span className="@max-[760px]/toolbar:sr-only">{SORTS.find((s) => s.key === sort)?.label}</span>
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end">
        <DropdownLabel>Sort by</DropdownLabel>
        <DropdownRadioGroup
          value={sort}
          onValueChange={(v) => {
            useLibrary.getState().setSort(v as SortKey)
            void useApp.getState().updateSettings({ defaultSort: v as SortKey })
          }}
        >
          {SORTS.map((s) => (
            <DropdownRadio key={s.key} value={s.key}>
              {s.label}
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
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="md" active={count > 0} aria-label={count > 0 ? `Filter (${count} active)` : 'Filter'} title="Filter">
          <ListFilter size={15} /> <span className="@max-[760px]/toolbar:sr-only">Filter</span>
          {count > 0 && <span className="rounded bg-accent px-1 text-2xs font-semibold text-accent-fg">{count}</span>}
        </Button>
      </DropdownTrigger>
      <DropdownContent align="end" className="w-60">
        <DropdownLabel>File type</DropdownLabel>
        {DOC_TYPES.map((t) => (
          <DropdownCheck key={t} checked={filters.types.includes(t)} onCheckedChange={() => setFilters({ types: toggle(filters.types, t) })}>
            <span className="inline-flex items-center gap-2">
              <DocIcon type={t} size={14} /> {DOC_TYPE_LABEL[t]}
            </span>
          </DropdownCheck>
        ))}
        <DropdownSeparator />
        <DropdownCheck checked={filters.favoritesOnly} onCheckedChange={(v) => setFilters({ favoritesOnly: Boolean(v) })}>
          Favorites only
        </DropdownCheck>
        {tags.length > 0 && (
          <>
            <DropdownSeparator />
            <DropdownLabel>Tags (all selected)</DropdownLabel>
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
            <DropdownLabel>Folder</DropdownLabel>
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
            <DropdownLabel>Collection</DropdownLabel>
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
      <button onClick={onRemove} className="flex size-4 items-center justify-center rounded-full hover:bg-hover hover:text-fg" aria-label="Remove filter">
        <X size={11} />
      </button>
    </span>
  )
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      {filters.types.map((t) => chip(`t${t}`, DOC_TYPE_LABEL[t], () => setFilters({ types: filters.types.filter((x) => x !== t) })))}
      {filters.favoritesOnly && chip('fav', 'Favorites', () => setFilters({ favoritesOnly: false }))}
      {filters.tagIds.map((id) => {
        const t = tags.find((x) => x.id === id)
        return chip(
          `g${id}`,
          <>
            <span className="size-1.5 rounded-full" style={{ background: t?.color ?? 'var(--fg-subtle)' }} />
            {t?.name ?? 'Tag'}
          </>,
          () => setFilters({ tagIds: filters.tagIds.filter((x) => x !== id) })
        )
      })}
      {filters.folderId !== null && chip('f', folders.find((f) => f.id === filters.folderId)?.name ?? 'Folder', () => setFilters({ folderId: null }))}
      {filters.collectionId && chip('c', collections.find((c) => c.id === filters.collectionId)?.name ?? 'Collection', () => setFilters({ collectionId: null }))}
      <button onClick={() => useLibrary.getState().setFilters(EMPTY_FILTERS)} className="ml-1 text-xs text-subtle hover:text-fg">
        Clear all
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
      title="Bring your documents to Shelf"
      action={
        <>
          <Button variant="primary" onClick={() => void addFolder()}>
            <FolderPlus size={15} /> Add a folder
          </Button>
          <Button onClick={() => void openFiles()}>
            <FilePlus2 size={15} /> Open files
          </Button>
        </>
      }
    >
      Add a folder and Shelf will find every PDF, EPUB, Word, text and Markdown file inside it — including subfolders. Your files stay exactly
      where they are. You can also drop folders anywhere in this window.
      <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-subtle">
        <Kbd>Ctrl Shift O</Kbd> add folder · <Kbd>Ctrl O</Kbd> open file
      </div>
    </EmptyState>
  )
}

function EmptyFor({ nav, filtered, scanning }: { nav: string | null; filtered: boolean; scanning: boolean }) {
  if (filtered)
    return (
      <EmptyState
        icon={<Search />}
        title="No documents match"
        action={
          <Button
            onClick={() => {
              useLibrary.getState().setText('')
              useLibrary.getState().clearFilters()
            }}
          >
            Clear filters
          </Button>
        }
      >
        Try a different name, or search inside documents with <Kbd>Ctrl F</Kbd>.
      </EmptyState>
    )
  if (nav === 'favorites')
    return (
      <EmptyState icon={<Star />} title="No favorites yet">
        Star documents from the library or reader (<Kbd>Ctrl B</Kbd>) to keep them close.
      </EmptyState>
    )
  if (nav === 'recent')
    return (
      <EmptyState icon={<Clock />} title="Nothing opened yet">
        Documents you open will show up here.
      </EmptyState>
    )
  if (nav === 'reading')
    return (
      <EmptyState icon={<BookOpen />} title="Nothing in progress">
        Start reading a document and Shelf will remember where you stopped.
      </EmptyState>
    )
  if (nav === 'missing')
    return (
      <EmptyState icon={<TriangleAlert />} title="Everything is available">
        No documents are missing.
      </EmptyState>
    )
  return (
    <EmptyState icon={<FileSearch />} title={scanning ? 'Looking for documents…' : 'No documents here'}>
      {scanning ? 'Shelf is scanning your folders. Documents appear as they are found.' : 'Drag documents onto a collection or tag in the sidebar to add them here.'}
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
    <nav aria-label="Folder path" className="mb-1 flex min-w-0 flex-wrap items-center gap-0.5 text-xs text-muted">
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
