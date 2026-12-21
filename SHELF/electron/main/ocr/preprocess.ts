import { createCanvas, type Canvas } from '@napi-rs/canvas'
import type { OcrBox } from '../../../shared/types'

/** Read common raster dimensions before handing compressed pixels to the native decoder. */
export function rasterPixels(bytes: Uint8Array): number | undefined {
  if (bytes.length < 26) return undefined
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return b.readUInt32BE(16) * b.readUInt32BE(20)
  if (b.toString('ascii', 0, 3) === 'GIF') return b.readUInt16LE(6) * b.readUInt16LE(8)
  if (b.toString('ascii', 0, 2) === 'BM') return b.readUInt32LE(14) === 12
    ? b.readUInt16LE(18) * b.readUInt16LE(20) : Math.abs(b.readInt32LE(18) * b.readInt32LE(22))
  if (b.length >= 30 && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8X') return (1 + b.readUIntLE(24, 3)) * (1 + b.readUIntLE(27, 3))
    if (chunk === 'VP8L') {
      const shape = b.readUInt32LE(21)
      return (1 + (shape & 0x3fff)) * (1 + ((shape >>> 14) & 0x3fff))
    }
    if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      return (b.readUInt16LE(26) & 0x3fff) * (b.readUInt16LE(28) & 0x3fff)
    }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2
    while (i + 8 < b.length && b[i] === 0xff) {
      if (b[i + 1] === 0xff) { i++; continue }
      const marker = b[i + 1]
      if (marker === 0xd9 || marker === 0xda) break
      const size = b.readUInt16BE(i + 2)
      if (size < 2) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return b.readUInt16BE(i + 5) * b.readUInt16BE(i + 7)
      i += size + 2
    }
  }
  return undefined
}

export function isBlank(canvas: Canvas): boolean {
  const thumb = createCanvas(192, 192)
  const ctx = thumb.getContext('2d')
  ctx.drawImage(canvas, 0, 0, 192, 192)
  const data = ctx.getImageData(0, 0, 192, 192).data
  const value = data[0] * 0.3 + data[1] * 0.59 + data[2] * 0.11
  let different = 0
  for (let i = 0; i < data.length; i += 4) {
    if (Math.abs(value - (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11)) > 18 && ++different >= 3) return false
  }
  return true
}

export function preprocess(canvas: Canvas, mode: 'gray' | 'threshold'): void {
  const ctx = canvas.getContext('2d')
  const { width, height } = canvas
  const bitmap = ctx.getImageData(0, 0, width, height)
  const pixels = bitmap.data
  const hist = new Uint32Array(256)
  for (let i = 0; i < pixels.length; i += 4) {
    const value = (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8
    pixels[i] = value
    hist[value]++
  }
  let low = 0, high = 255, n = 0
  const percentile = width * height * 0.015
  while (low < 255 && (n += hist[low]) < percentile) low++
  n = 0
  while (high > low && (n += hist[high]) < percentile) high--
  const invert = hist.slice(0, 96).reduce((sum, count) => sum + count, 0) > width * height * 0.62
  const factor = 255 / Math.max(28, high - low)
  const tiles = Math.ceil(width / 48)
  const tileMeans = new Float32Array(tiles * Math.ceil(height / 48))
  const tileCounts = new Uint16Array(tileMeans.length)
  if (mode === 'threshold') {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const t = Math.floor(y / 48) * tiles + Math.floor(x / 48)
      tileMeans[t] += pixels[(y * width + x) * 4]
      tileCounts[t]++
    }
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    const gray = pixels[i]
    let stretched = Math.max(0, Math.min(255, (gray - low) * factor))
    if (invert) stretched = 255 - stretched
    if (mode === 'threshold') {
      const t = Math.floor(y / 48) * tiles + Math.floor(x / 48)
      const mean = tileMeans[t] / tileCounts[t]
      stretched = (invert ? gray > mean + 13 : gray < mean - 13) ? 0 : 255
    }
    pixels[i] = pixels[i + 1] = pixels[i + 2] = stretched
  }
  // Ignore thin, nearly solid scanner borders without cropping or changing coordinates.
  const white = (x: number, y: number): void => {
    const i = (y * width + x) * 4
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 255
  }
  for (const horizontal of [true, false]) {
    const breadth = horizontal ? width : height
    const depth = horizontal ? height : width
    for (const reverse of [false, true]) {
      for (let offset = 0; offset < depth * 0.028; offset++) {
        const line = reverse ? depth - 1 - offset : offset
        let dark = 0
        for (let i = 0; i < breadth; i += 4) if (pixels[(horizontal ? line * width + i : i * width + line) * 4] < 36) dark++
        if (dark < Math.ceil(breadth / 4) * 0.92) break
        for (let i = 0; i < breadth; i++) white(horizontal ? i : line, horizontal ? line : i)
      }
    }
  }
  if (mode === 'threshold') {
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4
      if (pixels[i] === 0 && pixels[i - 4] && pixels[i + 4] && pixels[i - width * 4] && pixels[i + width * 4] &&
        pixels[i - width * 4 - 4] && pixels[i - width * 4 + 4] && pixels[i + width * 4 - 4] && pixels[i + width * 4 + 4]) white(x, y)
    }
  }
  ctx.putImageData(bitmap, 0, 0)
}

