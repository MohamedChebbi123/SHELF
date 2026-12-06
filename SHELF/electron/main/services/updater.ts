// In-app updates (0.9.0). This is the only network access in Shelf, and it only happens when the user asks for it:
// automatic checks are off until turned on in Settings, and "Check now" is an explicit request. Shelf asks GitHub
// whether a newer release exists and sends nothing else. Only newer versions are ever offered or installed.
//
// Windows (NSIS installer) and Linux AppImage (0.11.0): electron-updater downloads the new version from the GitHub
// release, checks its SHA-512 against the release's latest.yml (latest-linux.yml for the AppImage), and installs it
// when Shelf quits or when the user clicks "Restart now". An AppImage is one file the user owns, so the new file
// simply replaces it.
// Linux .deb and .rpm: Shelf cannot replace a system package itself, so it only says that a newer version exists
// and opens its download page.
import { app, session, shell } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { broadcast } from '../events'
import { getSettings } from './settings'
import { t as tx } from '../../../shared/i18n'
import type { UpdateStatus } from '../../../shared/types'

/** GitHub repository the releases come from (also in package.json → build.publish). */
export const RELEASES_REPO = 'MohamedChebbi123/SHELF'
export const RELEASES_PAGE = `https://github.com/${RELEASES_REPO}/releases`
/** Automatic checks: shortly after start (or after the user turns them on), then every 6 hours. */
const FIRST_CHECK_MS = 20_000
const INTERVAL_MS = 6 * 60 * 60 * 1000

/** What the updater needs from electron-updater or the GitHub API; replaced in tests. */
export interface UpdateBackend {
  /** True when this backend downloads and installs updates; false when it only links to the download page. */
  canInstall: boolean
  /** The newer version available, or null when the running version is the latest. */
  check(): Promise<string | null>
  /** Downloads the version found by check(), reporting progress 0..100. */
  download?(onProgress: (percent: number) => void): Promise<void>
  /** Quits Shelf and installs the downloaded version, then starts it again. */
  install?(): void
  /** Where the newer version can be downloaded by hand. */
  downloadPage?(): string
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/

/** True when `candidate` is a newer stable version than `current`. Pre-releases are never offered. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = SEMVER.exec(candidate.trim())
  const b = SEMVER.exec(current.trim())
  if (!a || !b || a[4]) return false
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i])
    if (d !== 0) return d > 0
  }
  // Same numbers: a stable release is newer than a pre-release of it (0.9.0 > 0.9.0-beta.1).
  return Boolean(b[4])
}

/**
 * Windows and AppImage: electron-updater, reading latest.yml / latest-linux.yml from the GitHub release (see
 * package.json → build.publish). On Linux it picks its AppImage updater from the APPIMAGE variable.
 */
async function electronUpdaterBackend(): Promise<UpdateBackend> {
  // electron-updater is CommonJS: imported dynamically, its exports (getters) are only on `default`.
  const mod = (await import('electron-updater')) as typeof import('electron-updater') & { default?: typeof import('electron-updater') }
  const autoUpdater = mod.default?.autoUpdater ?? mod.autoUpdater
  autoUpdater.autoDownload = false // downloadUpdate() is called by Shelf right after a newer version is found
  // Installed copies install a downloaded update when Shelf quits; a development run never installs anything.
  autoUpdater.autoInstallOnAppQuit = app.isPackaged
  autoUpdater.allowDowngrade = false
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = null
  // Development only: SHELF_UPDATE_TEST_URL points the updater at a local folder served over HTTP (latest.yml + installer).
  const testUrl = process.env.SHELF_UPDATE_TEST_URL
  if (!app.isPackaged && testUrl) {
    // An installed copy reads resources/app-update.yml (written by electron-builder); a development run needs its own.
    const config = join(app.getPath('userData'), 'dev-app-update.yml')
    writeFileSync(config, `provider: generic\nurl: ${JSON.stringify(testUrl)}\nupdaterCacheDirName: shelf-updater-test\n`)
    autoUpdater.updateConfigPath = config
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.setFeedURL({ provider: 'generic', url: testUrl })
  }
  return {
    canInstall: true,
    async check() {
      const r = await autoUpdater.checkForUpdates()
      const version = r?.updateInfo.version
      return version && isNewerVersion(version, app.getVersion()) ? version : null
    },
    async download(onProgress) {
      const listener = (p: { percent: number }): void => onProgress(p.percent)
      autoUpdater.on('download-progress', listener)
      try {
        await autoUpdater.downloadUpdate()
      } finally {
        autoUpdater.off('download-progress', listener)
      }
    },
    install() {
      // Windows: silent, the installer reuses the folder chosen at the first install. AppImage: the new file
      // replaces the running one. Then Shelf starts again.
      autoUpdater.quitAndInstall(true, true)
    }
  }
}

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

/**
 * The update check's own session. The default session cancels every request that is not local to the app (see
 * hardenWebContents in index.ts), and pages can never use this one. electron-updater likewise uses its own session.
 */
const updateSession = (): Electron.Session => session.fromPartition('shelf-updates', { cache: false })

/** Linux packages (.deb, .rpm): asks the GitHub API for the latest release and links to its page. */
export function githubBackend(fetchJson: Fetch = (url, init) => updateSession().fetch(url, init)): UpdateBackend {
  let page = RELEASES_PAGE
  return {
    canInstall: false,
    async check() {
      const res = await fetchJson(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Shelf-update-check' }
      })
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
      const release = (await res.json()) as { tag_name?: unknown; html_url?: unknown; draft?: unknown; prerelease?: unknown }
      const tag = typeof release.tag_name === 'string' ? release.tag_name : ''
      if (release.draft || release.prerelease || !isNewerVersion(tag, app.getVersion())) return null
      // Only ever open a page of this repository's releases.
      page = typeof release.html_url === 'string' && release.html_url.startsWith(`${RELEASES_PAGE}/`) ? release.html_url : RELEASES_PAGE
      return tag.replace(/^v/, '')
    },
    downloadPage: () => page
  }
}

