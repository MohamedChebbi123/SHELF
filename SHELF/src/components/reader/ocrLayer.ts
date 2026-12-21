import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import type { OcrLayout } from '@shared/types'

export function useOcrLayout(documentId: number, page: number, revision?: number): OcrLayout | null {
  const [layout, setLayout] = useState<OcrLayout | null>(null)
  useEffect(() => {
    let alive = true
    let generation = 0
    setLayout(null)
    const load = () => {
      const request = ++generation
      void api('ocr:layout', documentId, page).then((value) => {
        if (alive && request === generation) setLayout(value)
      }).catch(() => undefined)
    }
    const off = window.shelf.on('ocr:page', (event) => {
      if (event.documentId === documentId && event.page === page) load()
    })
    load()
    return () => { alive = false; off() }
  }, [documentId, page, revision])
  return layout
}

interface Size { width: number; height: number }

/** OCR boxes use the image's own coordinate system. Translate them to the reader's display rotation. */
export function mountOcrText(root: HTMLElement, layout: OcrLayout, size: Size, rotation: number, native: HTMLElement[] = []): HTMLElement {
  const layer = document.createElement('div')
  layer.className = 'shelf-ocr-words'
  const angle = ((rotation % 360) + 360) % 360
  const sideways = angle === 90 || angle === 270
  const w = sideways ? size.height : size.width
  const h = sideways ? size.width : size.height
  const measure = document.createElement('canvas').getContext('2d')
  const nativeText = native.map((node) => ({ rect: node.getBoundingClientRect(), text: node.textContent?.trim().toLocaleLowerCase() ?? '' }))
  const targets = layout.words.length ? layout.words : layout.lines
  for (const line of targets) {
    if (!line.text.trim() || line.w <= 0 || line.h <= 0) continue
    const span = document.createElement('span')
    const font = Math.max(1, line.h * h)
    const text = line.text.trim()
    span.textContent = text + ' '
    span.dir = 'auto'
    let x = line.x
    let y = line.y
    if (angle === 90) [x, y] = [1 - y, x]
    else if (angle === 180) [x, y] = [1 - x, 1 - y]
    else if (angle === 270) [x, y] = [y, 1 - x]
    if (measure) measure.font = font + 'px sans-serif'
    const naturalWidth = measure?.measureText(text + ' ').width ?? line.w * w
    span.style.left = x * 100 + '%'
    span.style.top = y * 100 + '%'
    span.style.fontSize = font + 'px'
    span.style.height = font + 'px'
    span.style.transform = 'rotate(' + angle + 'deg) scaleX(' + (line.w * w / Math.max(1, naturalWidth)) + ')'
    layer.append(span)
  }
  root.append(layer)
  if (nativeText.length) {
    // Keep native selection targets when OCR finds the same text in the same place.
    for (const span of Array.from(layer.children)) {
      const rect = span.getBoundingClientRect()
      const text = span.textContent?.trim().toLocaleLowerCase()
      if (text && nativeText.some((entry) => entry.text && (entry.text.includes(text) || text.includes(entry.text)) &&
          rect.left < entry.rect.right && rect.right > entry.rect.left && rect.top < entry.rect.bottom && rect.bottom > entry.rect.top)) span.remove()
    }
  }
  return layer
}
