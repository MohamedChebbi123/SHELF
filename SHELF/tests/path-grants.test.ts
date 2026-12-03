// S1: folders:add and docs:addFiles accept only paths the user provided (a drop), registered by the preload.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clearGrants, grantPath, GRANT_TTL_MS, takeGrants } from '../electron/main/pathGrants'
import { EVENT_CHANNELS, INVOKE_CHANNELS, PATH_GRANT_CHANNEL, SEND_CHANNELS } from '../shared/ipc'

const root = join(import.meta.dirname, '..')
const T = 1_000_000

beforeEach(clearGrants)

test('a path is accepted only after it was granted, once, and before the grant expires', () => {
  const p = join(root, 'Books', 'a.pdf')
  assert.equal(takeGrants([p], T), false, 'never granted')
  grantPath(p, T)
  assert.equal(takeGrants([p], T + 1000), true)
  assert.equal(takeGrants([p], T + 1001), false, 'single use')
  grantPath(p, T)
  assert.equal(takeGrants([p], T + GRANT_TTL_MS + 1), false, 'expired')
})

test('several paths are accepted together or not at all', () => {
  const a = join(root, 'a.pdf')
  const b = join(root, 'b.pdf')
  grantPath(a, T)
  assert.equal(takeGrants([a, b], T), false)
  assert.equal(takeGrants([a], T), true, 'a failed request used nothing up')
})

test('the same path written differently matches its grant', () => {
  grantPath(join(root, 'Folder') + '/', T)
  assert.equal(takeGrants([join(root, 'x', '..', 'Folder')], T), true)
  if (process.platform === 'win32') {
    grantPath(join(root, 'Folder'), T)
    assert.equal(takeGrants([join(root, 'FOLDER')], T), true, 'Windows paths are case-insensitive')
  }
})

test('the grant channel is reachable only from the preload, and both add channels check grants', () => {
  for (const list of [INVOKE_CHANNELS, SEND_CHANNELS, EVENT_CHANNELS] as string[][]) assert.ok(!list.includes(PATH_GRANT_CHANNEL))
  const preload = readFileSync(join(root, 'electron/preload/index.ts'), 'utf8')
  assert.match(preload, /getPathForFile\(file\)[\s\S]{0,80}sendSync\(PATH_GRANT_CHANNEL, path\)/)
  const register = readFileSync(join(root, 'electron/main/ipc/register.ts'), 'utf8')
  for (const channel of ['folders:add', 'docs:addFiles']) {
    const at = register.indexOf(`handle('${channel}'`)
    assert.ok(at > 0)
    assert.match(register.slice(at, at + 300), /if \(!takeGrants\(/, `${channel} checks grants before adding`)
  }
  assert.match(register, /ipcMain\.on\(PATH_GRANT_CHANNEL, \(event, raw\) => \{\s*try \{\s*verify\(event\)/, 'grants come from trusted frames only')
})
