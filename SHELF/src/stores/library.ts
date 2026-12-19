import { create } from 'zustand'
import { api, errorMessage } from '@/lib/api'
import { toast } from './ui'
import type { DocType, DocumentQuery, DocumentRecord, NavKey, SortKey, ViewMode, SubfolderEntry, SavedLibraryView } from '@shared/types'
import { t as tx } from '@shared/i18n'

export type Source =
  | { kind: 'nav'; key: NavKey }
  | { kind: 'type'; type: DocType }
  | { kind: 'collection'; id: number }
  | { kind: 'folder'; id: number; dir: string | null }
  | { kind: 'tag'; id: number }

export interface Filters {
  types: DocType[]
  favoritesOnly: boolean
  /** Only documents whose content search cannot find (no text, unreadable, not indexed yet). */
  unsearchableOnly: boolean
  tagIds: number[]
  folderId: number | null
  collectionId: number | null
  author: string | null
  /** Primary language code, e.g. "fr". */
  language: string | null
  /** First year of a decade (1860 = 1860–1869). */
  decade: number | null
}

export const EMPTY_FILTERS: Filters = {
  types: [],
  favoritesOnly: false,
  unsearchableOnly: false,
  tagIds: [],
  folderId: null,
  collectionId: null,
  author: null,
  language: null,
  decade: null
}

/** Number of active filters (one per chip). */
export const filterCount = (f: Filters): number =>
  f.types.length +
  f.tagIds.length +
  [f.favoritesOnly, f.unsearchableOnly, f.folderId !== null, f.collectionId !== null, f.author !== null, f.language !== null, f.decade !== null].filter(Boolean).length

interface LibraryState {
  source: Source
  savedViewId: string | null
  filters: Filters
  text: string
  sort: SortKey
  view: ViewMode
  docs: DocumentRecord[]
  /** Folder browsing: immediate subfolders of the current folder (empty elsewhere). */
  subfolders: SubfolderEntry[]
  /** In a folder, show every document of all subfolders instead of browsing level by level. */
  flat: boolean
  loading: boolean
  loaded: boolean
  selection: Set<number>
  anchor: number | null
  cache: Map<number, DocumentRecord>

  initPrefs(view: ViewMode, sort: SortKey): void
  setSource(s: Source): void
  openSavedView(view: SavedLibraryView): void
  setFilters(f: Partial<Filters>): void
  clearFilters(): void
  setText(t: string): void
  setSort(s: SortKey): void
  setView(v: ViewMode): void
  setFlat(v: boolean): void
  refresh(): Promise<void>
  select(id: number, mode: 'single' | 'toggle' | 'range'): void
  selectAll(): void
  clearSelection(): void
  remember(docs: DocumentRecord[]): void
  ensureDocs(ids: number[]): Promise<void>
}

const hasFilters = (f: Filters): boolean => filterCount(f) > 0

/** True when the library shows a folder level by level (subfolder cards + the files directly inside it). */
export function isBrowsing(s: Pick<LibraryState, 'source' | 'filters' | 'text' | 'flat'>): boolean {
  return s.source.kind === 'folder' && !s.flat && !s.text && !hasFilters(s.filters)
}

export function buildQuery(s: Pick<LibraryState, 'source' | 'filters' | 'text' | 'sort' | 'flat'>): DocumentQuery {
  const q: DocumentQuery = {
    nav: s.source.kind === 'nav' ? s.source.key : 'all',
    sort: s.sort,
    text: s.text || undefined,
    types: s.filters.types.length ? [...s.filters.types] : undefined,
    favoritesOnly: s.filters.favoritesOnly || undefined,
    unsearchableOnly: s.filters.unsearchableOnly || undefined,
    tagIds: s.filters.tagIds.length ? [...s.filters.tagIds] : undefined,
    folderId: s.filters.folderId,
    collectionId: s.filters.collectionId,
    author: s.filters.author,
    language: s.filters.language,
    yearFrom: s.filters.decade,
    yearTo: s.filters.decade === null ? null : s.filters.decade + 9
  }
  switch (s.source.kind) {
    case 'type':
      q.types = [s.source.type]
      break
    case 'collection':
      q.collectionId = s.source.id
      break
    case 'folder':
      q.folderId = s.source.id
      q.dir = s.source.dir
      if (isBrowsing(s)) {
        q.dir = s.source.dir ?? ''
        q.dirExact = true
      }
      break
    case 'tag':
      q.tagIds = [...new Set([...(q.tagIds ?? []), s.source.id])]
      break
  }
  return q
}

