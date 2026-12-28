// Compare renders privately. No pictures are written to disk.
import { chromium } from 'playwright'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const [before, after] = process.argv.slice(2)
if (!before || !after) throw Error('Pass the baseline and adapted repository directories')
const browser = await chromium.launch({ args: ['--use-angle=swiftshader'] })
async function frame(root, town, seed, date) {
  const page = await browser.newPage({ viewport: { width: 768, height: 432 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    const url = pathToFileURL(resolve(root, 'dist/index.html'))
    url.search = new URLSearchParams({ still: '1', msaa: '0', town, seed })
    await page.goto(url.href)
    await page.waitForFunction(() => window.CAFE)
    const result = await page.evaluate(time => {
      const { view, at } = window.CAFE
      view.size(768, 432, 1, 0.75)
      view.look(1, 0.5, 1)
      at(time)
      view.draw()
      const gl = view.gl.getContext()
      gl.finish()
      return { png: view.gl.domElement.toDataURL(), strokes: view.paint.count, error: gl.getError() }
    }, Date.parse(date))
    assert.deepEqual(errors, [])
    assert.equal(result.error, 0)
    assert.ok(result.strokes > 0 && result.png.length > 50000)
    return result
  } finally { await page.close() }
}

try {
  for (const scene of [
    ['Kittisea', '', '2026-12-27T18:15:00Z'],
    ['Kittisea', '', '2027-01-01T04:59:59Z'],
    ['Kittisea', '', '2027-01-01T05:00:00Z'],
    ['Codmouth', '4r-k3f9x', '2027-06-18T15:30:00Z'],
    ['Eelby', '0-aaaaa', '2027-02-16T03:12:00Z']
  ]) {
    const a = await frame(before, ...scene), b = await frame(after, ...scene)
    console.log(scene[0], scene[2], a.strokes, b.strokes, 'identical PNG', a.png === b.png)
    assert.ok(a.png === b.png, 'Different canvas for ' + scene.join(' '))
  }
} finally { await browser.close() }
