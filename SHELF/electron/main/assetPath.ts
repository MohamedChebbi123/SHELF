// Confinement for shelf://asset/<docId>/<path>: images referenced by a Markdown document or a saved web page, served only from inside
// that document's folder. Real paths are compared, so a symbolic link or junction inside the folder cannot point
// the request at a file elsewhere on disk.
import { realpath } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'

export const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'])

const inside = (child: string, parent: string): boolean => child.toLowerCase().startsWith(parent.toLowerCase().replace(/[\\/]+$/, '') + sep)

/**
 * The real path of the image `rel` relative to the Markdown document `docPath`, or a status: 'forbidden' when it is
 * outside the document's folder (before or after resolving links) or not an image, 'missing' when it does not exist.
 */
export async function resolveAsset(docPath: string, rel: string): Promise<{ file: string } | { status: 'forbidden' | 'missing' }> {
  const base = dirname(docPath)
  const file = resolve(base, rel)
  if (!inside(file, base) || !IMAGE_EXT.has(extname(file).toLowerCase())) return { status: 'forbidden' }
  let realBase: string
  let realFile: string
  try {
    realBase = await realpath(base)
    realFile = await realpath(file)
  } catch {
    return { status: 'missing' }
  }
  if (!inside(realFile, realBase) || !IMAGE_EXT.has(extname(realFile).toLowerCase())) return { status: 'forbidden' }
  return { file: realFile }
}
