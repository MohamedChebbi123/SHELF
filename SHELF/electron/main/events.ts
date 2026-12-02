import { BrowserWindow } from 'electron'
import type { EventChannel, EventMap } from '../../shared/ipc'
import type { LibraryChange } from '../../shared/types'

export function broadcast<K extends EventChannel>(channel: K, payload: EventMap[K]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

// Coalesces bursts of library changes (e.g. during scanning) into one event per interval.
const pending = new Set<LibraryChange['scope'][number]>()
let timer: NodeJS.Timeout | null = null

export function notifyChanged(scope: LibraryChange['scope'], immediate = false): void {
  scope.forEach((s) => pending.add(s))
  if (immediate) {
    flush()
    return
  }
  if (!timer) timer = setTimeout(flush, 700)
}

function flush(): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (pending.size === 0) return
  broadcast('library:changed', { scope: [...pending] })
  pending.clear()
}

export function toast(kind: 'info' | 'error' | 'success', message: string): void {
  broadcast('app:toast', { kind, message })
}
