// Generates a realistic, fully synthetic sample library for testing, demos and screenshots.
// Every document is written by this script — no third-party or personal content.
//
// Usage: node scripts/make-sample-library.mjs <output-dir> [--many N]
//   --many N   also writes N small Markdown/text notes under "bulk/" (performance testing)
//
// Output: nested folders with PDF (native text, multi-page, one 400-page book), EPUB (with covers, one Arabic RTL),
// DOCX, Markdown (with a local image), TXT (UTF-8, UTF-16, Windows-1252), duplicates, unsupported files,
// an empty folder, an empty file and a corrupted PDF.
import { createCanvas } from '@napi-rs/canvas'
import JSZip from 'jszip'
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const out = resolve(args.find((a) => !a.startsWith('--')) ?? 'sample-library')
const manyIdx = args.indexOf('--many')
const many = manyIdx >= 0 ? Number(args[manyIdx + 1] ?? 0) : 0

const put = (rel, data) => {
  const file = join(out, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
  return file
}

/* ------------------------------------------------------------------ text */

const TOPICS = {
  clouds: [
    'Cumulus clouds form when warm air rises and cools until its water vapour condenses.',
    'Stratus clouds spread in flat grey layers and often bring light drizzle.',
    'Cirrus clouds are thin wisps of ice crystals high in the troposphere.',
    'Cumulonimbus towers can reach twelve kilometres and produce thunderstorms.',
    'Observers estimate cloud cover in oktas, from zero to eight eighths of the sky.'
  ],
  algebra: [
    'A vector space is a set closed under addition and scalar multiplication.',
    'The determinant of a matrix measures how a linear map scales volume.',
    'Eigenvectors keep their direction under a linear transformation.',
    'Gaussian elimination reduces a system of equations to row echelon form.',
    'The rank of a matrix equals the dimension of its column space.'
  ],
  cooking: [
    'Toast whole spices in a dry pan until fragrant before grinding them.',
    'A good stock simmers gently; boiling makes it cloudy.',
    'Salt pasta water generously — it should taste like the sea.',
    'Let roasted meat rest before slicing so the juices settle.',
    'Crème brûlée needs a water bath and a patient, low oven.'
  ],
  history: [
    'The printing press spread across Europe within a few decades of 1450.',
    'Libraries of antiquity copied scrolls by hand, one line at a time.',
    'Paper reached the Mediterranean world through Central Asian trade routes.',
    'Medieval scribes used iron gall ink, which darkens as it ages.',
    'Card catalogues organised libraries for more than a century.'
  ]
}
const para = (topic, seed, n = 5) => Array.from({ length: n }, (_, i) => TOPICS[topic][(seed + i) % TOPICS[topic].length]).join(' ')

/* ------------------------------------------------------------------ PDF (native text) */

/** Escapes text for a PDF string in WinAnsi encoding (Latin-1 covers French accents). */
const pdfStr = (s) =>
  [...s]
    .map((ch) => {
      const c = ch.charCodeAt(0)
      if (ch === '(' || ch === ')' || ch === '\\') return '\\' + ch
      if (c > 126 && c < 256) return '\\' + c.toString(8).padStart(3, '0')
      if (c > 255) return '?'
      return ch
    })
    .join('')

/** Minimal PDF writer: each page is a list of { text, size } lines. */
function buildPdf(pages, title) {
  const objs = []
  const add = (body) => objs.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'))
  add('') // 1 catalog
  add('') // 2 pages
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>') // 3
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>') // 4
  const kids = []
  for (const lines of pages) {
    let y = 760
    const ops = ['BT']
    for (const l of lines) {
      const size = l.size ?? 11
      y -= size * 1.6
      ops.push(`/${l.bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 64 ${y.toFixed(1)} Tm (${pdfStr(l.text)}) Tj`)
    }
    ops.push('ET')
    const stream = ops.join('\n')
    add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    const contentId = objs.length
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`)
    kids.push(`${objs.length} 0 R`)
  }
  add(`<< /Title (${pdfStr(title)}) /Producer (Shelf sample generator) >>`)
  const info = objs.length
  objs[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1')
  objs[1] = Buffer.from(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`, 'latin1')
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  const offsets = []
  let pos = parts[0].length
  objs.forEach((body, i) => {
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')])
    offsets.push(pos)
    parts.push(chunk)
    pos += chunk.length
  })
  const xref = [`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`, ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)].join('')
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'))
  return Buffer.concat(parts)
}

