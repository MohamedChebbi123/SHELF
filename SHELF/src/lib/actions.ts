// User-level actions shared by menus, shortcuts, the command palette and toolbars.
import { api, errorMessage } from './api'
import { plural } from './utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import type { DocumentRecord } from '@shared/types'

async function attempt<T>(fn: () => Promise<T>, failure: string): Promise<T | undefined> {
  try {
    return await fn()
  } catch (e) {
    toast.error(`${failure}: ${errorMessage(e)}`)
    return undefined
  }
}

async function tryRun(fn: () => Promise<unknown>, failure: string): Promise<boolean> {
  try {
    await fn()
    return true
  } catch (e) {
    toast.error(`${failure}: ${errorMessage(e)}`)
    return false
  }
}

export async function addFolder(): Promise<void> {
  const folder = await attempt(() => api('folders:pick'), 'Could not add folder')
  if (folder) {
    await useApp.getState().loadFolders()
    toast.success(`Added "${folder.name}" — scanning for documents…`)
  }
}

export async function addFolderPath(path: string): Promise<void> {
  const folder = await attempt(() => api('folders:add', path), 'Could not add folder')
  if (folder) {
    await useApp.getState().loadFolders()
    toast.success(`Added "${folder.name}" — scanning for documents…`)
  }
}

export async function openFiles(): Promise<void> {
  const docs = await attempt(() => api('docs:pickFiles'), 'Could not open files')
  docs?.forEach((d, i) => useTabs.getState().open(d.id, { background: i < docs.length - 1 }))
}

export async function addFilePaths(paths: string[]): Promise<void> {
  const docs = await attempt(() => api('docs:addFiles', paths), 'Could not open files')
  docs?.forEach((d, i) => useTabs.getState().open(d.id, { background: i < docs.length - 1 }))
}

/** Opens documents by id in new tabs; the last one becomes the active tab. */
export function openDocIds(ids: number[]): void {
  ids.forEach((id, i) => useTabs.getState().open(id, { background: i < ids.length - 1 }))
}

export function openDoc(doc: Pick<DocumentRecord, 'id' | 'missing' | 'name'>, opts?: Parameters<ReturnType<typeof useTabs.getState>['open']>[1]): void {
  if (doc.missing) {
    toast.error(`"${doc.name}" is unavailable — it was moved or deleted. Use "Relink" to locate it.`)
    return
  }
  useTabs.getState().open(doc.id, opts)
}

export async function setFavorite(ids: number[], value: boolean): Promise<void> {
  await tryRun(() => api('docs:favorite', ids, value), 'Could not update favorites')
}

export async function toggleFavorite(docs: DocumentRecord[]): Promise<void> {
  if (!docs.length) return
  const value = !docs.every((d) => d.favorite)
  await setFavorite(
    docs.map((d) => d.id),
    value
  )
}

export function removeDocs(ids: number[]): void {
  useUi.getState().askConfirm({
    title: ids.length === 1 ? 'Remove from library?' : `Remove ${plural(ids.length, 'document')}?`,
    message:
      'Shelf will forget these documents, including their tags, bookmarks and reading progress. The original files on your computer are not deleted.',
    confirmLabel: 'Remove',
    danger: true,
    async onConfirm() {
      await tryRun(() => api('docs:remove', ids), 'Could not remove documents')
      ids.forEach((id) => useTabs.getState().closeDoc(id))
      useLibrary.getState().clearSelection()
    }
  })
}

export function removeFolder(id: number, name: string): void {
  useUi.getState().askConfirm({
    title: `Remove "${name}" from Shelf?`,
    message:
      'Its documents will be removed from your library, along with their tags, bookmarks and reading progress. Nothing is deleted from your disk.',
    confirmLabel: 'Remove folder',
    danger: true,
    async onConfirm() {
      const docIds = useTabs.getState().tabs.map((t) => t.docId)
      await tryRun(() => api('folders:remove', id), 'Could not remove folder')
      await useApp.getState().loadFolders()
      const lib = useLibrary.getState()
      if (lib.source.kind === 'folder' && lib.source.id === id) lib.setSource({ kind: 'nav', key: 'all' })
      // Close tabs whose documents no longer exist.
      const alive = new Set((await api('docs:get', docIds)).map((d) => d.id))
      docIds.filter((d) => !alive.has(d)).forEach((d) => useTabs.getState().closeDoc(d))
    }
  })
}

