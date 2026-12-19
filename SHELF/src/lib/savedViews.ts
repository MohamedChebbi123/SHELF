import { buildQuery, useLibrary } from '@/stores/library'
import { useApp } from '@/stores/app'
import { useTabs } from '@/stores/tabs'
import { useUi } from '@/stores/ui'
import type { SavedLibraryView } from '@shared/types'
import { t as tx } from '@shared/i18n'

export function openLibraryView(view: SavedLibraryView): void {
  useTabs.getState().showView('library')
  useLibrary.getState().openSavedView(view)
}

export function saveLibraryView(text: string, view?: SavedLibraryView): void {
  const query = buildQuery({ ...useLibrary.getState(), text })
  if (view) {
    const saved = { ...view, query }
    const app = useApp.getState()
    void app.updateSettings({ savedViews: app.settings.savedViews.map((item) => item.id === view.id ? saved : item) })
    return
  }

  useUi.getState().askPrompt({
    title: tx('Save library view'),
    label: tx('Name'),
    confirmLabel: tx('Save'),
    async onSubmit(name) {
      const saved: SavedLibraryView = { id: crypto.randomUUID(), name, query }
      const app = useApp.getState()
      await app.updateSettings({ savedViews: [...app.settings.savedViews, saved] })
      const persisted = useApp.getState().settings.savedViews.find((item) => item.id === saved.id)
      if (persisted) openLibraryView(persisted)
    }
  })
}

export function renameLibraryView(view: SavedLibraryView): void {
  useUi.getState().askPrompt({
    title: tx('Rename saved view'),
    label: tx('Name'),
    initial: view.name,
    confirmLabel: tx('Rename'),
    async onSubmit(name) {
      const app = useApp.getState()
      await app.updateSettings({ savedViews: app.settings.savedViews.map((item) => item.id === view.id ? { ...item, name } : item) })
    }
  })
}

export function deleteLibraryView(view: SavedLibraryView): void {
  useUi.getState().askConfirm({
    title: tx('Delete “{name}”?', { name: view.name }),
    message: tx('The saved view is removed. Its documents stay in your library.'),
    confirmLabel: tx('Delete'),
    danger: true,
    async onConfirm() {
      const app = useApp.getState()
      await app.updateSettings({ savedViews: app.settings.savedViews.filter((item) => item.id !== view.id) })
      if (!useApp.getState().settings.savedViews.some((item) => item.id === view.id) && useLibrary.getState().savedViewId === view.id) {
        useLibrary.getState().setSource({ kind: 'nav', key: 'all' })
      }
    }
  })
}
