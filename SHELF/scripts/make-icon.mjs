// Renders Shelf's app icon (build/icon.png, 512×512) with @napi-rs/canvas — no external image tools needed.
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const S = 512
const c = createCanvas(S, S)
const g = c.getContext('2d')

function rr(x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}

// Background tile: deep charcoal with a subtle vertical gradient.
const bg = g.createLinearGradient(0, 0, 0, S)
bg.addColorStop(0, '#26262b')
bg.addColorStop(1, '#141416')
rr(24, 24, S - 48, S - 48, 104)
g.fillStyle = bg
g.fill()

// Three book spines on a shelf.
const books = [
  { x: 132, w: 62, h: 250, color: '#d9a55a' },
  { x: 204, w: 54, h: 214, color: '#ece6da' },
  { x: 268, w: 66, h: 236, color: '#c8913f' }
]
const base = 382
for (const b of books) {
  rr(b.x, base - b.h, b.w, b.h, 10)
  g.fillStyle = b.color
  g.fill()
  g.fillStyle = 'rgba(0,0,0,0.14)'
  g.fillRect(b.x + 10, base - b.h + 34, b.w - 20, 6)
  g.fillRect(b.x + 10, base - 58, b.w - 20, 6)
}
// Leaning book.
g.save()
g.translate(348, base)
g.rotate(0.28)
rr(0, -228, 56, 228, 10)
g.fillStyle = '#8b95a7'
g.fill()
g.fillStyle = 'rgba(0,0,0,0.14)'
g.fillRect(10, -196, 36, 6)
g.restore()
// Shelf plank.
rr(104, base, 304, 22, 8)
g.fillStyle = '#f2ede4'
g.fill()

const out = resolve(import.meta.dirname, '../build')
mkdirSync(out, { recursive: true })
writeFileSync(resolve(out, 'icon.png'), await c.encode('png'))
console.log('wrote build/icon.png')
