// In-app updates: only newer stable versions, check → download → ready → install, errors as sentences, the Linux
// check against the GitHub API, and automatic checks only when the user turned them on.
import { test, before, after, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { closeDatabase, openDatabase } from '../electron/main/db/database'
import { setSettings } from '../electron/main/services/settings'
import {
  backendKind,
  checkForUpdates,
  debBackend,
  downloadUpdate,
  getUpdateStatus,
  githubBackend,
  installUpdate,
  isNewerVersion,
  openUpdatePage,
  parseLinuxManifest,
  RELEASES_PAGE,
  scheduleUpdateChecks,
  setUpdateBackend,
  stopUpdateChecks,
  type DebDeps,
  type UpdateBackend
} from '../electron/main/services/updater'

let userData: string
before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-updater-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})
after(() => {
  stopUpdateChecks()
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})
beforeEach(() => setSettings({ checkUpdates: false }))

const until = async (check: () => Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 5))
  }
  throw new Error('timed out')
}

/** A Windows-like backend: finds `latest` when it is newer than 1.0.0, downloads in steps. */
function fakeInstaller(latest: string | null) {
  const calls = { check: 0, download: 0, install: 0 }
  const backend: UpdateBackend = {
    canInstall: true,
    async check() {
      calls.check++
      return latest && isNewerVersion(latest, '1.0.0') ? latest : null
    },
    async download(onProgress) {
      calls.download++
      for (const p of [10.4, 55.9, 100]) {
        await new Promise((r) => setTimeout(r, 2))
        onProgress(p)
      }
    },
    install() {
      calls.install++
    }
  }
  return { backend, calls }
}

test('only newer stable versions count as updates', () => {
  assert.equal(isNewerVersion('0.9.0', '0.8.0'), true)
  assert.equal(isNewerVersion('v1.0.0', '0.9.9'), true)
  assert.equal(isNewerVersion('0.10.0', '0.9.0'), true, 'numbers, not text')
  assert.equal(isNewerVersion('0.8.0', '0.8.0'), false)
  assert.equal(isNewerVersion('0.7.0', '0.8.0'), false, 'never an older version')
  assert.equal(isNewerVersion('0.9.0-beta.1', '0.8.0'), false, 'never a pre-release')
  assert.equal(isNewerVersion('0.9.0', '0.9.0-beta.1'), true)
  assert.equal(isNewerVersion('latest', '0.8.0'), false)
})

test('a newer version is downloaded and then installed only on request', async () => {
  const { backend, calls } = fakeInstaller('1.2.0')
  setUpdateBackend(backend)
  await assert.rejects(installUpdate(), /No update is ready to install\./)
  const found = await checkForUpdates()
  assert.equal(found.state, 'downloading', 'the download starts as soon as a newer version is found')
  assert.equal(found.version, '1.2.0')
  await until(async () => (await getUpdateStatus()).state === 'ready')
  const ready = await getUpdateStatus()
  assert.equal(ready.percent, 100)
  assert.equal(calls.download, 1)
  assert.equal(calls.install, 0, 'nothing is installed until the user restarts or quits')
  assert.equal((await checkForUpdates()).state, 'ready', 'checking again does not download again')
  assert.equal(calls.check, 1)
  await installUpdate()
  assert.equal(calls.install, 1)
})

test('when this is the latest version, nothing is downloaded', async () => {
  const { backend, calls } = fakeInstaller('1.0.0')
  setUpdateBackend(backend)
  const r = await checkForUpdates()
  assert.equal(r.state, 'none')
  assert.ok(r.checkedAt)
  assert.equal(calls.download, 0)
})

