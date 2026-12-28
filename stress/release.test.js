import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createWorld as bundled } from '../dist/living-timeline.js'
import { createWorld } from '../src/index.js'

test('bundled ES module replays the same events and data as source', () => {
  const config = { seed: 'night', epoch: 0, dayLength: 50,
    plan({ after }) { after('pass', 3, { station: 'south' }, 14) },
    rules: { pass: {}, other: { at: [2, 10], duration: 5 } }
  }
  const a = createWorld(config), b = bundled(config)
  assert.deepEqual(a.events(0, 5000), b.events(0, 5000))
  assert.deepEqual(a.at(1011), b.at(1011))
})

test('the global script and starter run from a file without a network connection', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.context().setOffline(true)
  await page.clock.setFixedTime(new Date('2026-12-28T11:23:00Z'))
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.waitForFunction(() => document.getElementById('time').textContent, null, { timeout: 10000 })
  const frame = JSON.parse(await page.locator('#data').textContent())
  assert.equal(frame.active[0].type, 'transit')
  assert.equal(frame.state.passes, frame.day * 24 + 11)
  assert.deepEqual(errors, [])
})
