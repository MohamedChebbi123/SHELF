import { createCanvas } from '@napi-rs/canvas'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function writePdfFixtures(dir) {
  const png = createCanvas(1200, 840)
  const ctx = png.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 840)
  ctx.fillStyle = '#111'
  ctx.font = '32px Arial'
  ctx.fillText('Coastal survey confirms the lighthouse is on the eastern pier.', 36, 270)
  const image = await png.encode('jpeg', 94)
  const ascii = (value) => Buffer.from(value, 'ascii')
  const objects = [
    ascii('<< /Type /Catalog /Pages 2 0 R >>'),
    undefined,
    ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    Buffer.concat([ascii('<< /Type /XObject /Subtype /Image /Width 1200 /Height 840 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.length + ' >>\nstream\n'), image, ascii('\nendstream')])
  ]
  const native = 'BT /F1 17 Tf 25 350 Td (The first page has a selectable paragraph.) Tj 0 -30 Td (It is ordinary PDF text and needs no recognition.) Tj ET'
  const scanned = 'q 580 0 0 390 10 20 cm /Im0 Do Q'
  const footer = 'BT /F1 12 Tf 290 10 Td (Page 3) Tj ET'
  const pages = [native, scanned, scanned + '\n' + footer, '', ...Array.from({ length: 16 }, () => scanned)]
  const pageIds = []
  for (const content of pages) {
    const contentId = objects.push(ascii('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'))
    pageIds.push(objects.push(ascii('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 420] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 4 0 R >> >> /Contents ' + contentId + ' 0 R >>')))
  }
  objects[1] = ascii('<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pageIds.map((id) => id + ' 0 R').join(' ') + '] >>')
  const output = [ascii('%PDF-1.4\n')]
  const offsets = []
  let length = output[0].length
  for (const [i, body] of objects.entries()) {
    offsets.push(length)
    const entry = Buffer.concat([ascii((i + 1) + ' 0 obj\n'), body, ascii('\nendobj\n')])
    output.push(entry)
    length += entry.length
  }
  output.push(ascii('xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' +
    offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + length + '\n%%EOF\n'))
  const mixed = join(dir, 'mixed-ocr.pdf')
  const corrupt = join(dir, 'corrupt-ocr.pdf')
  writeFileSync(mixed, Buffer.concat(output))
  writeFileSync(corrupt, '%PDF-1.4\nInvalid benchmark fixture')
  return { mixed, corrupt, pageCount: pages.length }
}
