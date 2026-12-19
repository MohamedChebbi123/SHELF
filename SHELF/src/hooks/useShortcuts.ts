import { useEffect } from 'react'
import { api } from '@/lib/api'
import { addFolder, openFiles, toggleFavorite } from '@/lib/actions'
import { reader } from '@/lib/readerBus'
import { isEditableTarget } from '@/lib/utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { inSplit, useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import { bindingsFor, SHORTCUT_ACTIONS, shortcutFromEvent, shortcutLabel, type ShortcutAction } from '@shared/shortcuts'

export async function toggleFullscreen(): Promise<void> {
  const on = await api('app:fullscreen')
  useUi.getState().setFocusMode(on)
}

const WHILE_EDITING = new Set<ShortcutAction>([
  'find', 'search', 'palette', 'nextTab', 'previousTab', 'closeTab', 'reopenTab', 'splitView', 'fullscreen',
  'tab1', 'tab2', 'tab3', 'tab4', 'tab5', 'tab6', 'tab7', 'tab8', 'lastTab'
])
const REPEATABLE = new Set<ShortcutAction>(['previousPage', 'nextPage', 'zoomIn', 'zoomOut', 'nextTab', 'previousTab'])

/** Also called from the EPUB iframe, whose events do not bubble to the app window. */
export function handleAppShortcut(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || document.querySelector('[data-shortcut-dialog]')) return false

  const tabs = useTabs.getState()
  const ui = useUi.getState()
  const editing = isEditableTarget(event.target)
  const inReader = tabs.activeId !== null
  const inDialog = document.querySelector('[role="dialog"],[role="menu"]') !== null
  const run = (fn: () => void): true => {
    event.preventDefault()
    event.stopPropagation()
    fn()
    return true
  }

  if (event.key === 'Escape' && !editing && !inDialog && ui.focusMode) {
    return run(() => void api('app:fullscreen', false).then(() => ui.setFocusMode(false)))
  }

  const key = shortcutFromEvent(event)
  const { shortcuts } = useApp.getState().settings
  const action = key && SHORTCUT_ACTIONS.find((id) => bindingsFor(shortcuts, id).includes(key))
  if (!action || !key || (editing && !WHILE_EDITING.has(action)) || (inDialog && action !== 'palette' && action !== 'find' && action !== 'search')) return false

  const currentReader = reader()
  const documentAction = inReader ? currentReader : null
  const library = useLibrary.getState()
  const favorite = (): void => {
    const tab = inReader ? tabs.tabs.find((t) => t.id === tabs.activeId) : undefined
    const doc = tab && library.cache.get(tab.docId)
    if (doc) void toggleFavorite([doc])
    else if (!inReader) void toggleFavorite(library.docs.filter((d) => library.selection.has(d.id)))
  }
  const callPage = (command: (() => void) | undefined): (() => void) | undefined =>
    shortcuts[action] === undefined && documentAction?.usesDefaultPageKey?.(key) === false ? undefined : command
  const actions: Record<ShortcutAction, (() => void) | null | undefined> = {
    find: inReader ? documentAction?.find : ui.openSearch,
    search: ui.openSearch,
    palette: () => ui.setPalette(!ui.palette),
    openFiles: () => void openFiles(),
    addFolder: () => void addFolder(),
    nextTab: () => tabs.cycle(1),
    previousTab: () => tabs.cycle(-1),
    tab1: () => tabs.activateIndex(0),
    tab2: () => tabs.activateIndex(1),
    tab3: () => tabs.activateIndex(2),
    tab4: () => tabs.activateIndex(3),
    tab5: () => tabs.activateIndex(4),
    tab6: () => tabs.activateIndex(5),
    tab7: () => tabs.activateIndex(6),
    tab8: () => tabs.activateIndex(7),
    lastTab: () => tabs.activateIndex(8),
    closeTab: () => { if (tabs.activeId) tabs.close(tabs.activeId) },
    reopenTab: tabs.reopenClosed,
    favorite,
    bookmark: documentAction?.addBookmark,
    selectAll: inReader ? null : library.selectAll,
    zoomIn: documentAction?.zoomIn,
    zoomOut: documentAction?.zoomOut,
    resetZoom: documentAction?.zoomReset,
    previousPage: callPage(documentAction?.prevPage),
    nextPage: callPage(documentAction?.nextPage),
    firstPage: callPage(documentAction?.firstPage),
    lastPage: callPage(documentAction?.lastPage),
    splitView: inReader ? () => (inSplit(tabs.split, tabs.activeId) ? tabs.closeSplit() : tabs.openSplit()) : null,
    fullscreen: () => void toggleFullscreen(),
    settings: () => tabs.showView('settings')
  }
  const fn = actions[action]
  return fn ? run(event.repeat && !REPEATABLE.has(action) ? () => undefined : fn) : false
}

export function useShortcutLabel(action: ShortcutAction): string | undefined {
  return useApp((s) => shortcutLabel(s.settings.shortcuts, action))
}

export function useShortcuts(): void {
  useEffect(() => {
    window.addEventListener('keydown', handleAppShortcut, true)
    return () => window.removeEventListener('keydown', handleAppShortcut, true)
  }, [])
}
