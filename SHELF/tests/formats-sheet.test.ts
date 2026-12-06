// Tables: CSV parsing (separators, quotes, line breaks) and Excel workbooks (shared and inline strings, numbers,
// booleans, dates in both date systems, sparse cells, hidden sheets, long sheets).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { convertCsv, convertXlsx, detectDelimiter, excelDate, MAX_SHOWN_ROWS, parseCsv } from '../electron/main/formats/sheet'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

test('.csv and .tsv files are CSV tables, .xlsx files Excel workbooks', () => {
  assert.equal(docTypeFor('data.CSV'), 'csv')
  assert.equal(docTypeFor('data.tsv'), 'csv')
  assert.equal(docTypeFor('Budget 2025.xlsx'), 'xlsx')
})

test('the separator is detected: comma, semicolon, tab or pipe', () => {
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',')
  assert.equal(detectDelimiter('nom;prix;note\n"Pain, complet";2,50;bon\nLait;1,10;ok'), ';')
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t')
  assert.equal(detectDelimiter('a|b|c\n1|2|3'), '|')
  assert.equal(detectDelimiter('just one column\nsecond'), ',')
})

test('quoted fields keep separators, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('name,quote\r\n"Smith, J.","He said ""hi""\nthen left"\r\n\r\nlast,\n'), [
    ['name', 'quote'],
    ['Smith, J.', 'He said "hi"\nthen left'],
    ['last', '']
  ])
})

test('a CSV file becomes a table with a header row, and all of it is searchable', async () => {
  const c = await convertCsv(enc('\uFEFFCity;Population\nParis;2102650\n"Saint-Étienne";172718\n'))
  assert.match(c.html, /^<table><thead><tr><th>City<\/th><th>Population<\/th><\/tr><\/thead><tbody><tr><td>Paris<\/td><td>2102650<\/td><\/tr><tr><td>Saint-Étienne<\/td>/)
  assert.equal(c.pages[0], 'City Population\nParis 2102650\nSaint-Étienne 172718')
  const numbers = await convertCsv(enc('1,2\n3,4'))
  assert.ok(!numbers.html.includes('<thead>'), 'a first row of numbers is data, not a header')
  const long = await convertCsv(enc(Array.from({ length: MAX_SHOWN_ROWS + 10 }, (_, i) => `row ${i},x`).join('\n')))
  assert.equal(long.html.match(/<tr>/g)?.length, MAX_SHOWN_ROWS)
  assert.match(long.html, /Only the first 5,000 of 5,010 rows are shown\. All of them can be found by search\./)
  assert.ok(long.pages[0].endsWith(`row ${MAX_SHOWN_ROWS + 9} x`), 'the hidden rows are still indexed')
})

test('Excel dates use the workbook’s date system', () => {
  assert.equal(excelDate(45352), '2024-03-01')
  assert.equal(excelDate(45352.5), '2024-03-01 12:00')
  assert.equal(excelDate(0.75), '18:00:00')
  assert.equal(excelDate(43890, true), '2024-03-01', '1904 date system')
})

async function workbook(opts: { date1904?: boolean } = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <workbookPr${opts.date1904 ? ' date1904="1"' : ''}/>
      <sheets><sheet name="Budget &amp; plan" sheetId="1" r:id="rId1"/><sheet name="Secret" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Notes" sheetId="3" r:id="rId3"/></sheets></workbook>`
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/>
      <Relationship Id="rId3" Type="worksheet" Target="/xl/worksheets/sheet3.xml"/></Relationships>`
  )
  zip.file(
    'xl/sharedStrings.xml',
    `<sst><si><t>Item</t></si><si><t xml:space="preserve">Rent &lt;Paris&gt;</t></si><si><r><t>Bold</t></r><r><t xml:space="preserve"> part</t></r><rPh><t>ふりがな</t></rPh></si><si><t>Line_x000A_break</t></si></sst>`
  )
  zip.file(
    'xl/styles.xml',
    `<styleSheet><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;Day &quot;0"/></numFmts>
      <cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`
  )
  const date = opts.date1904 ? 43890 : 45352
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c><c r="D1" t="s"><v>2</v></c></row>
      <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>1250.1000000000001</v></c><c r="C2" t="b"><v>1</v></c><c r="D2" s="1"><v>${date}</v></c></row>
      <row r="4"><c r="A4" t="str"><f>A1&amp;"!"</f><v>Item!</v></c><c r="B4" s="2"><v>${date}</v></c><c r="C4" s="3"><v>7</v></c><c r="D4" t="s"><v>3</v></c></row>
      <row r="6"/></sheetData></worksheet>`
  )
  zip.file('xl/worksheets/sheet2.xml', `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>hidden value</t></is></c></row></sheetData></worksheet>`)
  zip.file('xl/worksheets/sheet3.xml', `<worksheet><sheetData/></worksheet>`)
  zip.file('docProps/core.xml', `<cp:coreProperties xmlns:cp="x" xmlns:dc="y"><dc:title>Household budget</dc:title><dc:creator>Noor</dc:creator></cp:coreProperties>`)
  return zip.generateAsync({ type: 'uint8array' })
}

test('an Excel workbook becomes one table per visible sheet', async () => {
  const c = await convertXlsx(await workbook())
  assert.equal(c.title, 'Household budget')
  assert.equal(c.author, 'Noor')
  assert.equal(c.pageCount, 2, 'the hidden sheet is left out')
  assert.ok(!c.html.includes('hidden value') && !c.pages.join(' ').includes('hidden value'))
  assert.match(c.html, /^<h2>Budget &amp; plan<\/h2>\n<table><tbody>/)
  assert.match(c.html, /<tr><td>Item<\/td><td>Amount<\/td><td><\/td><td>Bold part<\/td><\/tr>/, 'shared, inline and rich text; empty cells kept in place')
  assert.match(c.html, /<tr><td>Rent &lt;Paris&gt;<\/td><td>1250\.1<\/td><td>TRUE<\/td><td>2024-03-01<\/td><\/tr>/)
  assert.match(c.html, /<tr><td><\/td><td><\/td><td><\/td><td><\/td><\/tr><tr><td>Item!<\/td><td>2024-03-01<\/td><td>7<\/td><td>Line\nbreak<\/td><\/tr><\/tbody>/, 'an empty row 3 is kept; "Day "0 is not a date')
  assert.match(c.html, /<h2>Notes<\/h2>\n<p><em>This sheet is empty\.<\/em><\/p>/)
  assert.deepEqual(c.pages, ['Item Amount Bold part\nRent <Paris> 1250.1 TRUE 2024-03-01\nItem! 2024-03-01 7 Line\nbreak', ''])
  const old = await convertXlsx(await workbook({ date1904: true }))
  assert.match(old.html, /<td>2024-03-01<\/td>/, '1904 date system')
})

test('files that are not workbooks are refused with a sentence', async () => {
  await assert.rejects(convertXlsx(enc('nope')), (e: Error) => e instanceof FormatError && e.message === 'This Excel workbook appears to be corrupted or is not a valid .xlsx file.')
  const empty = new JSZip()
  empty.file('xl/workbook.xml', '<workbook><sheets/></workbook>')
  await assert.rejects(convertXlsx(await empty.generateAsync({ type: 'uint8array' })), /This workbook has no sheets that can be shown\./)
})
