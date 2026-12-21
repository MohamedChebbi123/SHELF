import { app, BrowserWindow, dialog, Menu, protocol, session, screen } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { closeDatabase, getDb, openDatabase } from './db/database'
import { broadcast, toast } from './events'
import { registerIpc, setTrustedOrigin } from './ipc/register'
import { thumbPath } from './paths'
import { applyWatchSetting, scanner, stopAllWatchers } from './services/library'
import { applyLanguage, getSettings, settleDefaultTheme, systemLocale } from './services/settings'
import { flushSidecars } from './services/sidecar'
import { resumeOcrJobs, shutdownOcr } from './services/ocr'
import { backgroundFile } from './services/appearance'
import { openExternalLink } from './services/links'
import { applyPendingRestore } from './services/backup'
import { scheduleUpdateChecks, stopUpdateChecks } from './services/updater'
import { resolveLanguage, setLanguage, t as tx } from '../../shared/i18n'
import { openFromOperatingSystem } from './openFiles'
import { resolveAsset } from './assetPath'
import { serveVideo } from './services/video'
import { SHELF_LINK_SCHEME } from '../../shared/readerLinks'

protocol.registerSchemesAsPrivileged([
  { scheme: 'shelf', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }
])

// Allows automated tests to run against an isolated data directory.
if (process.env['SHELF_USER_DATA']) app.setPath('userData', process.env['SHELF_USER_DATA'])

const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const RENDERER_DIR = join(__dirname, '../renderer')
const RENDERER_URL = 'shelf://app/index.html'

let mainWindow: BrowserWindow | null = null
const pendingLaunches: string[][] = []

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // A second launch (e.g. double-clicking a document while Shelf is open) focuses this window and opens its files.
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow) {
      pendingLaunches.push(argv)
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
    openFromOperatingSystem(argv)
  })
}

function isTrustedUrl(url: string): boolean {
  if (DEV_URL && url.startsWith(DEV_URL)) return true
  return url.startsWith('shelf://app/')
}

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

function loadWindowState(): WindowState {
  const fallback: WindowState = { width: 1360, height: 860, maximized: false }
  try {
    const row = getDb().prepare("SELECT value FROM settings WHERE key = 'window'").get() as { value: string } | undefined
    if (!row) return fallback
    const s = JSON.parse(row.value) as WindowState
    const visible = screen.getAllDisplays().some((d) => {
      const b = d.workArea
      return s.x !== undefined && s.y !== undefined && s.x < b.x + b.width - 80 && s.x + s.width > b.x + 80 && s.y >= b.y - 20 && s.y < b.y + b.height - 80
    })
    return visible ? s : { ...fallback, maximized: s.maximized }
  } catch {
    return fallback
  }
}

function saveWindowState(win: BrowserWindow): void {
  try {
    const b = win.getNormalBounds()
    const state: WindowState = { ...b, maximized: win.isMaximized() }
    getDb()
      .prepare("INSERT INTO settings (key, value) VALUES ('window', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(JSON.stringify(state))
  } catch {
    /* best effort */
  }
}

function createWindow(): void {
  const state = loadWindowState()
  const dark = getSettings().theme !== 'light'
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 880,
    minHeight: 560,
    show: false,
    title: 'Shelf',
    backgroundColor: dark ? '#141416' : '#f7f6f3',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: dark ? '#141416' : '#f7f6f3', symbolColor: dark ? '#a1a1aa' : '#52525b', height: 40 },
    icon: join(app.getAppPath(), 'build', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  mainWindow = win
  if (state.maximized) win.maximize()
  win.once('ready-to-show', () => win.show())
  win.on('close', () => saveWindowState(win))
  win.on('closed', () => {
    mainWindow = null
  })
  win.on('enter-full-screen', () => broadcast('app:fullscreen', true))
  win.on('leave-full-screen', () => broadcast('app:fullscreen', false))

  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadURL(RENDERER_URL)

  // Developer tools stay available while developing (F12), never in packaged builds.
  if (!app.isPackaged) {
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        win.webContents.toggleDevTools()
        event.preventDefault()
      }
    })
  }
}

function hardenWebContents(): void {
  app.on('web-contents-created', (_e, contents) => {
    const owner = (): BrowserWindow | null => BrowserWindow.fromWebContents(contents) ?? mainWindow
    // Never open new windows inside Shelf. Links from documents go to the browser/mail app after a confirmation
    // (see services/links.ts); anything other than http, https and mailto is refused.
    contents.setWindowOpenHandler(({ url }) => {
      void openExternalLink(url, owner())
      return { action: 'deny' }
    })
    contents.on('will-navigate', (event, url) => {
      if (isTrustedUrl(url)) return
      event.preventDefault()
      void openExternalLink(url, owner())
    })
    // Sub-frames (EPUB chapters) may only navigate within the book (blob:/about: documents from epub.js).
    contents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame) return
      const url = event.url
      if (url.startsWith('blob:') || url.startsWith('about:') || isTrustedUrl(url)) return
      event.preventDefault()
      void openExternalLink(url, owner())
    })
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
  const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write'])
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
  // Permission *checks* (e.g. navigator.permissions.query) get the same answer as requests.
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission))
  // Documents can contain download links (data:/blob: URLs); Shelf never saves files that way.
  session.defaultSession.on('will-download', (event) => event.preventDefault())
  // Block every network request that is not local to the app. The only exception, the update check the user can turn
  // on (services/updater.ts), runs in its own sessions ("shelf-updates" and electron-updater's), not in this one.
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url
    const allowed =
      u.startsWith('shelf:') ||
      u.startsWith('data:') ||
      u.startsWith('blob:') ||
      u.startsWith('devtools:') ||
      (DEV_URL !== undefined && (u.startsWith(DEV_URL) || /^wss?:\/\/(localhost|127\.0\.0\.1)/.test(u)))
    callback({ cancel: !allowed })
  })
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream'
}

