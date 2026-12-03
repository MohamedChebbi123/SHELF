// Writing edited metadata into EPUB, Word and PDF files: the result is read back with the same libraries that index
// and render documents, the original content is preserved, and files Shelf cannot handle safely are refused.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { deflateSync } from 'node:zlib'
import {
  MetadataWriteError,
  pdfString,
  readDictionary,
  readPdfInfo,
  readTrailer,
  readXmp,
  updateDocx,
  updateEpub,
  updatePdf,
  verifyWritten
} from '../electron/main/services/fileMetadata'

/* ---------------------------------------------------------------- fixtures */

async function makeEpub(opfMetadata: string, mimetypeFirst = true): Promise<Buffer> {
  const zip = new JSZip()
  const add = (): void => void zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  if (mimetypeFirst) add()
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:1</dc:identifier>
    ${opfMetadata}
    <meta property="dcterms:modified">2020-01-01T00:00:00Z</meta>
  </metadata>
  <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
  <spine><itemref idref="c1"/></spine>
</package>`
  )
  zip.file('OEBPS/c1.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Chapitre premier</p></body></html>')
  if (!mimetypeFirst) add()
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

async function makeDocx(core: string | null): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>')
  if (core !== null) {
    zip.file(
      'docProps/core.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${core}<dcterms:modified xsi:type="dcterms:W3CDTF">2020-01-01T00:00:00Z</dcterms:modified></cp:coreProperties>`
    )
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

const PAGE = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>'

