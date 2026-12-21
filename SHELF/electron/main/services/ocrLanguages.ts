import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { t as tx } from '../../../shared/i18n'
import type { OcrLanguage } from '../../../shared/types'

/** Language packs shipped with Shelf (tessdata 4.0 "best_int", from the @tesseract.js-data packages). */
const BUNDLED: Record<string, string> = { eng: 'English', fra: 'French', ara: 'Arabic' }
const NAMES: Record<string, string> = {
  ...BUNDLED,
  deu: 'German',
  spa: 'Spanish',
  ita: 'Italian',
  por: 'Portuguese',
  nld: 'Dutch',
  tur: 'Turkish',
  rus: 'Russian',
  chi_sim: 'Chinese (Simplified)',
  jpn: 'Japanese'
}

function tessdataDir(): string {
  const dir = join(app.getPath('userData'), 'tessdata')
  mkdirSync(dir, { recursive: true })
  return dir
}

function bundledFile(code: string): string {
  return join(app.getAppPath(), 'node_modules', '@tesseract.js-data', code, '4.0.0_best_int', `${code}.traineddata.gz`)
}

export function listLanguages(): OcrLanguage[] {
  const installed = readdirSync(tessdataDir())
    .map((f) => /^([a-z_]+)\.traineddata\.gz$/.exec(f)?.[1])
    .filter((c): c is string => Boolean(c) && !(c! in BUNDLED))
  return [
    ...Object.entries(BUNDLED)
      .filter(([code]) => existsSync(bundledFile(code)))
      .map(([code, name]) => ({ code, name, bundled: true })),
    ...installed.map((code) => ({ code, name: NAMES[code] ?? code, bundled: false }))
  ]
}

/** Copies a user-chosen .traineddata(.gz) file into Shelf's language folder (never downloaded). */
export function installLanguage(file: string): OcrLanguage {
  const m = /^([a-z_]{3,12})\.traineddata(\.gz)?$/i.exec(basename(file))
  if (!m) throw new Error(tx('Choose a Tesseract language file named like "deu.traineddata" or "deu.traineddata.gz".'))
  const code = m[1].toLowerCase()
  // Real language files are 1–50 MB; refuse anything absurd before reading it into memory.
  if (statSync(file).size > 200 * 1024 * 1024) throw new Error(tx('This file is too large to be a Tesseract language file.'))
  const data = readFileSync(file)
  const gz = data[0] === 0x1f && data[1] === 0x8b ? data : gzipSync(data)
  try {
    const raw = gunzipSync(gz, { maxOutputLength: 120 * 1024 * 1024 })
    const sections = raw.readUInt32LE(0)
    if (!sections || sections > 256 || raw.length < 10_000 || 4 + sections * 8 > raw.length) throw new Error()
    const first = Array.from({ length: sections }, (_, i) => raw.readBigInt64LE(4 + i * 8)).find((offset) => offset >= 0)
    if (first === undefined || first < BigInt(4 + sections * 8) || first >= BigInt(raw.length)) throw new Error()
  } catch {
    throw new Error(tx('This language file looks incomplete.'))
  }
  writeFileSync(join(tessdataDir(), `${code}.traineddata.gz`), gz)
  return { code, name: NAMES[code] ?? code, bundled: code in BUNDLED }
}

/** Ensures every requested language file is present in the local language folder used by the OCR worker. */
export function prepareLanguages(language: string): string {
  const dir = tessdataDir()
  for (const code of language.split('+')) {
    const target = join(dir, `${code}.traineddata.gz`)
    if (existsSync(target)) continue
    if (code in BUNDLED && existsSync(bundledFile(code))) copyFileSync(bundledFile(code), target)
    else throw new Error(tx('The OCR language “{code}” is not installed. Add it in Settings → Text recognition (OCR).', { code }))
  }
  return dir
}
