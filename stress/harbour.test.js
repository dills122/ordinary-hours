import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

test('Little Harbour rewinds to the same pixels and explains missed departures offline', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'little-harbour-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'index.html')
  await copyFile(new URL('../dist/little-harbour.html', import.meta.url), file)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(pathToFileURL(file).href)
  const pixels = () => page.locator('canvas').evaluate(canvas => canvas.toDataURL())
  const opening = await pixels()
  assert.equal(await page.textContent('#summary'), 'Ferry 50% across')
  await page.locator('.cancel').first().click()
  assert.equal(await page.textContent('#clock'), '06:00')
  assert.equal(await page.textContent('#summary'), 'Ferry cancelled by fog')
  await page.click('#inspect')
  await page.click('#traceTab')
  const trace = JSON.parse(await page.textContent('#json'))
  assert.equal(trace.entries.filter(e => e.outcome === 'when').length, 2)
  await page.keyboard.press('Escape')
  await page.check('[name=fog][value=Clear]')
  assert.equal(await page.locator('.cancel').count(), 0)
  assert.equal(await page.textContent('#summary'), 'Ferry 0% across')
  assert.ok((await pixels()) !== opening)
  await page.check('[name=fog][value=Auto]')
  await page.locator('#scrub').evaluate(input => {
    input.value = '1125'
    input.dispatchEvent(new Event('input'))
  })
  assert.ok((await pixels()) === opening)
  assert.deepEqual(errors, [])
})
