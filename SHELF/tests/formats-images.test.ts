// Pictures and comics: types, format sniffing, multi-page TIFF decoding, comic page order and ComicInfo.xml,
// and the reader's page channel (docs:images / docs:image) on a real temporary database.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import * as UTIF from 'utif2'
import { app } from 'electron'
import { closeDatabase, getDb, openDatabase } from '../electron/main/db/database'
import { readImageInfo, readImagePage } from '../electron/main/services/content'
import { comicInfo, comicPages, displayableImage, imagePageCount, sniffImage } from '../electron/main/formats/images'
import { docTypeFor } from '../electron/main/services/library'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const JPEG_HEAD = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])

/** An uncompressed RGBA TIFF with one page per size given; page i is filled with grey level 40·(i+1). */
function tiff(...sizes: [number, number][]): Uint8Array {
  const base = 4096
  let offset = base
  const ifds = sizes.map(([w, h]) => {
    const ifd = { t256: [w], t257: [h], t258: [8, 8, 8, 8], t259: [1], t262: [2], t273: [offset], t277: [4], t278: [h], t279: [w * h * 4], t284: [1], t338: [1] }
    offset += w * h * 4
    return ifd
  })
  // CommonJS module: its functions are on `default` when imported this way.
  const utif = ((UTIF as unknown as { default?: typeof UTIF }).default ?? UTIF) as unknown as { encode: (i: unknown[]) => ArrayBuffer }
  const head = new Uint8Array(utif.encode(ifds))
  assert.ok(head.length < base)
  const out = new Uint8Array(offset)
  out.set(head)
  let at = base
  sizes.forEach(([w, h], i) => {
    for (let p = 0; p < w * h; p++) out.set([40 * (i + 1), 40 * (i + 1), 40 * (i + 1), 255], at + p * 4)
    at += w * h * 4
  })
  return out
}

let userData: string
before(() => {
  userData = mkdtempSync(join(tmpdir(), 'shelf-images-'))
  ;(app as unknown as { getPath: () => string }).getPath = () => userData
  openDatabase()
})
after(() => {
  closeDatabase()
  rmSync(userData, { recursive: true, force: true })
})

function addDoc(name: string, type: string, bytes: Uint8Array): number {
  const path = join(userData, name)
  writeFileSync(path, bytes)
  return Number(
    getDb()
      .prepare("INSERT INTO documents (path, rel_dir, name, type, size, modified_at, added_at, index_status) VALUES (?, '', ?, ?, ?, 1, 1, 'indexed')")
      .run(path, name, type, bytes.length).lastInsertRowid
  )
}

test('picture and comic extensions', () => {
  for (const n of ['a.jpg', 'b.JPEG', 'c.png', 'd.gif', 'e.webp', 'f.bmp', 'g.tif', 'h.TIFF']) assert.equal(docTypeFor(n), 'image', n)
  assert.equal(docTypeFor('Asterix 01.cbz'), 'cbz')
  assert.equal(docTypeFor('photo.heic'), null, 'formats Chromium cannot show are not added')
})

test('pictures are recognised by their first bytes', () => {
  assert.equal(sniffImage(PNG), 'image/png')
  assert.equal(sniffImage(JPEG_HEAD), 'image/jpeg')
  assert.equal(sniffImage(tiff([2, 2])), 'image/tiff')
  assert.equal(sniffImage(new TextEncoder().encode('GIF89a......')), 'image/gif')
  assert.equal(sniffImage(new TextEncoder().encode('RIFF....WEBPVP8 ')), 'image/webp')
  assert.equal(sniffImage(new TextEncoder().encode('not a picture')), null)
})

test('a multi-page TIFF has one page per image and each page becomes a PNG', async () => {
  const t = tiff([3, 2], [4, 5])
  assert.equal(await imagePageCount(t), 2)
  assert.equal(await imagePageCount(PNG), 1)
  const { createCanvas, loadImage } = await import('@napi-rs/canvas')
  for (const [i, [w, h], grey] of [[0, [3, 2], 40], [1, [4, 5], 80]] as const) {
    const page = await displayableImage(t, i)
    assert.equal(page.mime, 'image/png')
    const img = await loadImage(Buffer.from(page.data))
    assert.deepEqual([img.width, img.height], [w, h], `page ${i + 1} size`)
    const ctx = createCanvas(w, h).getContext('2d')
    ctx.drawImage(img, 0, 0)
    assert.equal(ctx.getImageData(0, 0, 1, 1).data[0], grey, `page ${i + 1} pixels`)
  }
  const same = await displayableImage(PNG)
  assert.equal(same.mime, 'image/png')
  assert.equal(same.data, PNG, 'pictures the browser can show are passed through unchanged')
  await assert.rejects(displayableImage(new TextEncoder().encode('not a picture at all')), /This picture is in a format Shelf cannot show\./)
  await assert.rejects(displayableImage(Uint8Array.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0, 0, 0])), /This TIFF picture could not be read\./)
})

test('comic pages are read in natural order without system files; ComicInfo.xml gives the metadata', async () => {
  const zip = new JSZip()
  for (const n of ['Issue/p10.png', 'Issue/p2.png', 'Issue/p1.png', '__MACOSX/Issue/._p1.png', 'Issue/.thumb.png', 'Issue/notes.txt']) zip.file(n, PNG)
  assert.deepEqual(comicPages(zip), ['Issue/p1.png', 'Issue/p2.png', 'Issue/p10.png'])
  const info = comicInfo(`<?xml version="1.0"?><ComicInfo><Series>Tintin</Series><Number>3</Number><Title>Tintin in America</Title>
    <Writer>Hergé</Writer><Publisher>Casterman</Publisher><Year>1932</Year><LanguageISO>fr</LanguageISO><Summary>Tintin &amp; Snowy go west.</Summary></ComicInfo>`)
  assert.deepEqual(info, { title: 'Tintin #3: Tintin in America', author: 'Hergé', publisher: 'Casterman', year: '1932', language: 'fr', description: 'Tintin & Snowy go west.' })
  assert.equal(comicInfo('<ComicInfo><Title>One-shot</Title></ComicInfo>').title, 'One-shot')
})

test('the reader gets pages by index, for pictures and comics', async () => {
  const zip = new JSZip()
  zip.file('02.png', PNG)
  zip.file('01.jpg', JPEG_HEAD)
  const comic = addDoc('book.cbz', 'cbz', await zip.generateAsync({ type: 'uint8array' }))
  assert.deepEqual(await readImageInfo(comic), { count: 2 })
  assert.equal((await readImagePage(comic, 0)).mime, 'image/jpeg')
  assert.equal((await readImagePage(comic, 1)).mime, 'image/png')
  await assert.rejects(readImagePage(comic, 2), /This page does not exist\./)

  const scan = addDoc('scan.tif', 'image', tiff([2, 2], [2, 2], [2, 2]))
  assert.deepEqual(await readImageInfo(scan), { count: 3 })
  assert.equal((await readImagePage(scan, 2)).mime, 'image/png')

  const empty = addDoc('empty.cbz', 'cbz', await new JSZip().file('readme.txt', 'x').generateAsync({ type: 'uint8array' }))
  await assert.rejects(readImageInfo(empty), /This comic archive contains no pictures\./)
  const broken = addDoc('broken.cbz', 'cbz', new TextEncoder().encode('not a zip'))
  await assert.rejects(readImageInfo(broken), /This comic archive appears to be corrupted or is not a \.cbz \(ZIP\) file\./)
  const text = addDoc('a.txt', 'txt', new TextEncoder().encode('x'))
  await assert.rejects(readImageInfo(text), /Not a picture or comic\./)
})
