// A cheap content fingerprint, used to recognize a document that was moved or renamed outside Shelf.
// Hashing the size with the first and last 64 KB is enough to tell documents apart in practice (two different
// files rarely share their size, their beginning *and* their end), and costs two small reads whatever the size.
import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { open } from 'node:fs/promises'

const CHUNK = 64 * 1024

export function fingerprintOf(head: Uint8Array, tail: Uint8Array, size: number): string {
  return createHash('sha256').update(`shelf-fp-1:${size}:`).update(head).update(tail).digest('hex').slice(0, 32)
}

/** Fingerprint of a file already in memory. */
export function fingerprintBuffer(data: Uint8Array): string {
  const size = data.byteLength
  return fingerprintOf(data.subarray(0, Math.min(CHUNK, size)), data.subarray(Math.max(0, size - CHUNK)), size)
}

/** Fingerprint of a file on disk (reads at most 128 KB). Null when the file cannot be read. */
export function fingerprintFile(path: string): string | null {
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const size = fstatSync(fd).size
    const head = Buffer.alloc(Math.min(CHUNK, size))
    readSync(fd, head, 0, head.length, 0)
    const tail = Buffer.alloc(Math.min(CHUNK, size))
    readSync(fd, tail, 0, tail.length, Math.max(0, size - CHUNK))
    return fingerprintOf(head, tail, size)
  } catch {
    return null
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/** Same as fingerprintFile, without blocking the thread (for the main process). Null when the file cannot be read. */
export async function fingerprintFileAsync(path: string): Promise<string | null> {
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(path, 'r')
    const size = (await handle.stat()).size
    const head = Buffer.alloc(Math.min(CHUNK, size))
    await handle.read(head, 0, head.length, 0)
    const tail = Buffer.alloc(Math.min(CHUNK, size))
    await handle.read(tail, 0, tail.length, Math.max(0, size - CHUNK))
    return fingerprintOf(head, tail, size)
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => undefined)
  }
}
