import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'
import { createCanvas } from '@napi-rs/canvas'
import { writePdfFixtures } from './ocr-benchmark-fixtures.mjs'

const root = mkdtempSync(join(tmpdir(), 'shelf-ocr-ui-'))
const { mixed } = await writePdfFixtures(root)
const picture = join(root, 'ocr-picture.png')
const bitmap = createCanvas(900, 400)
const ctx = bitmap.getContext('2d')
ctx.fillStyle = '#fff'
ctx.fillRect(0, 0, 900, 400)
ctx.fillStyle = '#111'
ctx.font = '40px Arial'
ctx.fillText('The harbor has a blue lighthouse.', 50, 160)
writeFileSync(picture, await bitmap.encode('png'))
const env = { ...process.env, SHELF_USER_DATA: join(root, 'profile') }
delete env.ELECTRON_RUN_AS_NODE
const installed = process.argv[2]
const executablePath = installed ? resolve(installed) : createRequire(import.meta.url)('electron')
const app = await _electron.launch({ executablePath, args: [...(installed ? [] : [process.cwd()]), '--lang=en-US', picture, mixed], env, timeout: 18_000 })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(14_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  async function until(check, max = 20_000) {
    const end = Date.now() + max
    while (Date.now() < end) {
      const value = await check()
      if (value) return value
      await new Promise((resolve) => setTimeout(resolve, 75))
    }
    throw new Error('Desktop OCR check timed out. Profile: ' + env.SHELF_USER_DATA)
  }

  const docs = await until(() => page.evaluate(async () => {
    const records = await window.shelf.invoke('docs:query', { nav: 'all', sort: 'name-asc' })
    return records.length === 2 && records.every((doc) => doc.indexStatus !== 'pending' && doc.pageCount) ? records : null
  }))
  const pdfId = docs.find((doc) => doc.type === 'pdf').id
  const picId = docs.find((doc) => doc.type === 'image').id
  await page.locator('[data-tour="reader-ocr"]').getByRole('button', { name: 'Text recognition (OCR)' }).click()
  await page.getByLabel('OCR language', { exact: true }).selectOption('eng')
  await page.getByLabel('To page', { exact: true }).fill('4')
  await page.getByRole('button', { name: 'Recognize text', exact: true }).click()
  const finished = (id) => until(() => page.evaluate(async (documentId) => {
    const job = await window.shelf.invoke('ocr:status', documentId)
    if (job?.status === 'failed') throw new Error(job.error)
    return job?.status === 'done' ? job : null
  }, id))
  const job = await finished(pdfId)
  assert.deepEqual(job.pageStates, { blank: 1, completed: 2, skipped: 1 })
  const layout = await page.evaluate((id) => window.shelf.invoke('ocr:layout', id, 3), pdfId)
  assert.ok(layout.words.some((word) => word.text.includes('lighthouse')))
  await page.locator('[data-shelf="sidebar-search"]').click()
  await page.getByRole('dialog', { name: 'Search documents' }).getByRole('textbox').fill('lighthouse')
  const result = page.locator('[data-idx]').filter({ hasText: 'mixed-ocr' }).first()
  await result.getByRole('button', { name: 'Matching passages' }).click()
  await result.locator('button:has(mark)').filter({ hasText: 'p. 3' }).first().click()
  const token = page.locator('[data-page="3"] [data-ocr-layer] span').filter({ hasText: 'lighthouse' }).first()
  await token.waitFor()
  await page.waitForFunction(() => [...(CSS.highlights.get('shelf-current') ?? [])].some((range) => range.toString().includes('lighthouse')))
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rotate right', exact: true }).click()
  const pageNumber = page.getByRole('textbox', { name: 'Page number' })
  await pageNumber.fill('3')
  await pageNumber.press('Enter')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-page="3"] [data-ocr-layer] span')].some(
    (span) => span.textContent?.includes('lighthouse') && span.style.transform.includes('rotate(90deg)')
  ))
  await token.evaluate((span) => {
    const range = document.createRange()
    range.selectNodeContents(span)
    document.getSelection().removeAllRanges()
    document.getSelection().addRange(range)
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await page.getByRole('button', { name: 'Highlight yellow', exact: true }).click()
  await until(() => page.evaluate(async (id) => (await window.shelf.invoke('highlights:list', id)).some((item) => item.page === 3 && JSON.parse(item.location).ocr), pdfId))
  await page.evaluate((id) => window.shelf.invoke('ocr:start', id, 'eng'), picId)
  await finished(picId)
  await page.locator('[data-shelf="tab"]').filter({ hasText: 'ocr-picture' }).click()
  await page.locator('[data-shelf="image-reader"] [data-ocr-layer] span').filter({ hasText: 'lighthouse' }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Verified footer-page OCR, blank-page detection, precise PDF search, rotation, OCR PDF annotations and selectable picture text.')
} finally {
  await app.close()
}