/** Horizontal projection of dark strokes estimates small skew without changing the original image. */
export function deskewAngle(canvas: Canvas): number {
  const height = Math.max(1, Math.round(240 * canvas.height / canvas.width))
  if (height > 480) return 0
  const small = createCanvas(240, height)
  const ctx = small.getContext('2d')
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  const pixels = ctx.getImageData(0, 0, small.width, small.height).data
  const points: Array<[number, number]> = []
  for (let y = 2; y < small.height - 2; y++) for (let x = 3; x < small.width - 3; x++) {
    if (pixels[(y * small.width + x) * 4] < 115) points.push([x - 120, y])
  }
  if (points.length < 20 || points.length > small.width * small.height * 0.3) return 0
  let best = 0, bestScore = 0, straight = 0
  for (const degrees of [0, -2, 2, -4, 4, -6, 6]) {
    const slope = Math.tan(degrees * Math.PI / 180)
    const rows = new Uint16Array(small.height + 100)
    for (const [x, y] of points) rows[Math.round(y + x * slope) + 50]++
    const score = rows.reduce((sum, n) => sum + n * n, 0)
    if (degrees === 0) straight = score
    if (score > bestScore) { best = degrees; bestScore = score }
  }
  return bestScore > straight * 1.12 ? best : 0
}

export function rotatedImage(original: Canvas, degrees: number): { image: Canvas; normalize: (box: OcrBox) => OcrBox } {
  const radians = degrees * Math.PI / 180
  const cos = Math.cos(radians), sin = Math.sin(radians)
  const w = original.width, h = original.height
  const image = degrees ? createCanvas(Math.round(Math.abs(cos) * w + Math.abs(sin) * h), Math.round(Math.abs(sin) * w + Math.abs(cos) * h)) : original
  if (degrees) {
    const ctx = image.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, image.width, image.height)
    ctx.translate(image.width / 2, image.height / 2)
    ctx.rotate(radians)
    ctx.drawImage(original, -w / 2, -h / 2)
  }
  const clamp = (n: number) => Math.max(0, Math.min(1, Math.round(n * 100000) / 100000))
  return { image, normalize: (box) => {
    const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]]
    const pts = corners.map(([x, y]) => [(cos * (x - image.width / 2) + sin * (y - image.height / 2)) / w + 0.5,
      (-sin * (x - image.width / 2) + cos * (y - image.height / 2)) / h + 0.5])
    const x = clamp(Math.min(...pts.map((p) => p[0]))), y = clamp(Math.min(...pts.map((p) => p[1])))
    return { ...box, x, y, w: clamp(Math.max(...pts.map((p) => p[0]))) - x, h: clamp(Math.max(...pts.map((p) => p[1]))) - y }
  } }
}
