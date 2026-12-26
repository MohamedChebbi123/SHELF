// PowerPoint slide layout (electron/main/formats/pptxSlides.ts): shapes at their place, properties inherited from the
// layout and master placeholders and the theme, outlines (preset and custom), tables, pictures, notes, and text that
// stays text (escaped, links limited to the web and email).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { layoutSlides } from '../electron/main/formats/pptxSlides'
import { geometry } from '../electron/main/formats/pptxGeometry'
import { parseXml } from '../electron/main/indexer/epub'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS = `xmlns:a="${A}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (list: Array<[string, string, string, boolean?]>): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`)
    .join('')}</Relationships>`

const xfrm = (x: number, y: number, w: number, h: number, extra = ''): string => `<a:xfrm${extra}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`
const run = (text: string, rPr = ''): string => `<a:r><a:rPr lang="en-US"${rPr}/><a:t>${text}</a:t></a:r>`
const sp = (nv: string, spPr: string, body = '', style = ''): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="s"/><p:cNvSpPr/><p:nvPr>${nv}</p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr>${style}${body ? `<p:txBody><a:bodyPr/>${body}</p:txBody>` : ''}</p:sp>`

const THEME = `<a:theme ${NS} name="T"><a:themeElements>
  <a:clrScheme name="c"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
  <a:dk2><a:srgbClr val="1F3A5F"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1>
  <a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:hlink><a:srgbClr val="0563C1"/></a:hlink></a:clrScheme>
  <a:fontScheme name="f"><a:majorFont><a:latin typeface="Georgia"/><a:ea typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/></a:minorFont></a:fontScheme>
  <a:fmtScheme name="m"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
  <a:lnStyleLst><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
  <a:effectStyleLst/><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`

/** A deck with a master (title style: 44 pt, tx2), one layout (title placeholder position) and the given slides. */
async function deck(slides: Array<{ tree: string; rels?: Array<[string, string, string, boolean?]>; attrs?: string; extra?: string }>, files: Record<string, Uint8Array | string> = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation ${NS}><p:sldMasterIdLst/><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>
     <p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`
  )
  zip.file('ppt/_rels/presentation.xml.rels', rels(slides.map((_, i) => [`rId${i + 10}`, 'slide', `slides/slide${i + 1}.xml`])))
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg2"/></p:bgRef></p:bg><p:spTree>
      ${sp('<p:ph type="title"/>', xfrm(100, 100, 1000, 1000))}
      ${sp('<p:ph type="body" idx="1"/>', xfrm(500000, 2000000, 11000000, 4000000))}
      ${sp('', xfrm(0, 6758000, 12192000, 100000) + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent2"/></a:solidFill>')}
    </p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
    <p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>
    <p:bodyStyle><a:lvl1pPr marL="228600" indent="-228600"><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="2800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr>
    <a:lvl2pPr marL="685800" indent="-228600"><a:buChar char="–"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1400"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`
  )
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'theme', '../theme/theme1.xml'], ['rId2', 'slideLayout', '../slideLayouts/slideLayout1.xml']]))
  zip.file('ppt/theme/theme1.xml', THEME)
  zip.file('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${NS}><p:cSld><p:spTree>${sp('<p:ph type="title"/>', xfrm(609600, 304800, 10972800, 1143000))}</p:spTree></p:cSld></p:sldLayout>`)
  zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]))
  slides.forEach((s, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, `<p:sld ${NS}${s.attrs ?? ''}><p:cSld>${s.extra ?? ''}<p:spTree>${s.tree}</p:spTree></p:cSld></p:sld>`)
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(s.rels ?? [])]))
  })
  for (const [name, data] of Object.entries(files)) zip.file(name, data)
  return zip.generateAsync({ type: 'uint8array' })
}

const sections = (html: string): string[] => html.split('\n')