test('a failed check or download is reported as a sentence and can be retried', async () => {
  setUpdateBackend({
    canInstall: true,
    check: () => Promise.reject(new Error('ENOTFOUND api.github.com'))
  })
  const r = await checkForUpdates()
  assert.equal(r.state, 'error')
  assert.equal(r.error, 'Shelf could not check for updates. Check your internet connection and try again.')

  const { backend } = fakeInstaller('2.0.0')
  backend.download = () => Promise.reject(new Error('sha512 checksum mismatch'))
  setUpdateBackend(backend)
  await checkForUpdates()
  await until(async () => (await getUpdateStatus()).state === 'error')
  assert.equal((await getUpdateStatus()).error, 'The update could not be downloaded. Try again later.')
  backend.download = async (p) => p(100)
  await checkForUpdates()
  await until(async () => (await getUpdateStatus()).state === 'ready')
})

test('without an updater (development run), updates are reported as unsupported', async () => {
  setUpdateBackend(null)
  assert.equal((await getUpdateStatus()).state, 'unsupported')
  assert.equal((await checkForUpdates()).state, 'unsupported')
})

test('Linux: the GitHub API says whether a newer release exists; only its own release pages are opened', async () => {
  const answers: unknown[] = []
  const requested: string[] = []
  const fetchJson = async (url: string) => {
    requested.push(url)
    const body = answers.shift()
    return body === 503 ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => body }
  }
  const backend = githubBackend(fetchJson)
  setUpdateBackend(backend)
  const opened: string[] = []
  const original = shell.openExternal
  ;(shell as { openExternal: (u: string) => Promise<void> }).openExternal = async (u) => void opened.push(u)
  try {
    answers.push({ tag_name: 'v9.1.0', html_url: `${RELEASES_PAGE}/tag/v9.1.0` })
    const r = await checkForUpdates()
    assert.equal(r.state, 'available', 'no download on Linux')
    assert.equal(r.version, '9.1.0')
    assert.equal(r.canInstall, false)
    assert.equal(requested[0], 'https://api.github.com/repos/MohamedChebbi123/SHELF/releases/latest')
    await openUpdatePage()
    assert.deepEqual(opened, [`${RELEASES_PAGE}/tag/v9.1.0`])

    setUpdateBackend(backend)
    answers.push({ tag_name: 'v9.2.0', html_url: 'https://example.com/fake-download' })
    await checkForUpdates()
    await openUpdatePage()
    assert.equal(opened[1], RELEASES_PAGE, 'a link outside the releases page is not followed')

    setUpdateBackend(backend)
    answers.push({ tag_name: 'v9.3.0-rc.1', html_url: `${RELEASES_PAGE}/tag/v9.3.0-rc.1`, prerelease: true })
    assert.equal((await checkForUpdates()).state, 'none')
    answers.push(503)
    assert.equal((await checkForUpdates()).state, 'error')
  } finally {
    ;(shell as { openExternal: typeof original }).openExternal = original
  }
})

test('Windows and AppImage copies install updates; .deb and .rpm copies link to the download page', () => {
  assert.equal(backendKind('win32', true, {}), 'install')
  assert.equal(backendKind('linux', true, { APPIMAGE: '/home/ana/Apps/Shelf-0.11.0-Linux-x64.AppImage' }), 'install')
  assert.equal(backendKind('linux', true, {}), 'page', 'installed from a .deb or .rpm')
  assert.equal(backendKind('linux', true, { APPIMAGE: '' }), 'page')
  assert.equal(backendKind('linux', false, { APPIMAGE: '/tmp/x.AppImage' }), null, 'development runs never update')
  assert.equal(backendKind('win32', false, {}), null)
  assert.equal(backendKind('win32', false, { SHELF_UPDATE_TEST_URL: 'http://127.0.0.1:8123' }), 'install')
  assert.equal(backendKind('darwin', true, {}), null)
})