export type BackendKind = 'install' | 'page' | null

/**
 * How this copy of Shelf updates: 'install' (downloads and installs: the Windows installer, a Linux AppImage),
 * 'page' (Linux .deb or .rpm: links to the download page) or null (development runs, other systems).
 * The AppImage runtime sets APPIMAGE to the path of the running .AppImage file.
 */
export function backendKind(platform: NodeJS.Platform, packaged: boolean, env: NodeJS.ProcessEnv): BackendKind {
  if (platform === 'win32' && (packaged || env.SHELF_UPDATE_TEST_URL)) return 'install'
  if (platform === 'linux' && packaged) return env.APPIMAGE ? 'install' : 'page'
  return null
}

let backend: UpdateBackend | null | undefined
let backendLoading: Promise<UpdateBackend | null> | null = null
let status: UpdateStatus = { state: 'idle', current: app.getVersion(), version: null, percent: null, canInstall: false, checkedAt: null, error: null }
let timer: NodeJS.Timeout | null = null

/** Tests: use this backend instead of electron-updater / GitHub (null = updates not supported). */
export function setUpdateBackend(b: UpdateBackend | null): void {
  backend = b
  backendLoading = null
  status = { state: 'idle', current: app.getVersion(), version: null, percent: null, canInstall: b?.canInstall ?? false, checkedAt: null, error: null }
}

async function getBackend(): Promise<UpdateBackend | null> {
  if (backend !== undefined) return backend
  backendLoading ??= (async () => {
    // Updates replace the installed program, so only installed builds update (a development run never does,
    // unless SHELF_UPDATE_TEST_URL is set for testing).
    const kind = backendKind(process.platform, app.isPackaged, process.env)
    return kind === 'install' ? electronUpdaterBackend() : kind === 'page' ? githubBackend() : null
  })()
  try {
    backend = await backendLoading
  } catch (e) {
    console.warn('[shelf] updater unavailable', e)
    backend = null
  }
  return backend
}

function setStatus(patch: Partial<UpdateStatus>): void {
  status = { ...status, ...patch }
  broadcast('update:status', status)
}

export async function getUpdateStatus(): Promise<UpdateStatus> {
  const b = await getBackend()
  return b ? { ...status, canInstall: b.canInstall } : { ...status, state: 'unsupported', canInstall: false }
}

/** Looks for a newer version. When one is found, Windows starts downloading it in the background. */
export async function checkForUpdates(): Promise<UpdateStatus> {
  const b = await getBackend()
  if (!b) return getUpdateStatus()
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return status
  setStatus({ state: 'checking', error: null, canInstall: b.canInstall })
  let version: string | null
  try {
    version = await b.check()
  } catch (e) {
    console.warn('[shelf] update check failed', e)
    setStatus({ state: 'error', error: tx('Shelf could not check for updates. Check your internet connection and try again.'), checkedAt: Date.now() })
    return status
  }
  if (!version) {
    setStatus({ state: 'none', version: null, percent: null, checkedAt: Date.now() })
    return status
  }
  setStatus({ state: 'available', version, percent: null, checkedAt: Date.now() })
  if (b.download) void download(b)
  return status
}

async function download(b: UpdateBackend): Promise<void> {
  setStatus({ state: 'downloading', percent: 0 })
  let shown = 0
  try {
    await b.download!((p) => {
      const percent = Math.max(0, Math.min(100, Math.floor(p)))
      if (percent !== shown) {
        shown = percent
        setStatus({ percent })
      }
    })
    setStatus({ state: 'ready', percent: 100 })
  } catch (e) {
    console.warn('[shelf] update download failed', e)
    setStatus({ state: 'error', percent: null, error: tx('The update could not be downloaded. Try again later.') })
  }
}

/** Restarts into the downloaded version (Windows, AppImage). */
export async function installUpdate(): Promise<void> {
  const b = await getBackend()
  if (status.state !== 'ready' || !b?.install) throw new Error(tx('No update is ready to install.'))
  b.install()
}

/** Opens the download page of the newer version (.deb, .rpm), or the list of releases. */
export async function openUpdatePage(): Promise<void> {
  const b = await getBackend()
  await shell.openExternal(b?.downloadPage?.() ?? RELEASES_PAGE)
}

/** Starts or stops the automatic checks to match the setting; `soon` checks a few seconds from now. */
export function scheduleUpdateChecks(soon = false): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!getSettings().checkUpdates) return
  const tick = (): void => {
    void checkForUpdates()
    timer = setTimeout(tick, INTERVAL_MS)
  }
  timer = setTimeout(tick, soon ? 3000 : FIRST_CHECK_MS)
}

export function stopUpdateChecks(): void {
  if (timer) clearTimeout(timer)
  timer = null
}
