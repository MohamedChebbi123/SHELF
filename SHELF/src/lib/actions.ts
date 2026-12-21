// User-level actions shared by menus, shortcuts, the command palette and toolbars.
import { api, errorMessage } from './api'
import { plural } from './utils'
import { useApp } from '@/stores/app'
import { useLibrary } from '@/stores/library'
import { useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import type { DocumentRecord, FolderRecord } from '@shared/types'
import { t as tx } from '@shared/i18n'

async function attempt<T>(fn: () => Promise<T>, failure: string): Promise<T | undefined> {
  try {
    return await fn()
  } catch (e) {
    toast.error(`${tx(failure)}: ${errorMessage(e)}`)
    return undefined
  }
}

async function tryRun(fn: () => Promise<unknown>, failure: string): Promise<boolean> {
  try {
    await fn()
    return true
  } catch (e) {
    toast.error(`${tx(failure)}: ${errorMessage(e)}`)
    return false
  }
}

export async function addFolder(): Promise<boolean> {
  const folder = await attempt(() => api('folders:pick'), 'Could not add folder')
  if (folder) {
    await useApp.getState().loadFolders()
    toast.success(tx('Added “{name}” — scanning for documents…', { name: folder.name }))
  }
  return Boolean(folder)
}

export async function addFolderPath(path: string): Promise<void> {
  const folder = await attempt(() => api('folders:add', path), 'Could not add folder')
  if (folder) {
    await useApp.getState().loadFolders()
    toast.success(tx('Added “{name}” — scanning for documents…', { name: folder.name }))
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
    toast.error(tx('“{name}” is unavailable — it was moved or deleted. Use “Relink” to locate it.', { name: doc.name }))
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
    title: ids.length === 1 ? tx('Remove from library?') : tx('Remove {count}?', { count: plural(ids.length, 'document') }),
    message:
      tx('Shelf will forget these documents, including their tags, bookmarks and reading progress, and its folder scans will skip them (Settings → Library can restore them). The original files on your computer are not deleted.'),
    confirmLabel: tx('Remove'),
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
    title: tx('Remove “{name}” from Shelf?', { name }),
    message:
      tx('Its documents will be removed from your library, along with their tags, bookmarks and reading progress. Nothing is deleted from your disk.'),
    confirmLabel: tx('Remove folder'),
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
    title: tx('New collection'),
    label: tx('Name'),
    placeholder: tx('e.g. Semester 1'),
    confirmLabel: tx('Create'),
    async onSubmit(name) {
      const c = await api('collections:create', name)
      if (docIds.length) await api('collections:add', c.id, docIds)
      await useApp.getState().loadCollections()
      toast.success(docIds.length ? tx('Added {count} to “{name}”', { count: plural(docIds.length, 'document'), name: c.name }) : tx('Created “{name}”', { name: c.name }))
    }
  })
}

export function renameCollection(id: number, current: string): void {
  useUi.getState().askPrompt({
    title: tx('Rename collection'),
    label: tx('Name'),
    initial: current,
    confirmLabel: tx('Rename'),
    async onSubmit(name) {
      await api('collections:rename', id, name)
      await useApp.getState().loadCollections()
    }
  })
}

export function deleteCollection(id: number, name: string): void {
  useUi.getState().askConfirm({
    title: tx('Delete “{name}”?', { name }),
    message: tx('The collection is removed. Its documents stay in your library.'),
    confirmLabel: tx('Delete'),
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
    toast.success(tx('Added {count} to “{name}”', { count: plural(docIds.length, 'document'), name: c?.name ?? tx('collection') }))
  }
}

export function newTag(docIds: number[] = []): void {
  useUi.getState().askPrompt({
    title: tx('New tag'),
    label: tx('Name'),
    placeholder: tx('e.g. Important'),
    confirmLabel: tx('Create'),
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
  if (res) toast.success(tx('Relinked “{name}”', { name: res.name }))
}

export async function reindex(ids: number[]): Promise<void> {
  await tryRun(() => api('docs:reindex', ids), 'Could not re-index')
  toast.info(ids.length === 1 ? tx('Re-indexing document…') : tx('Re-indexing {count}…', { count: plural(ids.length, 'document') }))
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
/** Windows "Open with" chooser, to edit or convert the file in another application. */
export async function openWith(id: number): Promise<void> {
  await tryRun(() => api('docs:openWith', id), 'Could not open the application chooser')
}
export const canOpenWith = window.shelf.platform === 'win32'
export async function copyPath(ids: number[]): Promise<void> {
  if (await tryRun(() => api('docs:copyPath', ids), 'Could not copy')) toast.info(ids.length === 1 ? tx('Path copied to clipboard') : tx('Paths copied to clipboard'))
}

/**
 * Turns the ".shelf.json" tag file on or off for a library folder. Turning it on is the one place where Shelf
 * writes into the user's folders, so it is confirmed first.
 */
export function setFolderSidecar(folder: Pick<FolderRecord, 'id' | 'name'>, on: boolean): Promise<void> {
  const run = async (): Promise<void> => {
    try {
      const r = await api('folders:setSidecar', folder.id, on)
      await useApp.getState().loadFolders()
      if (!on) {
        toast.info(tx('Tag files are no longer updated in “{name}”. Existing “.shelf.json” files were left in place.', { name: folder.name }))
        return
      }
      const parts = [tx('{count} tag file(s) written', { count: r.written })]
      if (r.imported) parts.push(tx('{count} document(s) picked up existing tags', { count: r.imported }))
      if (r.failed) parts.push(tx('{count} folder(s) could not be written', { count: r.failed }))
      ;(r.failed ? toast.error : toast.success)(parts.join(' · '))
    } catch (e) {
      toast.error(`${tx('Could not change the tag file setting')}: ${errorMessage(e)}`)
    }
  }
  if (!on) return run()
  return new Promise((resolve) => {
    useUi.getState().askConfirm({
      title: tx('Save tags next to your files?'),
      message: tx(
        'Shelf will keep a small “.shelf.json” file in each folder of “{name}” with the tags, favorites, edited metadata and notes of the documents there. They then travel with your files (another computer, a reinstall). Tags already saved in such files are picked up for documents that have none in Shelf. Your documents themselves are never changed.',
        { name: folder.name }
      ),
      confirmLabel: tx('Turn on'),
      async onConfirm() {
        await run()
        resolve()
      }
    })
    // Resolve when the dialog is dismissed as well.
    const unsub = useUi.subscribe((s) => {
      if (s.confirm === null) {
        unsub()
        resolve()
      }
    })
  })
}