/** Wraps a paragraph to ~88 characters per line. */
const wrap = (text, width = 88) => {
  const lines = []
  let cur = ''
  for (const w of text.split(' ')) {
    if ((cur + ' ' + w).trim().length > width) {
      lines.push(cur.trim())
      cur = w
    } else cur += ' ' + w
  }
  if (cur.trim()) lines.push(cur.trim())
  return lines
}

function bookPdf(title, subtitle, topic, chapters, pagesPerChapter) {
  const pages = [[{ text: title, size: 26, bold: true }, { text: '' }, { text: subtitle, size: 14 }, { text: '' }, { text: 'Shelf sample library', size: 10 }]]
  for (let c = 0; c < chapters; c++) {
    for (let p = 0; p < pagesPerChapter; p++) {
      const lines = p === 0 ? [{ text: `Chapter ${c + 1}`, size: 18, bold: true }, { text: '' }] : []
      for (let k = 0; k < 6; k++) wrap(para(topic, c * 7 + p * 3 + k, 3)).forEach((t) => lines.push({ text: t }))
      lines.push({ text: '' }, { text: `${c + 1}.${p + 1}`, size: 9 })
      pages.push(lines)
    }
  }
  return buildPdf(pages, title)
}

/* ------------------------------------------------------------------ EPUB */

async function coverJpeg(title, author, hue, rtl = false) {
  const c = createCanvas(600, 900)
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, 900)
  grad.addColorStop(0, `hsl(${hue} 45% 30%)`)
  grad.addColorStop(1, `hsl(${(hue + 30) % 360} 50% 16%)`)
  g.fillStyle = grad
  g.fillRect(0, 0, 600, 900)
  g.strokeStyle = 'rgba(255,255,255,0.35)'
  g.lineWidth = 3
  g.strokeRect(36, 36, 528, 828)
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.direction = rtl ? 'rtl' : 'ltr'
  g.font = 'bold 54px serif'
  const words = title.split(' ')
  const lines = []
  let cur = ''
  for (const w of words) {
    if ((cur + ' ' + w).length > 14) {
      lines.push(cur.trim())
      cur = w
    } else cur += ' ' + w
  }
  lines.push(cur.trim())
  lines.forEach((l, i) => g.fillText(l, 300, 300 + i * 70))
  g.font = '30px sans-serif'
  g.fillStyle = 'rgba(255,255,255,0.8)'
  g.fillText(author, 300, 760)
  return c.encode('jpeg', 85)
}

async function epub(rel, { title, author, lang, chapters, hue, rtl = false }) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file('OEBPS/cover.jpg', await coverJpeg(title, author, hue, rtl))
  const dir = rtl ? ' dir="rtl"' : ''
  chapters.forEach((ch, i) => {
    zip.file(
      `OEBPS/ch${i + 1}.xhtml`,
      `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${lang}" lang="${lang}"${dir}><head><title>${ch.title}</title></head><body><h1>${ch.title}</h1>${ch.paragraphs.map((p) => `<p>${p}</p>`).join('')}</body></html>`
    )
  })
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}"${dir}><head><title>${title}</title></head><body><nav epub:type="toc"><ol>${chapters.map((c, i) => `<li><a href="ch${i + 1}.xhtml">${c.title}</a></li>`).join('')}</ol></nav></body></html>`
  )
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"${rtl ? '' : ''}><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:shelf-sample-${title.length}-${chapters.length}</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>${lang}</dc:language><dc:publisher>Shelf samples</dc:publisher><meta name="cover" content="cover"/><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>${chapters.map((_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine${rtl ? ' page-progression-direction="rtl"' : ''}>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`
  )
  put(rel, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
}

/* ------------------------------------------------------------------ DOCX */