let seq = 0

export const useLibrary = create<LibraryState>((set, get) => ({
  source: { kind: 'nav', key: 'all' },
  savedViewId: null,
  filters: EMPTY_FILTERS,
  text: '',
  sort: 'added',
  view: 'grid',
  docs: [],
  subfolders: [],
  flat: false,
  loading: false,
  loaded: false,
  selection: new Set(),
  anchor: null,
  cache: new Map(),

  initPrefs: (view, sort) => set({ view, sort }),
  setSource(source) {
    set({ source, savedViewId: null, selection: new Set(), anchor: null, text: '', filters: EMPTY_FILTERS, loaded: false })
    void get().refresh()
  },
  openSavedView(view) {
    const q = view.query
    let source: Source = { kind: 'nav', key: q.nav }
    if (q.nav === 'all' && q.folderId && q.dir !== undefined) {
      source = { kind: 'folder', id: q.folderId, dir: q.dir || null }
    } else if (q.nav === 'all' && q.collectionId) {
      source = { kind: 'collection', id: q.collectionId }
    }
    set({
      source,
      savedViewId: view.id,
      text: q.text ?? '',
      sort: q.sort,
      flat: !q.dirExact,
      filters: {
        types: q.types ?? [],
        favoritesOnly: q.favoritesOnly ?? false,
        unsearchableOnly: q.unsearchableOnly ?? false,
        tagIds: q.tagIds ?? [],
        folderId: source.kind === 'folder' ? null : q.folderId ?? null,
        collectionId: source.kind === 'collection' ? null : q.collectionId ?? null,
        author: q.author ?? null,
        language: q.language ?? null,
        decade: q.yearFrom ?? null
      },
      selection: new Set(),
      anchor: null,
      loaded: false
    })
    void get().refresh()
  },
  setFilters(f) {
    set({ filters: { ...get().filters, ...f } })
    void get().refresh()
  },
  clearFilters() {
    set({ filters: EMPTY_FILTERS })
    void get().refresh()
  },
  setText(text) {
    set({ text })
    void get().refresh()
  },
  setSort(sort) {
    set({ sort })
    void get().refresh()
  },
  setView: (view) => set({ view }),
  setFlat(flat) {
    set({ flat, selection: new Set(), anchor: null })
    void get().refresh()
  },

  async refresh() {
    const mine = ++seq
    set({ loading: true })
    try {
      const state = get()
      const browsing = isBrowsing(state) && state.source.kind === 'folder'
      const [docs, subfolders] = await Promise.all([
        api('docs:query', buildQuery(state)),
        browsing && state.source.kind === 'folder' ? api('folders:children', state.source.id, state.source.dir ?? '') : Promise.resolve([])
      ])
      if (mine !== seq) return
      set({ subfolders })
      const ids = new Set(docs.map((d) => d.id))
      const selection = new Set([...get().selection].filter((id) => ids.has(id)))
      get().remember(docs)
      set({ docs, loading: false, loaded: true, selection })
    } catch (e) {
      if (mine !== seq) return
      set({ loading: false, loaded: true })
      toast.error(tx('Could not load documents: {error}', { error: errorMessage(e) }))
    }
  },

  select(id, mode) {
    const { selection, anchor, docs } = get()
    if (mode === 'single') {
      set({ selection: new Set([id]), anchor: id })
    } else if (mode === 'toggle') {
      const next = new Set(selection)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      set({ selection: next, anchor: id })
    } else {
      const a = docs.findIndex((d) => d.id === (anchor ?? id))
      const b = docs.findIndex((d) => d.id === id)
      if (a === -1 || b === -1) return set({ selection: new Set([id]), anchor: id })
      const [from, to] = a < b ? [a, b] : [b, a]
      const next = new Set(selection)
      for (let i = from; i <= to; i++) next.add(docs[i].id)
      set({ selection: next })
    }
  },
  selectAll: () => set({ selection: new Set(get().docs.map((d) => d.id)) }),
  clearSelection: () => set({ selection: new Set(), anchor: null }),

  remember(docs) {
    const cache = new Map(get().cache)
    for (const d of docs) cache.set(d.id, d)
    set({ cache })
  },
  async ensureDocs(ids) {
    if (!ids.length) return
    get().remember(await api('docs:get', ids))
  }
}))
