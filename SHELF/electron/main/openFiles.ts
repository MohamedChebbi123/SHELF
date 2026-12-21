// Documents handed to Shelf by the operating system: "Open with → Shelf", double-clicking a file associated with
// Shelf, or dropping a file on its icon. Windows and Linux pass them as command-line arguments, to the first
// instance at launch and to the running instance through 'second-instance'.
import { statSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { broadcast, toast } from './events'
import { addFiles, docTypeFor } from './services/library'
import { shelfLinkToken } from '../../shared/readerLinks'

let pending: number[] = []
let rendererReady = false
const pendingLinks = new Set<string>()
let linksReady = false

/** A command-line argument as a local path: plain paths, or file:// URLs (Linux desktop entries pass %U). */
function toPath(arg: string): string | null {
  if (arg.startsWith('file://')) {
    try {
      return fileURLToPath(arg)
    } catch {
      return null
    }
  }
  return arg
}

/** Supported document paths among command-line arguments (flags and the app's own path are ignored). */
export function documentPathsFrom(argv: string[]): string[] {
  const paths: string[] = []
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    const path = toPath(arg)
    if (!path || !isAbsolute(path) || !docTypeFor(basename(path))) continue
    try {
      if (statSync(path).isFile()) paths.push(path)
    } catch {
      /* not a file */
    }
  }
  return paths
}

/** Adds the documents to the library (if needed) and opens them in the window. */
export function openFromOperatingSystem(argv: string[]): void {
  const links = [...new Set(argv.slice(1).filter(shelfLinkToken))]
  if (linksReady && links.length) broadcast('app:openReaderLinks', links)
  else for (const link of links) pendingLinks.add(link)
  const paths = documentPathsFrom(argv)
  if (!paths.length) return
  let ids: number[]
  try {
    ids = addFiles(paths).map((d) => d.id)
  } catch (e) {
    toast('error', (e as Error).message)
    return
  }
  if (!ids.length) return
  // Until the window has asked for them, keep them: the renderer may not be listening yet.
  if (rendererReady) broadcast('app:openDocuments', ids)
  else pending.push(...ids)
}

export function takeLaunchReaderLinks(): string[] {
  linksReady = true
  const links = [...pendingLinks]
  pendingLinks.clear()
  return links
}

/** Called once by the renderer when it is ready to open tabs. */
export function takeLaunchDocuments(): number[] {
  rendererReady = true
  const ids = [...new Set(pending)]
  pending = []
  return ids
}