/** A small PDF with a classic cross-reference table and an Info dictionary. */
function classicPdf(extraTrailer = ''): Buffer {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', PAGE, '<< /Title (Old title) /Producer (Test producer) >>']
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f\r\n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n\r\n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 4 0 R /ID [<AABB> <CCDD>]${extraTrailer} >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

/** A PDF 1.5 whose cross-references are in a stream (as most current writers produce). */
function xrefStreamPdf(): Buffer {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', PAGE]
  let out = '%PDF-1.5\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  const rows = Buffer.alloc(5 * 7)
  rows.writeUInt8(0, 0)
  rows.writeUInt16BE(0xffff, 5)
  offsets.forEach((o, i) => {
    rows.writeUInt8(1, (i + 1) * 7)
    rows.writeUInt32BE(o, (i + 1) * 7 + 1)
  })
  rows.writeUInt8(1, 4 * 7)
  rows.writeUInt32BE(xref, 4 * 7 + 1)
  return Buffer.concat([
    Buffer.from(out + `4 0 obj\n<< /Type /XRef /Size 5 /W [1 4 2] /Root 1 0 R /Length ${rows.length} >>\nstream\n`, 'latin1'),
    rows,
    Buffer.from(`\nendstream\nendobj\nstartxref\n${xref}\n%%EOF\n`, 'latin1')
  ])
}

/* ---------------------------------------------------------------- EPUB */

test('EPUB: package metadata is updated; one author replaces all creators; mimetype stays first and stored', async () => {
  const original = await makeEpub(`
    <dc:title>Old</dc:title>
    <dc:creator id="c1">Someone</dc:creator>
    <meta refines="#c1" property="file-as">One, Some</meta>
    <dc:creator id="c2">Other</dc:creator>
    <meta refines="#c2" property="role">aut</meta>
    <dc:language>en</dc:language>`)
  const values = { title: 'Les Misérables', author: 'Victor Hugo', year: '1862', publisher: 'A. Lacroix & Cie', description: 'Roman.\n\nEn cinq tomes <complets>.', language: 'fr' }
  const updated = await updateEpub(original, values)
  await verifyWritten('epub', original, updated, values)

  const zip = await JSZip.loadAsync(updated)
  assert.equal(Object.keys(zip.files)[0], 'mimetype')
  assert.equal(updated.toString('latin1', 30, 38), 'mimetype')
  assert.equal(updated.readUInt16LE(8), 0, 'mimetype is stored, not compressed')
  const opf = await zip.file('OEBPS/content.opf')!.async('string')
  assert.equal((opf.match(/<dc:creator/g) ?? []).length, 1)
  assert.ok(!opf.includes('refines="#c2"') && !opf.includes('file-as'), 'stale refinements are removed')
  assert.ok(opf.includes('<dc:date>1862</dc:date>') && opf.includes('<dc:publisher>A. Lacroix &amp; Cie</dc:publisher>'))
  assert.ok(!opf.includes('2020-01-01'), 'dcterms:modified is updated')
  assert.equal(await zip.file('OEBPS/c1.xhtml')!.async('string'), '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Chapitre premier</p></body></html>')
})

test('EPUB: files Shelf cannot modify safely are refused', async () => {
  await assert.rejects(updateEpub(await makeEpub('<dc:title>x</dc:title>', false), { title: 'y' }), MetadataWriteError)
  await assert.rejects(updateEpub(Buffer.from('not a zip'), { title: 'y' }))
})

/* ---------------------------------------------------------------- Word */

test('Word: core properties are updated, other parts are untouched', async () => {
  const original = await makeDocx('<dc:title>Old</dc:title><dc:creator>Administrator</dc:creator>')
  const values = { title: 'Rapport annuel', author: 'Équipe Shelf', language: 'fr-FR', description: 'Résumé' }
  const updated = await updateDocx(original, values)
  await verifyWritten('docx', original, updated, values)
  const zip = await JSZip.loadAsync(updated)
  const core = await zip.file('docProps/core.xml')!.async('string')
  assert.ok(core.includes('<dc:creator>Équipe Shelf</dc:creator>') && core.includes('<dc:description>Résumé</dc:description>'))
  assert.ok(!core.includes('2020-01-01'))
  assert.equal(await zip.file('word/document.xml')!.async('string'), await (await JSZip.loadAsync(original)).file('word/document.xml')!.async('string'))
  await assert.rejects(updateDocx(await makeDocx(null), { title: 'x' }), MetadataWriteError)
})

/* ---------------------------------------------------------------- PDF */

test('PDF strings and dictionaries', () => {
  assert.equal(pdfString('A (b) \\ c'), '(A \\(b\\) \\\\ c)')
  assert.equal(pdfString('é'), '<FEFF00E9>')
  assert.equal(pdfString('😀'), '<FEFFD83DDE00>')
  assert.equal(readDictionary('x << /A (a >> b) /B <ab> /C << /D 1 >> >> tail', 0), '<< /A (a >> b) /B <ab> /C << /D 1 >> >>')
  assert.equal(readDictionary('<< /A 1', 0), null)
})

/** Checks the new section without pdf.js (which silently repairs broken cross-references): every offset it lists
 * must point exactly at "<n> 0 obj", and startxref must point at the section itself. */
function assertXrefPointsAtObjects(pdf: Buffer, n: number): void {
  const t = readTrailer(pdf)
  const at = (off: number, num: number): void => assert.equal(pdf.toString('latin1', off, off + `${num} 0 obj`.length), `${num} 0 obj`, `offset of object ${num}`)
  if (!t.stream) {
    const section = pdf.toString('latin1', t.prev, t.prev + 64)
    const m = new RegExp(`^xref\\n${n} 1\\n([0-9]{10}) 00000 n\\r\\n`).exec(section)
    assert.ok(m, 'classic section lists the Info object')
    at(Number(m[1]), n)
  } else {
    at(t.prev, n + 1)
    const data = pdf.indexOf('stream\n', t.prev, 'latin1') + 'stream\n'.length
    assert.equal(pdf.readUInt8(data), 1)
    at(pdf.readUInt32BE(data + 1), n)
    assert.equal(pdf.readUInt32BE(data + 8), t.prev, 'the stream lists itself')
  }
  assert.equal(t.size, n + (t.stream ? 2 : 1))
}

for (const [name, make] of [
  ['classic cross-reference table', classicPdf],
  ['cross-reference stream', xrefStreamPdf]
] as const) {
  test(`PDF (${name}): an incremental update sets the Info dictionary and keeps the original bytes`, async () => {
    const original = make()
    const values = { title: 'Les Misérables (tome 1)', author: 'Victor Hugo', description: 'Line one\nline two' }
    const existing = (await readPdfInfo(original)).info
    const updated = updatePdf(original, values, existing, new Date('2026-12-03T10:00:00Z'))
    assert.ok(updated.subarray(0, original.length).equals(original), 'the original bytes are unchanged')
    assertXrefPointsAtObjects(updated, readTrailer(original).size)
    await verifyWritten('pdf', original, updated, values)
    const { pages, info } = await readPdfInfo(updated)
    assert.equal(pages, 1)
    assert.equal(info.Title, values.title)
    assert.equal(info.Author, 'Victor Hugo')
    assert.equal(info.Subject, 'Line one\nline two')
    assert.equal(info.ModDate, 'D:20261203100000Z')
    if (existing.Producer) assert.equal(info.Producer, 'Test producer', 'other Info entries are kept')
    // A second update chains onto the first.
    const again = updatePdf(updated, { title: 'Second' }, info)
    assert.equal((await readPdfInfo(again)).info.Title, 'Second')
    assert.equal((await readPdfInfo(again)).info.Author, 'Victor Hugo')
  })
}

test('PDF: encrypted and unreadable files are refused', () => {
  assert.throws(() => readTrailer(classicPdf(' /Encrypt 9 0 R')), /encrypted/)
  assert.throws(() => readTrailer(Buffer.from('%PDF-1.4\nno trailer here')), MetadataWriteError)
  const broken = Buffer.from(classicPdf().toString('latin1').replace(/startxref\n\d+/, 'startxref\n12'), 'latin1')
  assert.throws(() => readTrailer(broken), MetadataWriteError)
})

/* ---------------------------------------------------------------- PDF with XMP metadata */

const OLD_XMP = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmp:ModifyDate="2020-01-01T00:00:00Z" pdf:Producer="XMP producer">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Old XMP title</rdf:li><rdf:li xml:lang="fr">Ancien titre</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>Old author</rdf:li></rdf:Seq></dc:creator>
<dc:format>application/pdf</dc:format>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`

const xmpStream = (): string => {
  const body = Buffer.from(OLD_XMP, 'utf8')
  return `<< /Type /Metadata /Subtype /XML /Length ${body.length} >>\nstream\n${body.toString('latin1')}\nendstream`
}

/** Classic cross-reference table; the catalog points at an XMP stream. */
function classicXmpPdf(): Buffer {
  const objs = ['<< /Type /Catalog /Pages 2 0 R /Metadata 5 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', PAGE, '<< /Title (Old title) >>', xmpStream()]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'))
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f\r\n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n\r\n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}

/** PDF 1.5 as current writers produce it: catalog and page tree compressed in an object stream, xref stream. */
function objectStreamXmpPdf(): Buffer {
  // 1 catalog, 2 pages (both in object stream 4), 3 page, 4 object stream, 5 XMP, 6 xref stream.
  const inner = ['<< /Type /Catalog /Pages 2 0 R /Metadata 5 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>']
  const second = inner[0].length + 1
  const header = `1 0 2 ${second} `
  const packed = deflateSync(Buffer.from(header + inner.join(' '), 'latin1'))
  const parts: Buffer[] = [Buffer.from('%PDF-1.5\n', 'latin1')]
  const offsets: Record<number, number> = {}
  const len = (): number => parts.reduce((n, b) => n + b.length, 0)
  const add = (num: number, body: Buffer | string): void => {
    offsets[num] = len()
    parts.push(Buffer.from(`${num} 0 obj\n`, 'latin1'), typeof body === 'string' ? Buffer.from(body, 'latin1') : body, Buffer.from('\nendobj\n', 'latin1'))
  }
  add(3, PAGE)
  add(4, Buffer.concat([Buffer.from(`<< /Type /ObjStm /N 2 /First ${header.length} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, 'latin1'), packed, Buffer.from('\nendstream', 'latin1')]))
  add(5, xmpStream())
  const xref = len()
  const rows = Buffer.alloc(7 * 7)
  rows.writeUInt16BE(0xffff, 5) // 0: free
  const row = (i: number, type: number, a: number, b: number): void => {
    rows.writeUInt8(type, i * 7)
    rows.writeUInt32BE(a, i * 7 + 1)
    rows.writeUInt16BE(b, i * 7 + 5)
  }
  row(1, 2, 4, 0)
  row(2, 2, 4, 1)
  row(3, 1, offsets[3], 0)
  row(4, 1, offsets[4], 0)
  row(5, 1, offsets[5], 0)
  row(6, 1, xref, 0)
  parts.push(
    Buffer.from(`6 0 obj\n<< /Type /XRef /Size 7 /W [1 4 2] /Root 1 0 R /Length ${rows.length} >>\nstream\n`, 'latin1'),
    rows,
    Buffer.from(`\nendstream\nendobj\nstartxref\n${xref}\n%%EOF\n`, 'latin1')
  )
  return Buffer.concat(parts)
}

