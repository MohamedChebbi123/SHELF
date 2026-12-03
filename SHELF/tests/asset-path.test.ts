// shelf://asset confinement: Markdown images only from inside the document's folder, links resolved first.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveAsset } from '../electron/main/assetPath'

let root: string
let doc: string

before(() => {
  // The real path: the temp folder can be an 8.3 short name (C:\Users\RUNNER~1\...), and resolveAsset returns real paths.
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'shelf-asset-')))
  mkdirSync(join(root, 'notes', 'img'), { recursive: true })
  mkdirSync(join(root, 'secret'))
  doc = join(root, 'notes', 'note.md')
  writeFileSync(doc, '![x](img/a.png)')
  writeFileSync(join(root, 'notes', 'img', 'a.png'), 'png')
  writeFileSync(join(root, 'secret', 'outside.png'), 'secret')
})

after(() => rmSync(root, { recursive: true, force: true }))

/** Creates a link, or returns false where the OS does not allow it (Windows without developer mode/admin). */
function tryLink(target: string, path: string, type: 'file' | 'dir' | 'junction'): boolean {
  try {
    symlinkSync(target, path, type)
    return true
  } catch (e) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes((e as NodeJS.ErrnoException).code ?? '')) return false
    throw e
  }
}

test('images inside the folder are served; paths outside it or other file types are refused', async () => {
  assert.deepEqual(await resolveAsset(doc, 'img/a.png'), { file: join(root, 'notes', 'img', 'a.png') })
  assert.deepEqual(await resolveAsset(doc, '../secret/outside.png'), { status: 'forbidden' })
  assert.deepEqual(await resolveAsset(doc, 'note.md'), { status: 'forbidden' })
  assert.deepEqual(await resolveAsset(doc, 'img/none.png'), { status: 'missing' })
})

test('a symbolic link inside the folder cannot reach a file outside it', async (t) => {
  if (!tryLink(join(root, 'secret', 'outside.png'), join(root, 'notes', 'img', 'link.png'), 'file')) {
    t.skip('creating symbolic links is not permitted here')
    return
  }
  assert.deepEqual(await resolveAsset(doc, 'img/link.png'), { status: 'forbidden' })
})

test('a directory link or junction inside the folder cannot reach a folder outside it', async () => {
  // Junctions need no special rights on Windows; elsewhere this is an ordinary directory symlink.
  const made = tryLink(join(root, 'secret'), join(root, 'notes', 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.ok(made)
  assert.deepEqual(await resolveAsset(doc, 'linked/outside.png'), { status: 'forbidden' })
})

test('a link to an image inside the same folder still works', async (t) => {
  if (!tryLink(join(root, 'notes', 'img', 'a.png'), join(root, 'notes', 'alias.png'), 'file')) {
    t.skip('creating symbolic links is not permitted here')
    return
  }
  assert.deepEqual(await resolveAsset(doc, 'alias.png'), { file: join(root, 'notes', 'img', 'a.png') })
})