test('placeholders take their place and look from the layout, the master and the theme', async () => {
  const out = await layoutSlides(await deck([{ tree: sp('<p:ph type="title"/>', '', `<a:p>${run('Quarterly &lt;review&gt;')}</a:p>`) + sp('<p:ph idx="1"/>', '', `<a:p>${run('First')}</a:p><a:p><a:pPr lvl="1"/>${run('Detail')}</a:p>`) }]))
  assert.equal(out.width, 12192000)
  const [slide] = sections(out.html)
  // Position from the layout's title placeholder: 609600 / 12192000 = 5%.
  assert.match(slide, /<div class="pptx-tx" role="heading" aria-level="2" aria-label="Quarterly &lt;review&gt;" style="left:5%;top:4\.4444%;width:90%;height:16\.6667%;/)
  // Master title style: centred, 44 pt bold, tx2 (dk2) in the theme's major font; text stays escaped.
  assert.match(slide, /<p style="font-size:4\.5833cqw;text-align:center;line-height:1\.2"><span style="font-family:'Georgia',serif;font-weight:700;color:#1f3a5f">Quarterly &lt;review&gt;<\/span><\/p>/)
  // Body placeholder by index: master body position, bullets per level, minor font with its stand-in.
  assert.match(slide, /left:4\.101\d*%;top:29\.16\d*%/)
  // The bullet in the master's bullet font (Arial, with its metric-compatible stand-in), hanging in the indent.
  assert.match(slide, /<p style="font-size:2\.9167cqw;padding-left:1\.875cqw;text-indent:-1\.875cqw;line-height:1\.2"><span class="pptx-bu" style="min-width:1\.875cqw;font-size:2\.9167cqw;color:#000000;font-family:'Arial','Liberation Sans',sans-serif;text-indent:0">•<\/span><span style="font-family:'Calibri','Carlito',sans-serif;color:#000000">First<\/span>/)
  assert.match(slide, /<p style="font-size:2\.5cqw;padding-left:5\.625cqw;[^"]*"><span class="pptx-bu"[^>]*>–<\/span><span[^>]*>Detail</)
  // The master's own graphics are drawn, its placeholders are not; the background comes from the theme (bg2 = lt2).
  assert.match(slide, /fill="#ed7d31"/)
  assert.match(slide, /background:#eeeeee;/)
  assert.ok(!slide.includes('left:0.0008%'), 'the master title placeholder is not drawn')
})

test('hidden slides are left out, untitled slides get a label, notes follow the slide', async () => {
  const out = await layoutSlides(
    await deck(
      [
        { tree: sp('', xfrm(0, 0, 100, 100), `<a:p>${run('Free text')}</a:p>`), rels: [['rId5', 'notesSlide', '../notesSlides/notesSlide1.xml']] },
        { tree: sp('<p:ph type="title"/>', '', `<a:p>${run('Backup')}</a:p>`), attrs: ' show="0"' }
      ],
      { 'ppt/notesSlides/notesSlide1.xml': `<p:notes ${NS}><p:cSld><p:spTree>${sp('<p:ph type="body" idx="1"/>', '', `<a:p>${run('Say &lt;hello&gt;')}</a:p>`)}</p:spTree></p:cSld></p:notes>` }
    )
  )
  const all = sections(out.html)
  assert.equal(all.length, 1)
  assert.match(all[0], /^<section class="pptx-slide" aria-label="Slide 1"><h2 class="pptx-label">Slide 1<\/h2>/)
  assert.match(all[0], /<div class="pptx-notes"><p class="pptx-notes-label">Speaker notes<\/p><p>Say &lt;hello&gt;<\/p><\/div><\/section>$/)
  // A shape that is not a text box centres its text, and takes the presentation's default text style.
  assert.match(all[0], /justify-content:center/)
  assert.match(all[0], /font-size:1\.875cqw/)
})

test('fills, lines and theme style references', async () => {
  const style = `<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>`
  const grad = `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"><a:alpha val="50000"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>`
  const out = await layoutSlides(
    await deck([
      {
        tree:
          sp('', xfrm(0, 0, 1000000, 500000) + '<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>', `<a:p>${run('Styled')}</a:p>`, style) +
          sp('', xfrm(0, 0, 1000000, 500000, ' rot="5400000" flipH="1"') + `<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>${grad}<a:ln w="25400"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill><a:prstDash val="dash"/></a:ln>`) +
          sp('', xfrm(0, 0, 1000000, 0) + '<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="333333"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>')
      }
    ])
  )
  const [slide] = sections(out.html)
  // fillRef and lnRef with their colours as phClr: accent1, and accent1 50% darker (as PowerPoint shows it); theme line 2.
  assert.match(slide, /<path d="M83335 0L916665 0A83335 83335 0 0 1 1000000 83335L[^"]+Z" fill="#4472c4" stroke="#2f528f" stroke-width="25400"/)
  assert.match(slide, /color:#ffffff">Styled/, 'fontRef colour')
  assert.match(slide, /<linearGradient id="user-content-pptx1" x1="0\.5" y1="0" x2="0\.5" y2="1"><stop offset="0" stop-color="#ff0000"\/><stop offset="1" stop-color="#0000ff" stop-opacity="0\.5"\/><\/linearGradient>/)
  assert.match(slide, /fill="url\(#user-content-pptx1\)"/)
  assert.match(slide, /stroke-dasharray="101600 76200"/)
  // Rotated a quarter turn and mirrored: the matrix carries both.
  assert.match(slide, /<g transform="matrix\(0 -1 -1 0 750000 750000\)">/)
  // A line with no height keeps its stroke, and gets its arrowhead at the end.
  assert.match(slide, /<path d="M0 0L1000000 0" fill="none" stroke="#333333" stroke-width="12700"[^>]*\/><path d="M1000000 0L961900 19050L961900 -19050Z" fill="#333333"\/>/)
})

test('custom geometry follows its guides and path coordinates', () => {
  const cust = parseXml(
    `<a:spPr xmlns:a="${A}"><a:custGeom><a:avLst/><a:gdLst><a:gd name="half" fmla="*/ w 1 2"/><a:gd name="inset" fmla="+- half 0 10"/></a:gdLst><a:rect l="inset" t="0" r="w" b="h"/>
     <a:pathLst><a:path w="100" h="50"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="0"/></a:lnTo><a:arcTo wR="10" hR="10" stAng="16200000" swAng="5400000"/><a:close/></a:path>
     <a:path fill="none"><a:moveTo><a:pt x="0" y="h"/></a:moveTo><a:cubicBezTo><a:pt x="half" y="0"/><a:pt x="half" y="0"/><a:pt x="w" y="h"/></a:cubicBezTo></a:path></a:pathLst></a:custGeom></a:spPr>`
  ).documentElement
  const g = geometry(cust, 200, 100)
  assert.equal(g.paths.length, 2)
  // Path space 100 × 50 scaled to 200 × 100; the arc's radii scale with it.
  assert.equal(g.paths[0].d, 'M0 0L200 0A20 20 0 0 1 220 20Z')
  assert.equal(g.paths[1].d, 'M0 100C100 0 100 0 200 100')
  assert.equal(g.paths[1].fill, false)
  assert.deepEqual(g.text, [90, 0, 200, 100])
  // Presets without a drawing here fall back to a rectangle.
  const unknown = geometry(parseXml(`<a:spPr xmlns:a="${A}"><a:prstGeom prst="lightningBolt"/></a:spPr>`).documentElement, 10, 10)
  assert.equal(unknown.paths[0].d, 'M0 0L10 0L10 10L0 10Z')
})

test('tables take cell fills, borders and the table style', async () => {
  const tableStyles = `<a:tblStyleLst xmlns:a="${A}" def="{S}"><a:tblStyle styleId="{S}" styleName="s">
    <a:wholeTbl><a:tcTxStyle><a:schemeClr val="dk1"/></a:tcTxStyle><a:tcStyle><a:tcBdr><a:insideH><a:ln w="12700"><a:solidFill><a:srgbClr val="AAAAAA"/></a:solidFill></a:ln></a:insideH></a:tcBdr><a:fill><a:solidFill><a:srgbClr val="F0F0F0"/></a:solidFill></a:fill></a:tcStyle></a:wholeTbl>
    <a:firstRow><a:tcTxStyle b="on"><a:schemeClr val="lt1"/></a:tcTxStyle><a:tcStyle><a:tcBdr/><a:fill><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:fill></a:tcStyle></a:firstRow></a:tblStyle></a:tblStyleLst>`
  const cell = (t: string, extra = '', tcPr = ''): string => `<a:tc${extra}><a:txBody><a:bodyPr/><a:p>${run(t)}</a:p></a:txBody><a:tcPr${tcPr}/></a:tc>`
  const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(1219200, 685800, 6096000, 1000000).replace(/a:xfrm/g, 'p:xfrm')}
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid><a:gridCol w="4064000"/><a:gridCol w="2032000"/></a:tblGrid>
    <a:tr h="370840">${cell('Name')}${cell('Score')}</a:tr><a:tr h="370840">${cell('Ada &amp; co', ' gridSpan="2"')}<a:tc hMerge="1"/></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  const zipFiles = { 'ppt/tableStyles.xml': tableStyles }
  const bytes = await deck([{ tree: frame }], zipFiles)
  // The presentation names its table styles part.
  const zip = await JSZip.loadAsync(bytes)
  zip.file('ppt/_rels/presentation.xml.rels', (await zip.file('ppt/_rels/presentation.xml.rels')!.async('string')).replace('</Relationships>', `<Relationship Id="rId99" Type="${REL}/tableStyles" Target="tableStyles.xml"/></Relationships>`))
  const out = await layoutSlides(await zip.generateAsync({ type: 'uint8array' }))
  const [slide] = sections(out.html)
  assert.match(slide, /<table class="pptx-tbl" style="left:10%;top:10%;width:50%;"><colgroup><col style="width:66\.667%"><col style="width:33\.333%"><\/colgroup>/)
  assert.match(slide, /<td style="background:#4472c4;[^"]*"><p style="font-size:1\.4583cqw;line-height:1\.2"><span style="[^"]*font-weight:700;color:#ffffff">Name<\/span>/, 'first row: accent fill, bold light text, other-text size')
  assert.match(slide, /<td colspan="2" style="background:#f0f0f0;border-top:0\.1042cqw solid #aaaaaa;[^"]*"><p[^>]*><span style="[^"]*color:#000000">Ada &amp; co<\/span>/)
  assert.match(slide, /<tr style="height:3\.0417cqw">/)
})

test('pictures are embedded, cropped and linked text is limited to the web', async () => {
  const pic = `<p:pic><p:nvPicPr><p:cNvPr id="3" name="p" descr="A &quot;logo&quot;"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="25000" r="25000"/><a:stretch/></p:blipFill><p:spPr>${xfrm(0, 0, 6096000, 3429000)}<a:prstGeom prst="ellipse"/></p:spPr></p:pic>`
  const emf = `<p:pic><p:nvPicPr><p:cNvPr id="4" name="e"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId3"/></p:blipFill><p:spPr>${xfrm(0, 0, 100, 100)}</p:spPr></p:pic>`
  const links = sp('', xfrm(0, 0, 1000000, 1000000), `<a:p><a:r><a:rPr lang="en-US"><a:hlinkClick r:id="rId4"/></a:rPr><a:t>site</a:t></a:r><a:r><a:rPr lang="en-US"><a:hlinkClick r:id="rId5"/></a:rPr><a:t>script</a:t></a:r>${run('font', '><a:latin typeface="Evil&quot;;}body{x:url(y)"/></a:rPr><a:rPr')}</a:p>`)
  const out = await layoutSlides(
    await deck(
      [{ tree: pic + emf + links, rels: [['rId2', 'image', '../media/image1.png'], ['rId3', 'image', '../media/image2.emf'], ['rId4', 'hyperlink', 'https://example.org/a?b=1&c=2', true], ['rId5', 'hyperlink', 'javascript:alert(1)', true]] }],
      { 'ppt/media/image1.png': PNG, 'ppt/media/image2.emf': PNG }
    )
  )
  const [slide] = sections(out.html)
  assert.match(slide, /<div class="pptx-pic" style="left:0%;top:0%;width:50%;height:50%;border-radius:50%;"><img src="data:image\/png;base64,iVBOR[^"]+" alt="A &quot;logo&quot;" style="left:-50%;top:0%;width:200%;height:100%;"><\/div>/)
  assert.deepEqual(out.warnings, ['Picture format not shown: image2.emf'])
  assert.match(slide, /<a href="https:\/\/example\.org\/a\?b=1&amp;c=2"><span style="[^"]*text-decoration:underline[^"]*color:#0563c1">site<\/span><\/a>/)
  assert.match(slide, /<span style="[^"]*">script<\/span>/)
  assert.ok(!slide.includes('javascript:'))
  // A font name cannot leave its declaration.
  assert.match(slide, /font-family:'Evilbodyxurly',sans-serif/)
})
