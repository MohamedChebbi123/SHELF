// Generates OCR test PDFs: scanned (image-only) pages, a mixed native/scanned PDF, an empty PDF and a corrupted file.
// Usage: node scripts/make-test-pdfs.mjs <output-dir>
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const out = resolve(process.argv[2] ?? 'test-pdfs')
mkdirSync(out, { recursive: true })

/** Renders lines of text into a JPEG, like a 150 dpi scan of a letter-size page. */
async function scan(lines) {
  const c = createCanvas(1275, 1650)
  const g = c.getContext('2d')
  g.fillStyle = '#fdfdfb'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#141414'
  g.font = '34px sans-serif'
  lines.forEach((l, i) => g.fillText(l, 110, 190 + i * 58))
  return { jpg: await c.encode('jpeg', 88), w: c.width, h: c.height }
}

/** Minimal PDF writer: pages are either { image } (scanned) or { text } (native) or {} (blank). */
function buildPdf(pages) {
  const objs = []
  const add = (body) => objs.push(body) // object number = index + 1
  add(null) // 1: catalog (filled later)
  add(null) // 2: pages
  add(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')) // 3
  const kids = []
  for (const p of pages) {
    let content = ''
    let resources = '<< /Font << /F1 3 0 R >> >>'
    if (p.image) {
      const imgNum = objs.length + 1
      add(
        Buffer.concat([
          Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${p.image.w} /Height ${p.image.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.image.jpg.length} >>\nstream\n`),
          p.image.jpg,
          Buffer.from('\nendstream')
        ])
      )
      resources = `<< /XObject << /Im1 ${imgNum} 0 R >> >>`
      content = 'q 612 0 0 792 0 0 cm /Im1 Do Q'
    } else if (p.text) {
      content = 'BT /F1 16 Tf 72 720 Td 22 TL ' + p.text.map((t) => `(${t}) Tj T*`).join(' ') + ' ET'
    }
    const contentNum = objs.length + 1
    add(Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`))
    const pageNum = objs.length + 1
    add(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources ${resources} /Contents ${contentNum} 0 R >>`))
    kids.push(pageNum)
  }
  objs[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>')
  objs[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`)
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  const offsets = []
  let pos = parts[0].length
  objs.forEach((body, i) => {
    offsets.push(pos)
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')])
    parts.push(chunk)
    pos += chunk.length
  })
  const xref = ['xref', `0 ${objs.length + 1}`, '0000000000 65535 f ', ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n `)].join('\n')
  parts.push(Buffer.from(`${xref}\ntrailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`))
  return Buffer.concat(parts)
}

const p1 = await scan(['Chapter One: Plant Biology', '', 'Photosynthesis converts light energy', 'into chemical energy stored in glucose.', 'Chlorophyll absorbs mostly blue and red light.'])
const p2 = await scan(['Chapter Two: Cell Structure', '', 'Mitochondria produce ATP through', 'cellular respiration in eukaryotic cells.'])
const p3 = await scan(['Chapitre trois', '', 'Les equations differentielles decrivent', 'la croissance des populations.'])
writeFileSync(join(out, 'scanned-biology.pdf'), buildPdf([{ image: p1 }, { image: p2 }, { image: p3 }]))
console.log('wrote scanned-biology.pdf')

const long = []
for (let i = 1; i <= 15; i++) long.push({ image: await scan([`Long scan page ${i}`, '', `Section ${i} discusses tidal energy and ocean currents.`]) })
writeFileSync(join(out, 'scanned-long.pdf'), buildPdf(long))
console.log('wrote scanned-long.pdf')

const appendix = await scan(['Appendix (scanned)', '', 'Lighthouse keepers recorded weather', 'observations every four hours.'])
writeFileSync(
  join(out, 'mixed-native-scanned.pdf'),
  buildPdf([{ text: ['Native text page about compilers.', 'Lexical analysis produces tokens for the parser.'] }, { image: appendix }])
)
console.log('wrote mixed-native-scanned.pdf')

writeFileSync(join(out, 'empty.pdf'), buildPdf([{}]))
console.log('wrote empty.pdf')

writeFileSync(join(out, 'corrupted.pdf'), Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\nthis file was cut off'))
console.log('wrote corrupted.pdf')
