import type { OcrQuality } from '../../../shared/types'

export const QUALITY_DPI: Record<OcrQuality, number> = { fast: 150, balanced: 220, high: 320 }
export function renderScale(width: number, height: number, desired: number, pixels: number): number {
  return Math.min(desired, 4400 / Math.max(width, height), Math.sqrt(pixels / (width * height)))
}

export function recognitionScore(text: string, confidence: number, language: string): number {
  const chars = [...text.replace(/\s/g, '')]
  if (!chars.length) return 0
  const letters = chars.filter((c) => /[\p{L}\p{N}]/u.test(c)).length
  const bad = chars.filter((c) => /[\ufffd\p{Co}\p{Cc}]/u.test(c)).length
  const repeated = /([^\s])\1{6,}/u.test(text)
  const otherScript = language.split('+').every((code) => ['eng', 'fra', 'ara'].includes(code))
    ? chars.filter((c) => /\p{L}/u.test(c) && !(
      (language.includes('eng') || language.includes('fra')) && /\p{Script=Latin}/u.test(c) ||
      language.includes('ara') && /\p{Script=Arabic}/u.test(c)
    )).length : 0
  return confidence * 0.72 + Math.min(15, Math.log2(chars.length + 1) * 2.2) +
    13 * letters / chars.length - 60 * bad / chars.length - 42 * otherScript / chars.length - (repeated ? 12 : 0)
}
