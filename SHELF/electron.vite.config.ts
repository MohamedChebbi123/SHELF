import { resolve } from 'node:path'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Copies the pdf.js runtime assets (cmaps, standard fonts, wasm decoders) into the renderer's public dir. */
function pdfjsAssets(): Plugin {
  return {
    name: 'shelf-pdfjs-assets',
    buildStart() {
      const src = resolve(__dirname, 'node_modules/pdfjs-dist')
      const dest = resolve(__dirname, 'src/public/pdfjs')
      // Re-copy whenever pdfjs-dist changes version, so upgrades never run with stale fonts or decoders.
      const version = JSON.parse(readFileSync(resolve(src, 'package.json'), 'utf8')).version as string
      const marker = resolve(dest, '.version')
      if (existsSync(marker) && readFileSync(marker, 'utf8') === version) return
      rmSync(dest, { recursive: true, force: true })
      mkdirSync(dest, { recursive: true })
      for (const dir of ['cmaps', 'standard_fonts', 'wasm']) cpSync(resolve(src, dir), resolve(dest, dir), { recursive: true })
      writeFileSync(marker, version)
    }
  }
}

/** Injects a strict Content-Security-Policy into the production HTML. */
function productionCsp(): Plugin {
  const csp = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    // blob: styles/fonts/images are EPUB resources unpacked locally by epub.js (book scripts never run).
    "style-src 'self' 'unsafe-inline' blob:",
    "img-src 'self' data: blob: shelf:",
    "font-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "media-src shelf://video",
    "object-src 'none'",
    "frame-src 'self' blob: about:",
    // epub.js sets <base> inside chapter documents (same origin only).
    "base-uri 'self'",
    "form-action 'none'"
  ].join('; ')
  return {
    name: 'shelf-csp',
    apply: 'build',
    transformIndexHtml: (html: string) =>
      html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
  }
}

const shared = { '@shared': resolve(__dirname, 'shared') }

export default defineConfig({
  main: {
    resolve: { alias: shared },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main/index.ts'),
          indexer: resolve(__dirname, 'electron/main/indexer/worker.ts'),
          ocr: resolve(__dirname, 'electron/main/ocr/worker.ts')
        }
      }
    }
  },
  preload: {
    resolve: { alias: shared },
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'electron/preload/index.ts') } }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    publicDir: resolve(__dirname, 'src/public'),
    resolve: { alias: { ...shared, '@': resolve(__dirname, 'src') } },
    plugins: [pdfjsAssets(), react(), tailwindcss(), productionCsp()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/index.html') } }
    }
  }
})
