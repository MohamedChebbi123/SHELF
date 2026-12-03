// Paths the renderer may ask Shelf to add (folders:add, docs:addFiles).
//
// The renderer has no file-system access and cannot be trusted with paths: a compromised renderer could otherwise
// add any document on disk to the library and then read it. Native dialogs and "Open with" are handled entirely in
// the main process. The only paths the renderer legitimately holds are those of files and folders the user dropped
// onto the window: the preload asks Electron for their real path (webUtils.getPathForFile, which only works for
// files the user provided, never for File objects made by page script) and registers it here before the renderer
// sees it. A grant is single-use and expires shortly after.
import { resolve } from 'node:path'

export const GRANT_TTL_MS = 60_000
const MAX_GRANTS = 10_000

const grants = new Map<string, number>()

function key(path: string): string {
  const p = resolve(path).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? p.toLowerCase() : p
}

function prune(now: number): void {
  for (const [k, expires] of grants) if (expires <= now) grants.delete(k)
}

/** Records a path the user provided (a drop). */
export function grantPath(path: string, now = Date.now()): void {
  if (typeof path !== 'string' || path.length < 3 || path.length > 4096) return
  prune(now)
  if (grants.size >= MAX_GRANTS) return
  grants.set(key(path), now + GRANT_TTL_MS)
}

/** True when every path has a live grant; the grants are then used up. Nothing is used up otherwise. */
export function takeGrants(paths: string[], now = Date.now()): boolean {
  prune(now)
  const keys = paths.map(key)
  if (!keys.every((k) => grants.has(k))) return false
  keys.forEach((k) => grants.delete(k))
  return true
}

/** Tests only. */
export function clearGrants(): void {
  grants.clear()
}