test('automatic checks run only while the setting is on', async () => {
  // The check itself is asynchronous: let it finish after each simulated wait (setImmediate is not mocked).
  const settle = () => new Promise((r) => setImmediate(r))
  const { backend, calls } = fakeInstaller(null)
  setUpdateBackend(backend)
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    scheduleUpdateChecks()
    mock.timers.tick(7 * 60 * 60 * 1000)
    await settle()
    assert.equal(calls.check, 0, 'off by default: Shelf never contacts GitHub')

    setSettings({ checkUpdates: true })
    scheduleUpdateChecks(true)
    mock.timers.tick(3000)
    await settle()
    assert.equal(calls.check, 1, 'turning it on checks a few seconds later')
    mock.timers.tick(6 * 60 * 60 * 1000)
    await settle()
    assert.equal(calls.check, 2, 'then every 6 hours')

    setSettings({ checkUpdates: false })
    scheduleUpdateChecks()
    mock.timers.tick(24 * 60 * 60 * 1000)
    await settle()
    assert.equal(calls.check, 2, 'turning it off stops the checks')
  } finally {
    stopUpdateChecks()
    mock.timers.reset()
  }
})

test('a .deb copy installs updates itself when dpkg and pkexec exist, otherwise it links to the page', () => {
  const both = { dpkg: true, pkexec: true }
  assert.equal(backendKind('linux', true, {}, both), 'deb')
  assert.equal(backendKind('linux', true, {}, { dpkg: true, pkexec: false }), 'page', 'no password prompt: page only')
  assert.equal(backendKind('linux', true, {}, { dpkg: false, pkexec: true }), 'page', '.rpm systems')
  assert.equal(backendKind('linux', true, { APPIMAGE: '/x.AppImage' }, both), 'install', 'an AppImage updates itself')
  assert.equal(backendKind('linux', false, {}, both), null)
})

const sha = (buf: Buffer): string => createHash('sha512').update(buf).digest('base64')
const manifest = (version: string, buf: Buffer, name = `Shelf-${version}-Linux-x64.deb`): string =>
  `version: ${version}\nfiles:\n  - url: Shelf-${version}-x86_64.AppImage\n    sha512: ${'A'.repeat(86)}==\n    size: 5\n` +
  `  - url: ${name}\n    sha512: ${sha(buf)}\n    size: ${buf.length}\npath: x\nreleaseDate: '2026-01-01'\n`

test('latest-linux.yml: only a well-formed Shelf .deb entry is accepted', () => {
  const buf = Buffer.from('package')
  const ok = parseLinuxManifest(manifest('1.2.0', buf))
  assert.equal(ok?.version, '1.2.0')
  assert.equal(ok?.deb.url, 'Shelf-1.2.0-Linux-x64.deb')
  assert.equal(ok?.deb.size, buf.length)
  assert.equal(parseLinuxManifest(manifest('1.2.0', buf, '../../evil.deb')), null, 'no other file names')
  assert.equal(parseLinuxManifest(manifest('1.2.0', buf, 'Shelf-1.3.0-Linux-x64.deb')), null, 'file version must match')
  assert.equal(parseLinuxManifest(manifest('1.2.0', buf).replace(/sha512: [^\n]+\n {4}size: 7/, 'sha512: nothash\n    size: 7')), null)
  assert.equal(parseLinuxManifest('version: latest\nfiles: []\n'), null)
  assert.equal(parseLinuxManifest(''), null)
})

function debDeps(version: string, payload: Buffer, served: Buffer = payload, hold: Promise<void> = Promise.resolve()) {
  const calls = { urls: [] as string[], installed: [] as Array<[string, string]>, restarted: 0, installError: null as Error | null }
  const deps: DebDeps = {
    dir: join(userData, 'deb-cache'),
    fetchText: async (url) => {
      calls.urls.push(url)
      return manifest(version, payload)
    },
    fetchBody: async (url) => {
      calls.urls.push(url)
      const half = Math.floor(served.length / 2)
      return (async function* () {
        yield served.subarray(0, half)
        await hold
        yield served.subarray(half)
      })()
    },
    installPackage: async (file, hex) => {
      calls.installed.push([file, hex])
      if (calls.installError) throw calls.installError
    },
    restart: () => {
      calls.restarted++
    }
  }
  return { deps, calls }
}

