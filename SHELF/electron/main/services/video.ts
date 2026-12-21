import { open } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { VIDEO_MIME } from '../../../shared/types'

function videoRange(value: string, size: number): [number, number] | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value)
  if (!match || size === 0 || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end ? [start, end] : null
}

export async function serveVideo(file: string, request: Request): Promise<Response> {
  const mime = VIDEO_MIME[extname(file).toLowerCase()]
  if (!mime) return new Response(null, { status: 404 })
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
  }

  const handle = await open(file, 'r').catch(() => null)
  if (!handle) return new Response(null, { status: 404 })
  let streaming = false
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) return new Response(null, { status: 404 })
    const { size } = stat
    const range = request.headers.get('range')
    const bounds = range ? videoRange(range, size) : null
    const headers = new Headers({ 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' })
    if (range && !bounds) {
      headers.set('Content-Range', `bytes */${size}`)
      return new Response(null, { status: 416, headers })
    }
    const [start, end] = bounds ?? [0, size - 1]
    headers.set('Content-Length', String(end - start + 1))
    if (bounds) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
    const status = bounds ? 206 : 200
    if (request.method === 'HEAD' || size === 0) return new Response(null, { status, headers })
    const stream = handle.createReadStream({ start, end })
    streaming = true
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers })
  } finally {
    if (!streaming) await handle.close()
  }
}
