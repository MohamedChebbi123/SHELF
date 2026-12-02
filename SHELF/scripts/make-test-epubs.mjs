// Generates EPUB test fixtures (valid EPUB 3 with cover, EPUB 2 without metadata, malformed, DRM, garbage).
// Usage: node scripts/make-test-epubs.mjs <output-dir>
import JSZip from 'jszip'
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const out = resolve(process.argv[2] ?? 'test-epubs')
mkdirSync(out, { recursive: true })

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const para = (seed, n) =>
  Array.from({ length: n }, (_, i) => `<p>${seed} — paragraph ${i + 1}. Database normalization reduces data redundancy and improves integrity. ` +
    `The first normal form requires atomic values; the second removes partial dependencies; the third removes transitive dependencies. ` +
    `Les étudiants révisent la théorie des probabilités avant l’examen.</p>`).join('\n')

const chapter = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>${title}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body><h1>${title}</h1>${body}</body></html>`

async function cover() {
  const c = createCanvas(600, 900)
  const g = c.getContext('2d')
  g.fillStyle = '#1f3a5f'
  g.fillRect(0, 0, 600, 900)
  g.fillStyle = '#f2c14e'
  g.fillRect(60, 520, 480, 8)
  g.fillStyle = '#ffffff'
  g.font = 'bold 64px sans-serif'
  g.fillText('Databases', 60, 420)
  g.font = '36px sans-serif'
  g.fillText('A Gentle Guide', 60, 480)
  return c.encode('png')
}

async function write(name, files) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  for (const [p, data] of Object.entries(files)) zip.file(p, data)
  writeFileSync(join(out, name), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/epub+zip' }))
  console.log('wrote', name)
}

// 1. Valid EPUB 3: metadata, cover, nav, 5 chapters.
const chapters = ['Introduction', 'Normal Forms', 'Transactions', 'Indexes', 'Conclusion']
await write('databases-guide.epub', {
  'META-INF/container.xml': CONTAINER,
  'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:shelf-test-1</dc:identifier>
    <dc:title>Databases: A Gentle Guide</dc:title>
    <dc:creator>Ada Martin</dc:creator>
    <dc:language>en</dc:language>
    <dc:publisher>Shelf Test Press</dc:publisher>
    <meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>
    ${chapters.map((_, i) => `<item id="c${i + 1}" href="text/ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('\n    ')}
  </manifest>
  <spine>${chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine>
</package>`,
  'OEBPS/nav.xhtml': `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head>
<body><nav epub:type="toc"><ol>${chapters.map((t, i) => `<li><a href="text/ch${i + 1}.xhtml">${i + 1}. ${t}</a></li>`).join('')}</ol></nav></body></html>`,
  'OEBPS/style.css': 'body { font-family: Georgia, serif; color: #000; } h1 { color: #1f3a5f; } p { text-indent: 1.2em; margin: 0 0 .6em; }',
  'OEBPS/images/cover.png': await cover(),
  ...Object.fromEntries(
    chapters.map((t, i) => [
      `OEBPS/text/ch${i + 1}.xhtml`,
      chapter(`${i + 1}. ${t}`, para(t, 24) + (i === 2 ? '<p>A unique marker phrase: quantum lighthouse ledger.</p>' : ''))
    ])
  )
})

// 2. EPUB 2, minimal metadata (no author/publisher/cover), NCX table of contents only.
await write('untitled-notes.epub', {
  'META-INF/container.xml': CONTAINER,
  'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">shelf-test-2</dc:identifier></metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="a" href="a.xhtml" media-type="application/xhtml+xml"/>
    <item id="b" href="b.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine>
</package>`,
  'OEBPS/toc.ncx': `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head/><docTitle><text>x</text></docTitle>
<navMap><navPoint id="p1" playOrder="1"><navLabel><text>Part A</text></navLabel><content src="a.xhtml"/></navPoint>
<navPoint id="p2" playOrder="2"><navLabel><text>Part B</text></navLabel><content src="b.xhtml"/></navPoint></navMap></ncx>`,
  'OEBPS/a.xhtml': chapter('Part A', '<p>Kubernetes pods share a network namespace.</p>'),
  'OEBPS/b.xhtml': chapter('Part B', '<p>Services expose pods behind a stable virtual IP.</p>')
})

// 3. Malformed: a zip without META-INF/container.xml.
await write('malformed.epub', { 'OEBPS/content.opf': '<package/>' })

// 4. DRM: encryption.xml using a non-font algorithm.
await write('drm-protected.epub', {
  'META-INF/container.xml': CONTAINER,
  'META-INF/encryption.xml': `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>
  <enc:CipherData><enc:CipherReference URI="OEBPS/a.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>`,
  'OEBPS/content.opf': '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest/><spine/></package>'
})

// 5. Not a zip at all.
writeFileSync(join(out, 'garbage.epub'), Buffer.from('this is not an epub file at all'))
console.log('wrote garbage.epub')