/** Every entry of the last cross-reference section points exactly at "<num> <gen> obj". */
function assertLastSectionValid(pdf: Buffer): number[] {
  const t = readTrailer(pdf)
  const at = (off: number, num: number, gen: number): void =>
    assert.equal(pdf.toString('latin1', off, off + `${num} ${gen} obj`.length), `${num} ${gen} obj`, `offset of object ${num}`)
  const listed: number[] = []
  if (!t.stream) {
    const section = pdf.toString('latin1', t.prev, pdf.indexOf('trailer', t.prev, 'latin1'))
    for (const m of section.matchAll(/(\d+) 1\n(\d{10}) (\d{5}) n\r\n/g)) {
      at(Number(m[2]), Number(m[1]), Number(m[3]))
      listed.push(Number(m[1]))
    }
  } else {
    const dict = readDictionary(pdf.toString('latin1', t.prev, t.prev + 4096), 0)!
    const index = /\/Index \[([^\]]*)\]/.exec(dict)![1].trim().split(/\s+/).map(Number)
    const data = pdf.indexOf('stream\n', t.prev, 'latin1') + 'stream\n'.length
    let row = 0
    for (let i = 0; i < index.length; i += 2)
      for (let k = 0; k < index[i + 1]; k++, row++) {
        assert.equal(pdf.readUInt8(data + row * 7), 1)
        at(pdf.readUInt32BE(data + row * 7 + 1), index[i] + k, pdf.readUInt16BE(data + row * 7 + 5))
        listed.push(index[i] + k)
      }
  }
  return listed
}

