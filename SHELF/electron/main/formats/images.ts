// Pictures (.jpg, .png, .tif…) and comic archives (.cbz): page lists, TIFF decoding, ComicInfo.xml metadata.
// Used by the indexer (thumbnail, page count), the OCR worker (pictures to recognize) and the image reader.
import JSZip from 'jszip'
import { t as tx } from '../../../shared/i18n'
import { cleanAuthor, cleanTitle, descriptionFrom, yearFrom } from '../indexer/meta'
import { FormatError } from './types'

/** Picture extensions Shelf adds as "image" documents. */
export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff'] as const

/** The picture's MIME type from its first bytes, or null when it is not a picture Shelf can show. */
export function sniffImage(b: Uint8Array): string | null {
  if (b.length < 12) return null
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif'
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) return 'image/tiff'
  return null
}

const arrayBuffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

type Utif = typeof import('utif2')
let utif: Utif | null = null
async function loadUtif(): Promise<Utif> {
  if (!utif) {
    // CommonJS: imported dynamically, the functions may sit on `default`.
    const mod = (await import('utif2')) as Utif & { default?: Utif }
    utif = mod.default ?? mod
  }
  return utif
}

/** The pages of a TIFF (scanners often save several pages in one file). */
async function tiffPages(bytes: Uint8Array): Promise<{ utif: Utif; buffer: ArrayBuffer; pages: import('utif2').IFD[] }> {
  const u = await loadUtif()
  const buffer = arrayBuffer(bytes)
  let pages: import('utif2').IFD[]
  try {
    pages = u.decode(buffer).filter((ifd) => ifd['t256'] && ifd['t257'])
  } catch {
    throw new FormatError(tx('This TIFF picture could not be read.'))
  }
  if (!pages.length) throw new FormatError(tx('This TIFF picture could not be read.'))
  return { utif: u, buffer, pages }
}

/** Number of pages in a picture: several for a multi-page TIFF, otherwise one. */
export async function imagePageCount(bytes: Uint8Array): Promise<number> {
  return sniffImage(bytes) === 'image/tiff' ? (await tiffPages(bytes)).pages.length : 1
}

/** Largest side, in pixels, of a TIFF page converted for display (keeps memory bounded on huge scans). */
const MAX_SIDE = 6000

/**
 * A picture the browser engine can show: the bytes as they are for PNG, JPEG, GIF, WebP and BMP; page `index` of a
 * TIFF converted to PNG.
 */
export async function displayableImage(bytes: Uint8Array, index = 0, maxDecodePixels?: number): Promise<{ data: Uint8Array; mime: string }> {
  const mime = sniffImage(bytes)
  if (!mime) throw new FormatError(tx('This picture is in a format Shelf cannot show.'))
  if (mime !== 'image/tiff') return { data: bytes, mime }
  const { utif: u, buffer, pages } = await tiffPages(bytes)
  const ifd = pages[Math.min(Math.max(0, index), pages.length - 1)]
  const width = ifd['t256'], height = ifd['t257']
  if (maxDecodePixels && Array.isArray(width) && Array.isArray(height) && Number(width[0]) * Number(height[0]) > maxDecodePixels) {
    throw new FormatError('The image exceeds the OCR decode limit (40 megapixels).')
  }
  let rgba: Uint8Array
  try {
    u.decodeImage(buffer, ifd)
    rgba = u.toRGBA8(ifd)
  } catch {
    throw new FormatError(tx('This TIFF picture could not be read.'))
  }
  const { createCanvas } = await import('@napi-rs/canvas')
  const w = ifd.width
  const h = ifd.height
  if (!w || !h || rgba.length < w * h * 4) throw new FormatError(tx('This TIFF picture could not be read.'))
  const full = createCanvas(w, h)
  const ctx = full.getContext('2d')
  const img = ctx.createImageData(w, h)
  img.data.set(rgba.subarray(0, w * h * 4))
  ctx.putImageData(img, 0, 0)
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  if (scale === 1) return { data: await full.encode('png'), mime: 'image/png' }
  const out = createCanvas(Math.round(w * scale), Math.round(h * scale))
  out.getContext('2d').drawImage(full, 0, 0, out.width, out.height)
  return { data: await out.encode('png'), mime: 'image/png' }
}

/* ---------------------------------------------------------------- comics (.cbz) */

const PICTURE = /\.(jpe?g|png|gif|webp|bmp)$/i
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** The archive's pictures in reading order (natural sort: page2 before page10), without hidden or system files. */
export function comicPages(zip: JSZip): string[] {
  return Object.values(zip.files)
    .filter((f) => !f.dir && PICTURE.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name))
    .map((f) => f.name)
    .sort(naturalOrder.compare)
}

export async function openComic(bytes: Uint8Array): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(bytes)
  } catch {
    throw new FormatError(tx('This comic archive appears to be corrupted or is not a .cbz (ZIP) file.'))
  }
}

export interface ComicInfo {
  title: string | null
  author: string | null
  publisher: string | null
  year: string | null
  language: string | null
  description: string | null
}

/** Title, writer, publisher, year, language and summary from a ComicInfo.xml (ComicRack's format). */
export function comicInfo(xml: string): ComicInfo {
  const field = (name: string): string | undefined => new RegExp(String.raw`<${name}>([\s\S]*?)</${name}>`, 'i').exec(xml)?.[1]
  const line = (name: string): string | null => descriptionFrom(field(name))?.replace(/\s+/g, ' ') ?? null
  const series = line('Series')
  const number = line('Number')
  const title = line('Title')
  // "Series #3: Title", "Series #3" or the title alone.
  const name = series ? `${series}${number ? ` #${number}` : ''}${title && title !== series ? `: ${title}` : ''}` : title
  return {
    title: cleanTitle(name),
    author: cleanAuthor(field('Writer')),
    publisher: line('Publisher')?.slice(0, 300) ?? null,
    year: yearFrom(line('Year') ?? undefined),
    language: line('LanguageISO')?.slice(0, 64) ?? null,
    description: descriptionFrom(field('Summary'))
  }
}

export async function comicInfoOf(zip: JSZip): Promise<ComicInfo | null> {
  const entry = Object.values(zip.files).find((f) => !f.dir && /(^|\/)comicinfo\.xml$/i.test(f.name))
  return entry ? comicInfo(await entry.async('string')) : null
}
