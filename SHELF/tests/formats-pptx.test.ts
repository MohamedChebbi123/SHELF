// PowerPoint: slides in presentation order (hidden ones left out), titles as headings, bullets, text boxes,
// tables, pictures, groups, speaker notes, metadata and the thumbnail; one search page per slide.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { convertPptx } from '../electron/main/formats/pptx'
import { FormatError } from '../electron/main/formats/types'
import { docTypeFor } from '../electron/main/services/library'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const sp = (ph: string | null, paras: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${ph === null ? '' : ph ? `<p:ph type="${ph}"/>` : '<p:ph idx="1"/>'}</p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`
const para = (text: string, extra = ''): string => `<a:p>${extra}<a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p>`
const slide = (tree: string, hidden = false): string => `<p:sld ${NS}${hidden ? ' show="0"' : ''}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld></p:sld>`

async function deck(): Promise<Uint8Array> {
  const zip = new JSZip()
  // Slide order comes from presentation.xml, not from the file names.
  zip.file('ppt/presentation.xml', `<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst></p:presentation>`)
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId2" Type="${REL}/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="${REL}/slide" Target="slides/slide2.xml"/>
      <Relationship Id="rId4" Type="${REL}/slide" Target="slides/slide3.xml"/></Relationships>`
  )
  zip.file(
    'ppt/slides/slide2.xml',
    slide(
      sp('ctrTitle', para('Photosynthesis &amp; light')) +
        sp('subTitle', para('Biology 101')) +
        sp('sldNum', para('1'))
    )
  )
  zip.file(
    'ppt/slides/slide1.xml',
    slide(
      sp('title', para('Two stages')) +
        sp('', para('Light reactions') + para('Calvin cycle') + `<a:p><a:pPr><a:buNone/></a:pPr><a:r><a:rPr b="1"/><a:t>Key:</a:t></a:r><a:r><a:t> ATP</a:t></a:r><a:br/><a:r><a:t>and NADPH</a:t></a:r></a:p>`) +
        sp(null, para('Free text box')) +
        `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr/>${sp(null, para('Inside a group'))}</p:grpSp>` +
        `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture" descr="Chloroplast"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId7"/></p:blipFill></p:pic>` +
        `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc gridSpan="2"><a:txBody>${para('Stage')}</a:txBody></a:tc><a:tc hMerge="1"/></a:tr>
          <a:tr><a:tc><a:txBody>${para('Light')}</a:txBody></a:tc><a:tc><a:txBody>${para('Thylakoid')}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
    )
  )
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId7" Type="${REL}/image" Target="../media/image1.png"/><Relationship Id="rId8" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      <Relationship Id="rId9" Type="${REL}/hyperlink" Target="https://example.org" TargetMode="External"/></Relationships>`
  )
  zip.file('ppt/media/image1.png', PNG)
  zip.file('ppt/notesSlides/notesSlide1.xml', `<p:notes ${NS}><p:cSld><p:spTree>${sp('sldImg', '')}${sp('body', para('Mention the exam question.'))}</p:spTree></p:cSld></p:notes>`)
  zip.file('ppt/slides/slide3.xml', slide(sp('title', para('Hidden backup slide')), true))
  zip.file('docProps/thumbnail.jpeg', PNG)
  return zip.generateAsync({ type: 'uint8array' })
}

test('.pptx files are presentations', () => {
  assert.equal(docTypeFor('Lecture 3.PPTX'), 'pptx')
})

test('slides become sections with their title, text, table, picture and notes', async () => {
  const c = await convertPptx(await deck())
  assert.equal(c.pageCount, 2, 'the hidden slide is left out')
  assert.equal(c.title, 'Photosynthesis & light', 'no title property: the first slide title')
  assert.deepEqual(Buffer.from(c.cover!), PNG, 'the presentation’s own thumbnail')
  const [first, second] = c.html.split('<hr>')
  assert.match(first, /^<section>\n<h2>1\. Photosynthesis &amp; light<\/h2>\n<p>Biology 101<\/p>\n<\/section>/, 'the slide number is not text')
  assert.match(second, /<h2>2\. Two stages<\/h2>/)
  assert.match(second, /<ul><li>Light reactions<\/li><li>Calvin cycle<\/li><\/ul><p><strong>Key:<\/strong> ATP<br>and NADPH<\/p>/)
  assert.match(second, /<p>Free text box<\/p>\n<p>Inside a group<\/p>/)
  assert.match(second, /<p><img src="data:image\/png;base64,iVBOR[^"]+" alt="Chloroplast"><\/p>/)
  assert.match(second, /<table><tr><td colspan="2">Stage<\/td><\/tr><tr><td>Light<\/td><td>Thylakoid<\/td><\/tr><\/table>/)
  assert.match(second, /<blockquote><p><em>Speaker notes<\/em><\/p><p>Mention the exam question\.<\/p><\/blockquote>/)
  assert.ok(!c.html.includes('Hidden backup slide'))
  assert.equal(c.pages.length, 2)
  assert.equal(c.pages[0], '1. Photosynthesis & light\nBiology 101')
  assert.ok(c.pages[1].includes('Mention the exam question.'), 'notes are searchable')
})

test('files that are not presentations are refused with a sentence', async () => {
  await assert.rejects(convertPptx(new TextEncoder().encode('nope')), (e: Error) => e instanceof FormatError && e.message === 'This presentation appears to be corrupted or is not a valid .pptx file.')
  const empty = new JSZip()
  empty.file('ppt/presentation.xml', `<p:presentation ${NS}><p:sldIdLst/></p:presentation>`)
  await assert.rejects(convertPptx(await empty.generateAsync({ type: 'uint8array' })), /This presentation has no slides\./)
})
