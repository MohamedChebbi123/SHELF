import { createRequire } from 'node:module'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const requireBuilder = createRequire(require.resolve('app-builder-lib/package.json'))
const { buildBlockMap } = requireBuilder('./out/targets/blockmap/blockmap.js')
const { load, dump } = requireBuilder('js-yaml')

const installer = process.argv[2]
const manifestPath = join(dirname(installer), 'latest.yml')
const manifest = load(await readFile(manifestPath, 'utf8'))
const filename = basename(installer)

if (manifest.path !== filename || manifest.files.length !== 1 || manifest.files[0].url !== filename) {
  throw new Error(`Expected latest.yml to describe only ${filename}`)
}

// Signing changes the installer bytes, including the bytes covered by the blockmap.
const { size, sha512 } = await buildBlockMap(installer, 'gzip', `${installer}.blockmap`)
Object.assign(manifest.files[0], { size, sha512 })
manifest.sha512 = sha512
await writeFile(manifestPath, dump(manifest, { lineWidth: -1 }))