async function serveFile(file: string, cache = false): Promise<Response> {
  let body: Buffer
  try {
    body = await readFile(file)
  } catch {
    return new Response('Not found', { status: 404 })
  }
  const headers: Record<string, string> = { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' }
  if (cache) headers['cache-control'] = 'max-age=31536000'
  return new Response(new Uint8Array(body), { headers })
}

/**
 * shelf://app/...            — the renderer bundle (production)
 * shelf://thumb/<docId>      — Shelf's own thumbnail cache (numeric ids only)
 * shelf://asset/<docId>/<p>  — images referenced by a Markdown document or saved web page, confined to its folder
 */
function registerShelfProtocol(): void {
  protocol.handle('shelf', async (request) => {
    const url = new URL(request.url)
    const pathname = decodeURIComponent(url.pathname)
    if (url.hostname === 'app') {
      const root = resolve(RENDERER_DIR)
      const file = resolve(join(root, pathname))
      if (!file.startsWith(root + sep)) return new Response('Forbidden', { status: 403 })
      return serveFile(file)
    }
    if (url.hostname === 'bg') {
      const file = backgroundFile(pathname.slice(1))
      return file ? serveFile(file, true) : new Response('Not found', { status: 404 })
    }
    if (url.hostname === 'thumb') {
      const m = /^\/(\d+)$/.exec(pathname)
      return m ? serveFile(thumbPath(Number(m[1])), true) : new Response('Not found', { status: 404 })
    }
    if (url.hostname === 'video') {
      const match = /^\/(\d+)$/.exec(pathname)
      const row = match && getDb().prepare("SELECT path FROM documents WHERE id = ? AND type = 'video' AND missing = 0")
        .get(Number(match[1])) as { path: string } | undefined
      return row ? serveVideo(row.path, request) : new Response(null, { status: 404 })
    }
    if (url.hostname === 'asset') {
      const m = /^\/(\d+)\/(.+)$/.exec(pathname)
      if (!m) return new Response('Not found', { status: 404 })
      const row = getDb().prepare("SELECT path FROM documents WHERE id = ? AND type IN ('md', 'html')").get(Number(m[1])) as
        | { path: string }
        | undefined
      if (!row) return new Response('Not found', { status: 404 })
      const asset = await resolveAsset(row.path, m[2])
      if ('status' in asset) return asset.status === 'missing' ? new Response('Not found', { status: 404 }) : new Response('Forbidden', { status: 403 })
      return serveFile(asset.file)
    }
    return new Response('Not found', { status: 404 })
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('app.shelf.desktop')
  // Until the settings can be read (database not open yet), dialogs follow the system language.
  setLanguage(resolveLanguage('auto', systemLocale()))
  // A backup chosen in Settings → Storage is applied here, before the database is opened.
  let restored = false
  try {
    restored = applyPendingRestore(app.getPath('userData'))
  } catch (e) {
    dialog.showErrorBox(tx('Backup not restored'), tx('The backup could not be applied: {error}', { error: (e as Error).message }) + '\n\n' + tx('Your current library was kept.'))
  }
  try {
    openDatabase()
    settleDefaultTheme()
    applyLanguage()
  } catch (e) {
    dialog.showErrorBox(
      tx('Shelf could not start'),
      `${tx('The local database could not be opened.')}\n\n${(e as Error).message}\n\n${tx('If this persists, reinstall Shelf. Your documents are not affected.')}`
    )
    app.quit()
    return
  }
  setTrustedOrigin(isTrustedUrl)
  hardenWebContents()
  Menu.setApplicationMenu(null)
  registerShelfProtocol()
  registerIpc()
  if (app.isPackaged && !process.env['SHELF_USER_DATA'] && process.platform === 'win32' && !app.isDefaultProtocolClient(SHELF_LINK_SCHEME)) {
    app.setAsDefaultProtocolClient(SHELF_LINK_SCHEME)
  }
  createWindow()
  // Documents passed on the command line ("Open with → Shelf").
  openFromOperatingSystem(process.argv)
  for (const argv of pendingLaunches.splice(0)) openFromOperatingSystem(argv)

  // Resume interrupted indexing and catch up with changes made while Shelf was closed.
  setTimeout(() => {
    if (getSettings().autoRefresh) scanner.enqueueAll()
    else scanner.kickIndexing()
    applyWatchSetting()
    resumeOcrJobs()
    scheduleUpdateChecks()
    if (restored) toast('success', tx('Backup restored.'))
  }, 1500)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('before-quit', () => {
  try {
    flushSidecars()
  } catch {
    /* best effort: the next change rewrites them */
  }
  stopUpdateChecks()
  shutdownOcr()
  scanner.shutdown()
  stopAllWatchers()
})

app.on('will-quit', () => {
  closeDatabase()
})