test('.deb: the update waits for a click, downloads with progress, and installs only on request', async () => {
  const payload = Buffer.alloc(4000, 7)
  let release!: () => void
  const { deps, calls } = debDeps('1.2.0', payload, payload, new Promise<void>((r) => (release = r)))
  setUpdateBackend(debBackend(deps))
  const found = await checkForUpdates()
  assert.equal(found.state, 'available', 'no download until the user clicks Download')
  assert.equal(found.autoDownload, false)
  assert.equal(found.installOnQuit, false)
  assert.equal(found.canInstall, true)
  assert.deepEqual(calls.urls, ['https://github.com/MohamedChebbi123/SHELF/releases/latest/download/latest-linux.yml'])
  await assert.rejects(installUpdate(), /No update is ready to install\./)

  const started = await downloadUpdate()
  assert.equal(started.state, 'downloading')
  await until(async () => (await getUpdateStatus()).percent === 50)
  assert.equal((await getUpdateStatus()).state, 'downloading', 'half of the file is in: the progress bar shows 50%')
  release()
  await until(async () => (await getUpdateStatus()).state === 'ready')
  assert.equal((await getUpdateStatus()).percent, 100)
  assert.equal(calls.urls[1], 'https://github.com/MohamedChebbi123/SHELF/releases/download/v1.2.0/Shelf-1.2.0-Linux-x64.deb')
  const file = join(deps.dir, 'Shelf-1.2.0-Linux-x64.deb')
  assert.ok(readFileSync(file).equals(payload))
  assert.deepEqual(readdirSync(deps.dir), ['Shelf-1.2.0-Linux-x64.deb'], 'no .part file is left')
  assert.equal(calls.installed.length, 0, 'nothing is installed until the user clicks Install')

  await installUpdate()
  assert.deepEqual(calls.installed, [[file, Buffer.from(sha(payload), 'base64').toString('hex')]])
  assert.equal(calls.restarted, 1)
})

test('.deb: a download with a wrong checksum or size is deleted and reported', async () => {
  const payload = Buffer.alloc(4000, 7)
  for (const served of [Buffer.alloc(4000, 8), Buffer.alloc(3999, 7), Buffer.alloc(4001, 7)]) {
    const { deps } = debDeps('1.2.0', payload, served)
    setUpdateBackend(debBackend(deps))
    await checkForUpdates()
    await downloadUpdate()
    await until(async () => (await getUpdateStatus()).state === 'error')
    assert.equal((await getUpdateStatus()).error, 'The update could not be downloaded. Try again later.')
    assert.deepEqual(readdirSync(deps.dir), [], 'nothing is kept')
    await assert.rejects(installUpdate(), /No update is ready to install\./)
  }
})

test('.deb: cancelling the password prompt keeps the update ready; a failed install says so', async () => {
  const payload = Buffer.alloc(100, 1)
  const { deps, calls } = debDeps('1.2.0', payload)
  setUpdateBackend(debBackend(deps))
  await checkForUpdates()
  await downloadUpdate()
  await until(async () => (await getUpdateStatus()).state === 'ready')

  calls.installError = new Error('cancelled')
  await assert.rejects(installUpdate(), /The installation was cancelled\./)
  assert.equal((await getUpdateStatus()).state, 'ready', 'the user can try again')
  assert.equal(calls.restarted, 0)

  calls.installError = new Error('E: dpkg was interrupted')
  await assert.rejects(installUpdate(), /The update could not be installed\. Try again later\./)
  assert.equal((await getUpdateStatus()).state, 'ready')

  calls.installError = null
  await installUpdate()
  assert.equal(calls.restarted, 1)
})

test('.deb: a package that changed on disk after the download is never handed to the installer', async () => {
  const payload = Buffer.alloc(100, 1)
  const { deps, calls } = debDeps('1.2.0', payload)
  setUpdateBackend(debBackend(deps))
  await checkForUpdates()
  await downloadUpdate()
  await until(async () => (await getUpdateStatus()).state === 'ready')
  rmSync(join(deps.dir, 'Shelf-1.2.0-Linux-x64.deb'))
  await assert.rejects(installUpdate(), /No update is ready to install\./)
  assert.equal(calls.installed.length, 0)
})