async function docx(rel, title, sections, links = []) {
  const zip = new JSZip()
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const p = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
  const link = (l, i) => `<w:p><w:hyperlink r:id="rIdL${i}"><w:r><w:t xml:space="preserve">${esc(l.text)}</w:t></w:r></w:hyperlink></w:p>`
  const body = [p(title, 'Title'), ...sections.flatMap((s) => [p(s.heading, 'Heading1'), ...s.paragraphs.map((t) => p(t))]), ...links.map(link)].join('')
  if (links.length) {
    zip.file(
      'word/_rels/document.xml.rels',
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links
        .map((l, i) => `<Relationship Id="rIdL${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(l.href)}" TargetMode="External"/>`)
        .join('')}</Relationships>`
    )
  }
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}</w:body></w:document>`)
  put(rel, await zip.generateAsync({ type: 'nodebuffer' }))
}

/* ------------------------------------------------------------------ build */

mkdirSync(out, { recursive: true })

// PDFs
put('Science/Weather/A Field Guide to Clouds.pdf', bookPdf('A Field Guide to Clouds', 'How to read the sky', 'clouds', 4, 3))
put('Mathematics/Introduction to Linear Algebra.pdf', bookPdf('Introduction to Linear Algebra', 'Vectors, matrices and maps', 'algebra', 6, 4))
put('Mathematics/Large/The Complete Algebra Workbook.pdf', bookPdf('The Complete Algebra Workbook', '400 pages of exercises', 'algebra', 40, 10))
put('History/The History of Paper.pdf', bookPdf('The History of Paper', 'From scrolls to card catalogues', 'history', 3, 3))
put('Cooking/Notes de cuisine française.pdf', bookPdf('Notes de cuisine française', 'Crème brûlée, pot-au-feu et bœuf bourguignon', 'cooking', 2, 2))

// EPUBs
const chaptersFor = (topic, titles) => titles.map((t, i) => ({ title: t, paragraphs: Array.from({ length: 12 }, (_, k) => para(topic, i * 5 + k, 4)) }))
await epub('Books/The Cloud Atlas of the North.epub', { title: 'The Cloud Atlas of the North', author: 'A. Meteor', lang: 'en', hue: 205, chapters: chaptersFor('clouds', ['Morning skies', 'High cirrus', 'Storm towers', 'Reading the forecast']) })
await epub('Books/Kitchen Fundamentals.epub', { title: 'Kitchen Fundamentals', author: 'C. Basil', lang: 'en', hue: 25, chapters: chaptersFor('cooking', ['Knives', 'Stocks', 'Spices', 'Resting']) })
await epub('Books/A Short History of Libraries.epub', { title: 'A Short History of Libraries', author: 'R. Scribe', lang: 'en', hue: 140, chapters: chaptersFor('history', ['Scrolls', 'Scriptoria', 'Printing', 'Catalogues', 'Today']) })
const ar = [
  'تتكون السحب عندما يرتفع الهواء الدافئ ويبرد حتى يتكاثف بخار الماء.',
  'المكتبة مكان للقراءة والتعلم والهدوء.',
  'يقرأ الطلاب الكتب في المكتبة كل صباح.',
  'علم الفلك هو دراسة النجوم والكواكب والمجرات.'
]
await epub('Books/Arabic/مقدمة في علم الفلك.epub', {
  title: 'مقدمة في علم الفلك',
  author: 'مكتبة شلف',
  lang: 'ar',
  hue: 265,
  rtl: true,
  chapters: [1, 2, 3].map((n) => ({ title: `الفصل ${n}`, paragraphs: Array.from({ length: 8 }, (_, k) => ar.slice(k % 4).concat(ar.slice(0, k % 4)).join(' ')) }))
})

// DOCX
await docx('Work/Project Plan.docx', 'Project Plan', [
  { heading: 'Goals', paragraphs: ['Ship a reliable reader that works offline.', 'Keep every document on the user’s own computer.'] },
  { heading: 'Milestones', paragraphs: ['Library and search.', 'Highlights and notes.', 'Appearance Studio.'] }
])
await docx('Work/Compte rendu de réunion.docx', 'Compte rendu de réunion', [
  { heading: 'Ordre du jour', paragraphs: ['Révision du budget pour l’été.', 'Présentation des résultats préliminaires.'] },
  { heading: 'Décisions', paragraphs: ['Le prochain rendez-vous aura lieu à Genève.'] }
])