export function newCollection(docIds: number[] = []): void {
  useUi.getState().askPrompt({
    title: 'New collection',
    label: 'Name',
    placeholder: 'e.g. Semester 1',
    confirmLabel: 'Create',
    async onSubmit(name) {
      const c = await api('collections:create', name)
      if (docIds.length) await api('collections:add', c.id, docIds)
      await useApp.getState().loadCollections()
      toast.success(docIds.length ? `Added ${plural(docIds.length, 'document')} to "${c.name}"` : `Created "${c.name}"`)
    }
  })
}

export function renameCollection(id: number, current: string): void {
  useUi.getState().askPrompt({
    title: 'Rename collection',
    label: 'Name',
    initial: current,
    confirmLabel: 'Rename',
    async onSubmit(name) {
      await api('collections:rename', id, name)
      await useApp.getState().loadCollections()
    }
  })
}

export function deleteCollection(id: number, name: string): void {
  useUi.getState().askConfirm({
    title: `Delete "${name}"?`,
    message: 'The collection is removed. Its documents stay in your library.',
    confirmLabel: 'Delete',
    danger: true,
    async onConfirm() {
      await tryRun(() => api('collections:delete', id), 'Could not delete collection')
      await useApp.getState().loadCollections()
      const lib = useLibrary.getState()
      if (lib.source.kind === 'collection' && lib.source.id === id) lib.setSource({ kind: 'nav', key: 'all' })
    }
  })
}

export async function addToCollection(id: number, docIds: number[]): Promise<void> {
  if (await tryRun(() => api('collections:add', id, docIds), 'Could not add to collection')) {
    const c = useApp.getState().collections.find((x) => x.id === id)
    toast.success(`Added ${plural(docIds.length, 'document')} to "${c?.name ?? 'collection'}"`)
  }
}

export function newTag(docIds: number[] = []): void {
  useUi.getState().askPrompt({
    title: 'New tag',
    label: 'Name',
    placeholder: 'e.g. Important',
    confirmLabel: 'Create',
    async onSubmit(name) {
      const palette = ['#c8913f', '#d9677a', '#4f8fe6', '#4fa874', '#8f7ae6', '#3aa6a6', '#d4744a', '#8b95a7']
      const color = palette[useApp.getState().tags.length % palette.length]
      const t = await api('tags:create', name, color)
      if (docIds.length) await api('tags:assign', docIds, t.id, true)
      await useApp.getState().loadTags()
    }
  })
}

export async function relink(doc: DocumentRecord): Promise<void> {
  const res = await attempt(() => api('docs:relink', doc.id), 'Could not relink')
  if (res) toast.success(`Relinked "${res.name}"`)
}

export async function reindex(ids: number[]): Promise<void> {
  await tryRun(() => api('docs:reindex', ids), 'Could not re-index')
  toast.info(ids.length === 1 ? 'Re-indexing document…' : `Re-indexing ${plural(ids.length, 'document')}…`)
}

export async function refreshAll(): Promise<void> {
  await tryRun(() => api('folders:refreshAll'), 'Could not refresh')
}

export async function showInFolder(id: number): Promise<void> {
  await tryRun(() => api('docs:showInFolder', id), 'Could not open folder')
}
export async function openExternal(id: number): Promise<void> {
  await tryRun(() => api('docs:openExternal', id), 'Could not open with the default app')
}
export async function copyPath(ids: number[]): Promise<void> {
  if (await tryRun(() => api('docs:copyPath', ids), 'Could not copy')) toast.info(ids.length === 1 ? 'Path copied to clipboard' : 'Paths copied to clipboard')
}
