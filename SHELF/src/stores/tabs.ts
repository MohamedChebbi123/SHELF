import { create } from 'zustand'
import { api } from '@/lib/api'
import { useLibrary } from './library'
import { SPLIT_SIDES, type PassageAnchor, type SessionState, type SplitSide, type SplitState, type TabState } from '@shared/types'

export type { SplitSide, SplitState }

export interface AnnotationTarget { kind: 'note' | 'highlight'; id: number }

export interface Tab {
  id: string
  docId: number
  state: TabState
  /** One-shot navigation requests (from search results, bookmarks…). */
  intent?: { search?: string; page?: number; highlightId?: number; passage?: PassageAnchor; annotation?: AnnotationTarget; nonce: number }
}

export type MainView = 'library' | 'settings' | 'highlights' | 'stats' | 'appearance'

interface OpenOptions {
  newTab?: boolean
  current?: boolean
  search?: string
  page?: number
  highlightId?: number
  annotation?: AnnotationTarget
  passage?: PassageAnchor
  background?: boolean
  /** Show the document side by side with the current one. */
  split?: boolean
}

interface TabsState {
  tabs: Tab[]
  activeId: string | null
  view: MainView
  closed: Tab[]
  /**
   * Activating a tab in the split shows all its panes. Other tabs open on their own.
   */
  split: SplitState | null
  /** The last document tab that was shown (used when splitting from the library). */
  lastId: string | null

  open(docId: number, opts?: OpenOptions): void
  activate(id: string | null): void
  showView(view: MainView): void
  close(id: string): void
  closeOthers(id: string): void
  closeRight(id: string): void
  reopenClosed(): void
  cycle(dir: 1 | -1): void
  activateIndex(i: number): void
  updateState(id: string, patch: TabState): void
  restore(session: SessionState): void
  closeDoc(docId: number): void
  /** Moves a tab to a new position in the tab strip. */
  moveTab(id: string, toIndex: number): void

  /** Splits the current document view; the other side starts with a document picker. */
  openSplit(): void
  /** Shows a tab on one side of the split (creating the split if needed). */
  placeInSplit(tabId: string, side?: SplitSide): void
  /** Opens a document in the empty side of the split (from the picker). */
  fillSplit(docId: number, side: SplitSide): void
  /** Stops showing one side; its tab stays open and the other document fills the view. */
  closePane(side: SplitSide): void
  closeSplit(): void
  swapSplit(): void
  setSplitRatio(ratio: number, axis?: 'column' | 'row'): void
}

const newId = (): string => Math.random().toString(36).slice(2, 10)
let nonce = 0
const clampRatio = (r: number): number => Math.min(0.8, Math.max(0.2, r))

/** Drops split sides that refer to closed tabs; no split remains without at least one document. */
function sanitizeSplit(split: SplitState | null, tabs: Tab[]): SplitState | null {
  if (!split) return null
  const seen = new Set<string>()
  const next = { ...split, ratio: clampRatio(split.ratio) }
  const invalid: SplitSide[] = []
  for (const side of SPLIT_SIDES) {
    const id = next[side]
    if (!id) continue
    if (seen.has(id) || !tabs.some((t) => t.id === id)) invalid.push(side)
    else seen.add(id)
  }
  return seen.size ? (invalid.length ? removePanes(next, invalid) : next) : null
}

function removePanes(split: SplitState, removed: SplitSide[]): SplitState | null {
  const panes = SPLIT_SIDES.filter((side) => !removed.includes(side) && split[side] !== undefined).map((side) => split[side] ?? null)
  if (panes.length < 2 || !panes.some(Boolean)) return null
  const next: SplitState = { left: panes[0], right: panes[1], ratio: split.ratio, rowRatio: split.rowRatio }
  if (panes.length >= 3) next.bottomLeft = panes[2]
  if (panes.length === 4) next.bottomRight = panes[3]
  return next
}

export function splitSideFor(split: SplitState | null, id: string | null): SplitSide | undefined {
  return split && id ? SPLIT_SIDES.find((side) => split[side] === id) : undefined
}

/** Keeps the two tabs of a split next to each other in the tab strip (left one first). */
function groupPair(tabs: Tab[], split: SplitState | null): Tab[] {
  if (!split?.left || !split.right) return tabs
  const li = tabs.findIndex((t) => t.id === split.left)
  const ri = tabs.findIndex((t) => t.id === split.right)
  if (li === -1 || ri === -1 || ri === li + 1) return tabs
  const next = tabs.filter((t) => t.id !== split.right)
  next.splice(next.findIndex((t) => t.id === split.left) + 1, 0, tabs[ri])
  return next
}

/** True when the given tab is currently shown in a split pane. */
export function inSplit(split: SplitState | null, id: string | null): boolean {
  return splitSideFor(split, id) !== undefined
}