for (const [name, make] of [
  ['classic table', classicXmpPdf],
  ['catalog in an object stream', objectStreamXmpPdf]
] as const) {
  test(`PDF with XMP (${name}): the XMP packet is updated together with the Info dictionary`, async () => {
    const original = make()
    const before = await readPdfInfo(original)
    assert.equal(before.pages, 1, 'the fixture is a valid PDF')
    assert.ok(before.xmp?.includes('Old XMP title'))
    const values = { title: 'Les Misérables', author: 'Victor Hugo', description: 'Roman <complet> & annoté' }
    const updated = updatePdf(original, values, before.info, new Date('2026-12-03T10:00:00Z'), before.xmp)
    assert.ok(updated.subarray(0, original.length).equals(original), 'the original bytes are unchanged')
    assert.ok(assertLastSectionValid(updated).includes(5), 'the metadata stream (object 5) is replaced')
    await verifyWritten('pdf', original, updated, values)

    const after = await readPdfInfo(updated)
    assert.equal(after.info.Title, 'Les Misérables')
    assert.deepEqual(readXmp(after.xmp!), { title: 'Les Misérables', author: 'Victor Hugo', description: 'Roman <complet> & annoté' })
    const xmp = after.xmp!
    assert.ok(xmp.includes('pdf:Producer="XMP producer"') && xmp.includes('<dc:format>application/pdf</dc:format>'), 'other properties are kept')
    assert.ok(!xmp.includes('2020-01-01') && xmp.includes('2026-12-03T10:00:00Z'), 'the modification date is updated')
    assert.ok(!xmp.includes('Ancien titre'), 'the old title is replaced in every language')
    assert.ok(xmp.startsWith('<?xpacket begin=') && xmp.trimEnd().endsWith('<?xpacket end="w"?>'), 'the packet wrapper is kept')

    // pdf.js (the reader) sees the new XMP values.
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = pdfjs.getDocument({ data: new Uint8Array(updated), verbosity: 0 })
    const meta = (await (await task.promise).getMetadata()).metadata
    assert.equal(meta?.get('dc:title'), 'Les Misérables')
    await task.destroy()

    // A second update chains onto the first.
    const again = updatePdf(updated, { title: 'Second' }, after.info, new Date(), after.xmp)
    const third = await readPdfInfo(again)
    assert.deepEqual([third.info.Title, readXmp(third.xmp!).title, readXmp(third.xmp!).author], ['Second', 'Second', 'Victor Hugo'])
  })
}

test('PDF with XMP: refused when the metadata stream cannot be located', () => {
  const original = Buffer.from(classicXmpPdf().toString('latin1').replace('/Metadata 5 0 R', '/Metadatx 5 0 R'), 'latin1')
  assert.throws(() => updatePdf(original, { title: 'x' }, {}, new Date(), OLD_XMP), MetadataWriteError)
})

