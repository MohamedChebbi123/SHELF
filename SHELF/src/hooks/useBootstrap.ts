import { useEffect, useState } from 'react'
import { api, errorMessage } from '@/lib/api'
import { openDocIds } from '@/lib/actions'
import { openShelfLinks } from '@/lib/readerLinks'
import { useApp } from '@/stores/app'
import { useAppearance } from '@/stores/appearance'
import { useLibrary } from '@/stores/library'
import { startSessionPersistence, useTabs } from '@/stores/tabs'
import { toast, useUi } from '@/stores/ui'
import { t as tx } from '@shared/i18n'

/** Loads initial state, restores the previous session and keeps stores in sync with main-process events. */
/** The downloaded update already announced, so a repeated status does not show the notice again. */
let announcedUpdate: string | null = null

export function useBootstrap(): boolean {
  const [bootstrapped, setBootstrapped] = useState(false)
  useEffect(() => {
    let disposed = false
    const offs: Array<() => void> = []

    void (async () => {
      try {
        await Promise.all([useApp.getState().init(), useAppearance.getState().load()])
        const { settings } = useApp.getState()
        useLibrary.getState().initPrefs(settings.defaultView, settings.defaultSort)
        await useLibrary.getState().refresh()
        if (settings.restoreTabs) {
          const session = await api('session:get')
          if (session && session.tabs.length) {
            const docs = await api('docs:get', session.tabs.map((t) => t.docId))
            useLibrary.getState().remember(docs)
            const alive = new Set(docs.map((d) => d.id))
            useTabs.getState().restore({ ...session, tabs: session.tabs.filter((t) => alive.has(t.docId)) })
          }
        }
      } catch (e) {
        toast.error(tx('Shelf failed to load its library: {error}', { error: errorMessage(e) }))
      }
      // Documents Shelf was launched with ("Open with → Shelf") open after the restored tabs.
      try {
        openDocIds(await api('app:takeLaunchDocuments'))
        await openShelfLinks(await api('links:takeLaunch'))
      } catch (e) {
        toast.error(tx('Could not open the document: {error}', { error: errorMessage(e) }))
      }
      if (!disposed) {
        offs.push(startSessionPersistence())
        setBootstrapped(true)
      }
    })()

    offs.push(
      window.shelf.on('scan:progress', (p) => useApp.getState().setScan(p)),
      window.shelf.on('app:fullscreen', (v) => {
        useApp.getState().setFullscreen(v)
        if (!v) useUi.getState().setFocusMode(false)
      }),
      window.shelf.on('app:toast', (t) => useUi.getState().toast(t.kind, t.message)),
      window.shelf.on('app:openDocuments', (ids) => openDocIds(ids)),
      window.shelf.on('app:openReaderLinks', (links) => void openShelfLinks(links)),
      // A found update that waits for a click, and a downloaded one: say so once, with the button to continue.
      window.shelf.on('update:status', (u) => {
        if (!u.version) return
        if (u.state === 'available' && u.canInstall && !u.autoDownload && announcedUpdate !== `available ${u.version}`) {
          announcedUpdate = `available ${u.version}`
          useUi.getState().toast('success', tx('Shelf {version} is available.', { version: u.version }), {
            label: tx('Download'),
            run: () => void api('update:download').catch((e) => toast.error(errorMessage(e)))
          })
          return
        }
        if (u.state !== 'ready' || announcedUpdate === u.version) return
        announcedUpdate = u.version
        useUi.getState().toast(
          'success',
          u.installOnQuit
            ? tx('Shelf {version} is ready. It will be installed when you quit.', { version: u.version })
            : tx('Shelf {version} is downloaded. Installing it asks for your password.', { version: u.version }),
          {
            label: u.installOnQuit ? tx('Restart now') : tx('Install and restart'),
            run: () => void api('update:install').catch((e) => toast.error(errorMessage(e)))
          }
        )
      }),
      window.shelf.on('library:changed', ({ scope }) => {
        const app = useApp.getState()
        if (scope.includes('documents')) {
          void useLibrary.getState().refresh()
          const open = useTabs.getState().tabs.map((t) => t.docId)
          if (open.length) void useLibrary.getState().ensureDocs(open)
        }
        if (scope.includes('folders') || scope.includes('documents')) void app.loadFolders()
        if (scope.includes('tags')) void app.loadTags()
        if (scope.includes('collections')) void app.loadCollections()
      })
    )
    return () => {
      disposed = true
      offs.forEach((f) => f())
    }
  }, [])
  return bootstrapped
}
