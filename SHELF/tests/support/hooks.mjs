// Module resolution for unit tests run directly by Node (type stripping, no bundler):
// - maps the "@shared/…" and "@/…" aliases used by the app,
// - resolves extensionless relative imports to .ts/.tsx files,
// - replaces "electron" with a tiny stub (unit tests never start Electron).
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve as resolvePath } from 'node:path'

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..')
const STUB_ELECTRON = pathToFileURL(resolvePath(ROOT, 'tests/support/electron-stub.mjs')).href

function tryFile(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return pathToFileURL(candidate).href
  }
  return null
}

const ROOT_URL = pathToFileURL(ROOT).href + '/'

/**
 * The project's TypeScript files are ES modules. package.json has no "type" (the Electron build does not need
 * one), so tell Node directly instead of letting it try CommonJS first and warn (MODULE_TYPELESS_PACKAGE_JSON).
 */
function withFormat(result) {
  const { url } = result
  if (url.startsWith(ROOT_URL) && !url.includes('/node_modules/') && /\.tsx?$/.test(url)) {
    return { ...result, format: 'module-typescript' }
  }
  return result
}

export async function resolve(specifier, context, next) {
  if (specifier === 'electron') return { url: STUB_ELECTRON, shortCircuit: true }
  let base = null
  if (specifier.startsWith('@shared/')) base = resolvePath(ROOT, 'shared', specifier.slice(8))
  else if (specifier.startsWith('@/')) base = resolvePath(ROOT, 'src', specifier.slice(2))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    base = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier)
  }
  if (base) {
    const url = tryFile(base)
    if (url) return withFormat({ url, shortCircuit: true })
  }
  return withFormat(await next(specifier, context))
}
