// Every request channel the renderer can call must be allowed by the preload bridge and handled by the main
// process. A missing entry otherwise only shows up at run time ("Blocked IPC channel").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { INVOKE_CHANNELS } from '../shared/ipc'

const root = join(import.meta.dirname, '..')

test('every InvokeMap channel is allowed by the preload bridge and handled in the main process', () => {
  const ipc = readFileSync(join(root, 'shared/ipc.ts'), 'utf8')
  const map = ipc.slice(ipc.indexOf('export interface InvokeMap'), ipc.indexOf('\n}', ipc.indexOf('export interface InvokeMap')))
  const declared = [...map.matchAll(/^\s+'([\w-]+:[\w-]+)':/gm)].map((m) => m[1]).sort()
  assert.ok(declared.length > 50, 'InvokeMap was parsed')
  assert.deepEqual([...new Set(INVOKE_CHANNELS)].sort(), declared, 'INVOKE_CHANNELS lists exactly the InvokeMap channels')

  const register = readFileSync(join(root, 'electron/main/ipc/register.ts'), 'utf8')
  const handled = new Set([...register.matchAll(/handle\(\s*'([\w-]+:[\w-]+)'/g)].map((m) => m[1]))
  assert.deepEqual(declared.filter((c) => !handled.has(c)), [], 'channels without a handler')
})
