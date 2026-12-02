import { useEffect } from 'react'
import { api } from '@/lib/api'
import { addFolder, openFiles, toggleFavorite } from '@/lib/actions'
import { reader } from '@/lib/readerBus'
import { isEditableTarget } from '@/lib/utils'
import { useLibrary } from '@/stores/library'
import { inSplit, useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'

export async function toggleFullscreen(): Promise<void> {
  const on = await api('app:fullscreen')
  useUi.getState().setFocusMode(on)
}

/** Global keyboard shortcuts. Plain keys are ignored while typing in an input. */
export function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const ctrl = e.ctrlKey || e.metaKey
      const editing = isEditableTarget(e.target)
      const tabs = useTabs.getState()
      const ui = useUi.getState()
      const inReader = tabs.activeId !== null
      const key = e.key.toLowerCase()

      const run = (fn: () => void): void => {
        e.preventDefault()
        e.stopPropagation()
        fn()
      }

      if (e.key === 'F11') return run(() => void toggleFullscreen())
      if (e.key === 'Escape' && !editing && ui.focusMode && !document.querySelector('[role="dialog"]')) {
        return run(() => void api('app:fullscreen', false).then(() => ui.setFocusMode(false)))
      }
      if (!ctrl) return

      // Tab management works everywhere, including inside inputs.
      if (e.key === 'Tab') return run(() => tabs.cycle(e.shiftKey ? -1 : 1))
      if (key === 'w' && !e.shiftKey) return run(() => (tabs.activeId ? tabs.close(tabs.activeId) : undefined))
      if (key === 't' && e.shiftKey) return run(() => tabs.reopenClosed())
      if (key === 'k' || key === 'p') return run(() => ui.setPalette(!ui.palette))
      if (key === 'f') {
        if (e.shiftKey || !inReader) return run(() => ui.openSearch())
        return run(() => reader()?.find())
      }
      if (/^[1-9]$/.test(e.key) && !e.shiftKey && !e.altKey) return run(() => tabs.activateIndex(Number(e.key) - 1))
      // Ctrl+\ toggles the split view, also from the picker's search box (on AZERTY keyboards: Ctrl+AltGr+8).
      if (e.key === '\\' && inReader) return run(() => (inSplit(tabs.split, tabs.activeId) ? tabs.closeSplit() : tabs.openSplit()))

      if (editing) return
      if (key === 'o') return run(() => void (e.shiftKey ? addFolder() : openFiles()))
      if (key === 'b') {
        return run(() => {
          if (inReader) {
            const tab = tabs.tabs.find((t) => t.id === tabs.activeId)
            const doc = tab && useLibrary.getState().cache.get(tab.docId)
            if (doc) void toggleFavorite([doc])
          } else {
            const lib = useLibrary.getState()
            void toggleFavorite(lib.docs.filter((d) => lib.selection.has(d.id)))
          }
        })
      }
      if (key === 'd' && inReader) return run(() => reader()?.addBookmark())
      if (key === 'a' && !inReader) return run(() => useLibrary.getState().selectAll())
      if (inReader && (e.key === '=' || e.key === '+')) return run(() => reader()?.zoomIn())
      if (inReader && e.key === '-') return run(() => reader()?.zoomOut())
      if (inReader && e.key === '0') return run(() => reader()?.zoomReset())
      if (key === ',') return run(() => tabs.showView('settings'))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
