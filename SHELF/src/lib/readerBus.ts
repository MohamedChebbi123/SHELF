// Each open reader registers its commands under its tab id so global shortcuts and toolbars drive the
// focused one — with a split view, two readers are mounted at once.
import { useTabs } from '@/stores/tabs'

export interface ReaderCommands {
  zoomIn(): void
  zoomOut(): void
  zoomReset(): void
  find(): void
  nextPage?(): void
  prevPage?(): void
  firstPage?(): void
  lastPage?(): void
  usesDefaultPageKey?(key: string): boolean
  addBookmark(): void
}

const readers = new Map<string, ReaderCommands>()

export function registerReader(tabId: string, cmds: ReaderCommands): () => void {
  readers.set(tabId, cmds)
  return () => {
    if (readers.get(tabId) === cmds) readers.delete(tabId)
  }
}

/** Commands of the reader that has focus (the active tab). */
export function reader(): ReaderCommands | null {
  const id = useTabs.getState().activeId
  return (id && readers.get(id)) || null
}

/** Whether the reader of this tab has keyboard focus (always true outside split view). */
export function isFocusedReader(tabId: string): boolean {
  return useTabs.getState().activeId === tabId
}