export const useTabs = create<TabsState>((set, get) => ({
  tabs: [],
  activeId: null,
  view: 'library',
  closed: [],
  split: null,
  lastId: null,

  open(docId, opts = {}) {
    const { tabs, activeId } = get()
    const { passage, highlightId, annotation } = opts
    const search = passage?.text ?? opts.search
    const page = passage?.page ?? opts.page
    const intent = search || page || highlightId || annotation ? { search, page, highlightId, passage, annotation, nonce: ++nonce } : undefined
    void useLibrary.getState().ensureDocs([docId])
    void api('docs:opened', docId)

    // Never duplicate a document's tab unless explicitly asked to.
    const existing = !opts.newTab ? tabs.find((t) => t.docId === docId) : undefined
    if (existing) {
      set({ tabs: intent ? tabs.map((t) => (t.id === existing.id ? { ...t, intent } : t)) : tabs })
      if (opts.split) get().placeInSplit(existing.id)
      else if (!opts.background) get().activate(existing.id)
      return
    }
    const tab: Tab = { id: newId(), docId, state: {}, intent }
    if (opts.current && activeId && !opts.split) {
      const split = get().split
      const side = splitSideFor(split, activeId)
      set({
        tabs: tabs.map((t) => (t.id === activeId ? tab : t)),
        split: split && side ? { ...split, [side]: tab.id } : split,
        activeId: tab.id,
        lastId: tab.id
      })
      return
    }
    const idx = tabs.findIndex((t) => t.id === activeId)
    const next = [...tabs]
    next.splice(idx === -1 ? next.length : idx + 1, 0, tab)
    set({ tabs: next })
    if (opts.split) get().placeInSplit(tab.id)
    else if (!opts.background) get().activate(tab.id)
  },

  activate(id) {
    set({ activeId: id, view: id ? get().view : 'library', lastId: id ?? get().lastId })
  },
  showView(view) {
    set({ view, activeId: null })
  },

  close(id) {
    const { tabs, activeId, closed, split } = get()
    const idx = tabs.findIndex((t) => t.id === id)
    if (idx === -1) return
    const next = tabs.filter((t) => t.id !== id)
    let nextActive = activeId
    let nextSplit = split
    const side = splitSideFor(split, id)
    if (split && side) nextSplit = removePanes(split, [side])
    if (activeId === id) {
      const remaining = split && side ? SPLIT_SIDES.find((pane) => pane !== side && split[pane]) : undefined
      nextActive = (remaining && split?.[remaining]) ?? next[Math.min(idx, next.length - 1)]?.id ?? null
    }
    set({
      tabs: next,
      activeId: nextActive,
      split: sanitizeSplit(nextSplit, next),
      lastId: nextActive ?? (get().lastId === id ? null : get().lastId),
      closed: [...closed.slice(-19), tabs[idx]]
    })
  },
  closeOthers(id) {
    const { tabs, closed } = get()
    const kept = tabs.filter((t) => t.id === id)
    set({ tabs: kept, activeId: id, lastId: id, split: null, closed: [...closed, ...tabs.filter((t) => t.id !== id)].slice(-20) })
  },
  closeRight(id) {
    const { tabs, activeId, closed, split } = get()
    const idx = tabs.findIndex((t) => t.id === id)
    const kept = tabs.slice(0, idx + 1)
    const nextActive = kept.some((t) => t.id === activeId) ? activeId : id
    const nextSplit = sanitizeSplit(split, kept)
    set({
      tabs: kept,
      activeId: nextActive,
      lastId: nextActive,
      split: nextSplit,
      closed: [...closed, ...tabs.slice(idx + 1)].slice(-20)
    })
  },
  reopenClosed() {
    const { closed, tabs } = get()
    const last = closed[closed.length - 1]
    if (!last) return
    set({ closed: closed.slice(0, -1) })
    const existing = tabs.find((t) => t.docId === last.docId)
    if (existing) return get().activate(existing.id)
    set({ tabs: [...tabs, { ...last, intent: undefined }] })
    get().activate(last.id)
  },
  cycle(dir) {
    const { tabs, activeId } = get()
    if (!tabs.length) return
    const idx = tabs.findIndex((t) => t.id === activeId)
    const n = idx === -1 ? (dir === 1 ? 0 : tabs.length - 1) : (idx + dir + tabs.length) % tabs.length
    get().activate(tabs[n].id)
  },
  activateIndex(i) {
    const { tabs } = get()
    if (!tabs.length) return
    const t = i >= 8 ? tabs[tabs.length - 1] : tabs[i]
    if (t) get().activate(t.id)
  },
  updateState(id, patch) {
    set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, state: { ...t.state, ...patch } } : t)) })
  },
  restore(session) {
    const tabs = session.tabs.map((t) => ({ id: t.id, docId: t.docId, state: t.state }))
    const activeId = tabs.some((t) => t.id === session.activeTabId) ? session.activeTabId : null
    set({ tabs, activeId, lastId: activeId, split: sanitizeSplit(session.split ?? null, tabs) })
  },
  closeDoc(docId) {
    get()
      .tabs.filter((t) => t.docId === docId)
      .forEach((t) => get().close(t.id))
  },
  moveTab(id, toIndex) {
    const { tabs } = get()
    const from = tabs.findIndex((t) => t.id === id)
    if (from === -1) return
    const next = tabs.filter((t) => t.id !== id)
    const at = Math.max(0, Math.min(next.length, from < toIndex ? toIndex - 1 : toIndex))
    next.splice(at, 0, tabs[from])
    if (next.every((t, i) => t === tabs[i])) return
    set({ tabs: next })
  },

  openSplit() {
    const { activeId, split } = get()
    if (!activeId) return
    if (split && inSplit(split, activeId)) {
      if (SPLIT_SIDES.some((side) => split[side] === null)) return
      const side = SPLIT_SIDES.find((side) => split[side] === undefined)
      if (side) set({ split: { ...split, [side]: null } })
      return
    }
    set({ split: { left: activeId, right: null, ratio: 0.5 } })
  },
  placeInSplit(tabId, target) {
    const { split, activeId, lastId, tabs } = get()
    if (!tabs.some((tab) => tab.id === tabId)) return
    const source = splitSideFor(split, tabId)
    if (source && !target) return get().activate(tabId)
    const existing = inSplit(split, activeId ?? lastId) ? split : null
    const side = target ?? SPLIT_SIDES.find((pane) => existing?.[pane] === null)
      ?? SPLIT_SIDES.find((pane) => existing && existing[pane] === undefined)
      ?? 'right'
    let next: SplitState
    if (!existing) {
      // Pair the tab with the document being read (or the last one read, from the library).
      const partnerId = activeId && activeId !== tabId ? activeId : lastId && lastId !== tabId && tabs.some((t) => t.id === lastId) ? lastId : null
      next = side === 'right' ? { left: partnerId, right: tabId, ratio: 0.5 } : { left: tabId, right: partnerId, ratio: 0.5 }
    } else {
      next = { ...existing, [side]: tabId }
      if (source && source !== side) next[source] = existing[side] ?? null
    }
    set({ split: next, tabs: groupPair(tabs, next), activeId: tabId, lastId: tabId, view: get().view })
  },
  fillSplit(docId, side) {
    const { tabs, split } = get()
    void useLibrary.getState().ensureDocs([docId])
    void api('docs:opened', docId)
    let tab = tabs.find((t) => t.docId === docId)
    if (!tab) {
      tab = { id: newId(), docId, state: {} }
      const anchor = get().activeId ?? split?.left
      const idx = tabs.findIndex((t) => t.id === anchor)
      const next = [...tabs]
      next.splice(idx === -1 ? next.length : idx + 1, 0, tab)
      set({ tabs: next })
    }
    get().placeInSplit(tab.id, side)
  },
  closePane(side) {
    const { split, activeId } = get()
    if (!split) return
    const remaining = SPLIT_SIDES.find((pane) => pane !== side && split[pane])
    const nextActive = activeId === split[side] ? (remaining && split[remaining]) ?? null : activeId
    set({ split: removePanes(split, [side]), activeId: nextActive, lastId: nextActive })
  },
  closeSplit() {
    set({ split: null })
  },
  swapSplit() {
    const { split } = get()
    if (!split) return
    const next = { ...split, left: split.right, right: split.left, ratio: 1 - split.ratio }
    if (split.bottomRight !== undefined) {
      next.bottomLeft = split.bottomRight
      next.bottomRight = split.bottomLeft
    }
    set({ split: next, tabs: groupPair(get().tabs, next) })
  },
  setSplitRatio(ratio, axis = 'column') {
    const { split } = get()
    if (split) set({ split: { ...split, [axis === 'column' ? 'ratio' : 'rowRatio']: clampRatio(ratio) } })
  }
}))

/** Persists open tabs (debounced) so they can be restored on the next launch. */
export function startSessionPersistence(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const save = (): void => {
    const { tabs, activeId, split } = useTabs.getState()
    void api('session:set', {
      tabs: tabs.map((t) => ({ id: t.id, docId: t.docId, state: t.state })),
      activeTabId: activeId,
      split
    }).catch(() => undefined)
  }
  const unsub = useTabs.subscribe((s, prev) => {
    if (s.tabs === prev.tabs && s.activeId === prev.activeId && s.split === prev.split) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, 800)
  })
  const flush = (): void => {
    if (timer) {
      clearTimeout(timer)
      save()
    }
  }
  window.addEventListener('beforeunload', flush)
  return () => {
    unsub()
    window.removeEventListener('beforeunload', flush)
  }
}