// Markdown with a local image
const png = createCanvas(240, 120)
const pg = png.getContext('2d')
pg.fillStyle = '#4fa874'
pg.fillRect(0, 0, 240, 120)
pg.fillStyle = '#fff'
pg.font = 'bold 28px sans-serif'
pg.fillText('Diagram', 60, 70)
put('Notes/images/diagram.png', await png.encode('png'))
put(
  'Notes/Reading list.md',
  `# Reading list\n\nBooks to read this season.\n\n![A diagram](images/diagram.png)\n\n## Science\n\n- *A Field Guide to Clouds* — ${TOPICS.clouds[0]}\n- *Introduction to Linear Algebra*\n\n## Cooking\n\n> ${TOPICS.cooking[2]}\n\n| Book | Status |\n| --- | --- |\n| Kitchen Fundamentals | reading |\n| The History of Paper | finished |\n\n\`\`\`\nconst shelf = 'local-first'\n\`\`\`\n\n[Project site](https://example.com)\n`
)
put('Notes/Ideas/Weekend projects.md', `# Weekend projects\n\n1. Build a bookshelf.\n2. ${TOPICS.cooking[1]}\n3. Learn the names of the clouds.\n`)

// Text files in several encodings
put('Notes/Journal.txt', `Journal\n\n${para('history', 1, 8)}\n\nCafé crème, déjà vu, naïve façade — accents survive.\n`)
put('Notes/Arabic notes.txt', `ملاحظات\n\n${ar.join('\n')}\n`)
put('Notes/Legacy (UTF-16).txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('UTF-16 note: ' + para('algebra', 2, 3), 'utf16le')]))
put('Notes/Ancien (Windows-1252).txt', Buffer.from('Fichier Windows-1252 : élève, à bientôt, garçon, cœur.\n', 'latin1'))

// Links of every kind (for testing how Shelf handles links in documents)
const LINKS = [
  { text: 'Web link', href: 'https://example.com/shelf-link-test' },
  { text: 'Email link', href: 'mailto:someone@example.com' },
  { text: 'Script link', href: 'javascript:alert(1)' },
  { text: 'Local file link', href: 'file:///C:/Windows/win.ini' },
  { text: 'App protocol link', href: 'ms-settings:privacy' }
]
put('Links test/Links.md', `# Links\n\n${LINKS.map((l) => `- [${l.text}](${l.href})`).join('\n')}\n- [Internal section](#end)\n\n${para('history', 3, 20)}\n\n## End\n\nThe end.\n`)
await docx('Links test/Links.docx', 'Links', [{ heading: 'Hyperlinks', paragraphs: ['Each line below is a hyperlink.'] }], LINKS)
await epub('Links test/Links.epub', {
  title: 'Links',
  author: 'Shelf samples',
  lang: 'en',
  hue: 330,
  chapters: [
    { title: 'Links', paragraphs: [...LINKS.map((l) => `<a href="${l.href.replace(/&/g, '&amp;')}">${l.text}</a>`), '<a href="ch2.xhtml">Next chapter (internal)</a>'] },
    { title: 'Second chapter', paragraphs: [para('clouds', 1, 4)] }
  ]
})

// Duplicates, unsupported files, edge cases
copyFileSync(join(out, 'History/The History of Paper.pdf'), put('Inbox/The History of Paper (copy).pdf', ''))
put('Inbox/spreadsheet.xlsx', 'not a supported document')
put('Inbox/photo.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
put('Inbox/empty.txt', '')
put('Inbox/corrupted.pdf', '%PDF-1.4\nthis is not really a pdf')
mkdirSync(join(out, 'Empty folder'), { recursive: true })

// Bulk notes for performance testing
for (let i = 0; i < many; i++) {
  const topic = Object.keys(TOPICS)[i % 4]
  const ext = i % 2 ? 'md' : 'txt'
  put(`bulk/${String(Math.floor(i / 500)).padStart(2, '0')}/note-${String(i).padStart(5, '0')}.${ext}`, `${ext === 'md' ? '# ' : ''}Note ${i}\n\n${para(topic, i, 6)}\nmarker-${i}\n`)
}

console.log(`Sample library written to ${out}${many ? ` (+${many} bulk notes)` : ''}`)
