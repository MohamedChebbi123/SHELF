import type { PDFPageProxy } from 'pdfjs-dist'

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export interface PageAnalysis {
  characters: number
  textCoverage: number
  imageCoverage: number
  invalidRatio: number
}

export function needsRecognition(page: PageAnalysis): boolean {
  if (page.characters === 0 || page.invalidRatio > 0.14) return true
  return page.imageCoverage >= 0.18 && (page.characters < 150 || page.textCoverage < 0.16)
}

export async function analyzePdfPage(page: PDFPageProxy): Promise<PageAnalysis> {
  const viewport = page.getViewport({ scale: 1 })
  const { width, height } = viewport
  const text = await page.getTextContent()
  const occupied = new Set<number>()
  let characters = 0
  let invalid = 0
  for (const item of text.items) {
    if (!('str' in item)) continue
    const chars = item.str.replace(/\s/g, '')
    characters += chars.length
    invalid += (chars.match(/[\u0000-\u001f\ufffd\ue000-\uf8ff]/g) ?? []).length
    if (!chars) continue
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
    const row = Math.max(0, Math.min(9, Math.floor(y * 10 / height)))
    const col = Math.max(0, Math.min(9, Math.floor(x * 10 / width)))
    for (let i = col; i <= Math.min(9, col + Math.floor(item.width * 10 / width)); i++) occupied.add(row * 10 + i)
  }
  const textCoverage = occupied.size / 100
  if (!characters || invalid / characters > 0.14) return { characters, textCoverage, invalidRatio: invalid / Math.max(1, characters), imageCoverage: 0 }

  const { OPS, Util } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const operations = await page.getOperatorList()
  let matrix: Matrix = IDENTITY
  const stack: Matrix[] = []
  const images = new Set<number>()
  for (let i = 0; i < operations.fnArray.length; i++) {
    const op = operations.fnArray[i]
    if (op === OPS.save) stack.push(matrix)
    else if (op === OPS.restore) matrix = stack.pop() ?? IDENTITY
    else if (op === OPS.transform) matrix = Util.transform(matrix, operations.argsArray[i]) as Matrix
    else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintImageMaskXObject ||
      op === OPS.paintInlineImageXObjectGroup || op === OPS.paintImageXObjectRepeat || op === OPS.paintImageMaskXObjectRepeat) {
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => viewport.convertToViewportPoint(
        matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]
      ))
      const xs = corners.map(([x]) => x)
      const ys = corners.map(([, y]) => y)
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
      for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
        const x = (c + 0.5) * width / 10, y = (r + 0.5) * height / 10
        if (x >= left && x <= right && y >= top && y <= bottom) images.add(r * 10 + c)
      }
    }
  }
  return { characters, textCoverage, invalidRatio: invalid / Math.max(1, characters), imageCoverage: images.size / 100 }
}
