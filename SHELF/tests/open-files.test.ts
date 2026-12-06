// Documents passed on the command line by the operating system ("Open with → Shelf").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { documentPathsFrom } from '../electron/main/openFiles'

test('supported documents are picked from the arguments, as paths or file:// URLs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shelf-open-'))
  try {
    const pdf = join(dir, 'paper.pdf')
    const epub = join(dir, 'novel with spaces.epub')
    const other = join(dir, 'setup.exe')
    for (const f of [pdf, epub, other]) writeFileSync(f, 'x')

    const argv = [
      'C:\\Program Files\\Shelf\\Shelf.exe', // the app itself
      '--safe-mode',
      pdf,
      pathToFileURL(epub).href,
      other, // unsupported type
      join(dir, 'missing.pdf'), // does not exist
      'relative.pdf', // not absolute
      dir // a folder
    ]
    assert.deepEqual(documentPathsFrom(argv), [pdf, epub])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
