import { create } from 'zustand'
import type { DocType, SearchScope } from '@shared/types'
import type { SpeechTarget } from '@/lib/speechText'

export interface Toast {
  id: number
  kind: 'info' | 'error' | 'success'
  message: string
  action?: { label: string; run: () => void }
}

export interface PromptRequest {
  title: string
  label?: string
  initial?: string
  placeholder?: string
  confirmLabel?: string
  onSubmit: (value: string) => Promise<void> | void
}

export interface ConfirmRequest {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onConfirm: () => Promise<void> | void
}

/** The last library search a result was opened from, so the result list can be brought back. */
export interface LastSearch {
  scope?: SearchScope
  activeKey?: string
  q: string
  types: DocType[]
  folderId: number | null
  tagIds: number[]
  /** Index of the result that was opened. */
  active: number
  expandedDocId?: number | null
  /** Documents opened from these results (they show a "Back to results" button). */
  docIds: number[]
}

export type HelpPage = 'library' | 'reader' | 'split' | 'highlights' | 'stats' | 'appearance' | 'settings' | 'tutorials'

interface UiState {
  libraryTool: 'study' | 'duplicates' | null
  showLibraryTool(tool: 'study' | 'duplicates' | null): void
  readAloud: SpeechTarget | null
  readAloudVersion: number
  showReadAloud(target: UiState['readAloud']): void
  ocrPanel: 'queue' | number[] | null
  showOcrPanel(panel: 'queue' | number[] | null): void
  help: HelpPage | null
  palette: boolean
  /** `restore`: reopen with the last search's query, filters and selected result. */
  search: { open: boolean; query: string; restore: boolean }
  lastSearch: LastSearch | null
  detailsDocId: number | null
  tagDocIds: number[] | null
  collectionDocIds: number[] | null
  /** Documents whose details are being edited together. */
  metadataDocIds: number[] | null
  prompt: PromptRequest | null
  confirm: ConfirmRequest | null
  focusMode: boolean
  dragOver: boolean
  /** Id of the document tab being dragged (to reorder tabs or drop it into a split side). */
  dragTab: string | null
  toasts: Toast[]

  setPalette(open: boolean): void
  showHelp(page: HelpPage | null): void
  /** Without a query, reopens the last search (query, filters, results and selected result). */
  openSearch(query?: string): void
  closeSearch(): void
  setLastSearch(s: LastSearch | null): void
  showDetails(id: number | null): void
  showTags(ids: number[] | null): void
  showCollections(ids: number[] | null): void
  editMetadata(ids: number[] | null): void
  askPrompt(p: PromptRequest | null): void
  askConfirm(c: ConfirmRequest | null): void
  setFocusMode(v: boolean): void
  setDragOver(v: boolean): void
  setDragTab(id: string | null): void
  toast(kind: Toast['kind'], message: string, action?: Toast['action']): void
  dismiss(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  libraryTool: null,
  showLibraryTool: (libraryTool) => set({ libraryTool }),
  readAloud: null,
  readAloudVersion: 0,
  showReadAloud: (readAloud) => set((state) => ({ readAloud, readAloudVersion: state.readAloudVersion + 1 })),
  ocrPanel: null,
  showOcrPanel: (ocrPanel) => set({ ocrPanel }),
  help: null,
  palette: false,
  search: { open: false, query: '', restore: false },
  lastSearch: null,
  detailsDocId: null,
  tagDocIds: null,
  collectionDocIds: null,
  metadataDocIds: null,
  prompt: null,
  confirm: null,
  focusMode: false,
  dragOver: false,
  dragTab: null,
  toasts: [],

  setPalette: (palette) => set({ palette }),
  showHelp: (help) => set({ help }),
  openSearch: (query) => {
    const last = get().lastSearch
    const restore = query === undefined && last !== null
    set({ search: { open: true, query: query ?? last?.q ?? get().search.query, restore }, palette: false })
  },
  closeSearch: () => set((s) => ({ search: { ...s.search, open: false } })),
  setLastSearch: (lastSearch) => set({ lastSearch }),
  showDetails: (detailsDocId) => set({ detailsDocId }),
  showTags: (tagDocIds) => set({ tagDocIds }),
  showCollections: (collectionDocIds) => set({ collectionDocIds }),
  editMetadata: (metadataDocIds) => set({ metadataDocIds }),
  askPrompt: (prompt) => set({ prompt }),
  askConfirm: (confirm) => set({ confirm }),
  setFocusMode: (focusMode) => set({ focusMode }),
  setDragOver: (dragOver) => set({ dragOver }),
  setDragTab: (dragTab) => set({ dragTab }),
  toast: (kind, message, action) => {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message, action }] }))
    setTimeout(() => get().dismiss(id), kind === 'error' ? 7000 : 4000)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}))

export const toast = {
  info: (m: string, action?: Toast['action']) => useUi.getState().toast('info', m, action),
  success: (m: string, action?: Toast['action']) => useUi.getState().toast('success', m, action),
  error: (m: string) => useUi.getState().toast('error', m)
}
