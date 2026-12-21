import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { serveVideo } from '../electron/main/services/video'

test('local video streams byte ranges for seeking', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shelf-video-'))
  try {
    const file = join(dir, 'tutorial.webm')
    await writeFile(file, '0123456789')
    const read = (range: string) => serveVideo(file, new Request('shelf://video/1', { headers: { Range: range } }))
    const partial = await read('bytes=3-6')
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('Content-Range'), 'bytes 3-6/10')
    assert.equal(await partial.text(), '3456')
    assert.equal(await (await read('bytes=-2')).text(), '89')
    assert.equal(await (await read('bytes=7-')).text(), '789')
    assert.equal((await read('bytes=10-')).status, 416)
    const head = await serveVideo(file, new Request('shelf://video/1', { method: 'HEAD' }))
    assert.equal(head.headers.get('Content-Length'), '10')
    assert.equal(head.body, null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
