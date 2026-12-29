import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { guideExamples, readmeExample } from '../tools/author-guide.mjs'
import { chromium } from 'playwright'
import { createWorld as bundled } from '../dist/living-timeline.js'
import { createWorld } from '../src/index.js'
import * as bundle from '../dist/living-timeline.js'
import vm from 'node:vm'
import { standalone } from '../examples/harbour/build.mjs'

test('Little Harbour rewinds to the same pixels and explains missed departures offline', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'little-harbour-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'scene.html')
  await writeFile(file, await standalone())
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

test('both browser filenames expose Ordinary Hours and keep the original jam API', async () => {
  const current = await import('../dist/ordinary-hours.js')
  assert.deepEqual(Object.keys(current), Object.keys(bundle))
  for (const extension of ['.js', '.d.ts', '.global.js']) {
    const read = base => readFile(new URL('../dist/' + base + extension, import.meta.url), 'utf8')
    const built = await read('ordinary-hours')
    assert.equal(built, await read('living-timeline'))
    if (extension === '.global.js') {
      const context = { structuredClone }
      vm.runInNewContext(built, context)
      assert.equal(context.OrdinaryHours, context.LivingTimeline)
      assert.deepEqual(Object.keys(context.OrdinaryHours).sort(), Object.keys(current))
    }
  }
})

test('the two offline builds expose the same scheduling helpers', async () => {
  const script = await readFile(new URL('../dist/living-timeline.global.js', import.meta.url), 'utf8')
  const global = vm.runInNewContext(script + ';LivingTimeline', { structuredClone })
  for (const api of [bundle, global]) {
    assert.deepEqual([...api.recurring({ every: 3, until: 8 })], [0, 3, 6])
    const w = api.createWorld({ seed: 'test', epoch: 0, dayLength: 24, rules: { shop: api.overnight(22, 6, 24) } })
    assert.equal(w.at(24).active[0].progress, .25)
    assert.equal(w.next('shop', { within: 24 }).start, 46)
    assert.equal(w.inspectCheckpoint(null).reason, 'disabled')
    assert.equal(api.createWorld({ seed: 'game', epoch: 0, clock: () => 17 }).at().time, 17)
    const options = { seed: 'game', epoch: 0, initial: [], checkpoints: { key: 'kit', revision: '1' },
      rules: { wave: { duration: 5 } } }
    const game = api.createWorld(options)
    game.record('wave', 'hi', 2)
    const next = api.createWorld({ ...options, checkpoints: { key: 'kit', revision: '2' } })
    next.migrate(game.save(), { from: '1' })
    assert.equal(next.at(4).active[0].data, 'hi')
    const town = api.createWorld({ seed: 'town', epoch: 0, initial: { street: { May: true, Otto: true } },
      rules: { visit: {
        cooldown: { every: 4, by: ({ data }) => data },
        when: ({ read, data }) => read('street', data)
      } } })
    for (const name of ['May', 'Otto', 'May']) town.record('visit', name, 1)
    assert.equal(town.events(0, 2).length, 2)
    function visitId(names) {
      return api.createWorld({ seed: 'town', epoch: 0,
        plan({ after }) { for (const name of names) after('visit', 1, name) },
        rules: { visit: { occurrenceKey: ({ data }) => data } }
      }).events(0, 2).find(e => e.data === 'May').id
    }
    assert.equal(visitId(['May']), visitId(['Otto', 'May']))
    const street = api.createWorld({ seed: 'late', epoch: 0, rules: {
      walk: { at: 0, duration: 2, end({ handoff }) { handoff('supper', 'May', 1) } },
      supper: {}
    } })
    assert.equal(street.at(2).active[0].data, 'May')
    const cafe = api.createWorld({ seed: 'cafe', epoch: 0, initial: { queue: 2 },
      plan({ after }) { after('visit', 1, 'Ada'); after('visit', 1, 'Bea') },
      rules: { visit: { duration: ({ read }) => read('queue'), start({ state }) { state.queue++ } } }
    })
    cafe.at(0)
    assert.equal(cafe.next('visit', { within: 1, where: e => e.data === 'Bea' }).end, 4)
    assert.equal(w.trace(22, 23).entries[0].outcome, 'accepted')
    assert.equal(api.seasonalTransition(99, { start: 98, end: 3, period: 100, fadeIn: 2 }), .5)
  }
})

test('a returning alpha.1 jam visitor gets the same seed and frame across upgrade and rollback', async t => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const old = new URL('../node_modules/living-timeline-alpha1/dist/', import.meta.url)
  const current = new URL('../dist/', import.meta.url)
  let runtime = old, starter = old
  await page.route('**/*', async route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!['index.html', 'world.js', 'living-timeline.global.js', 'ordinary-hours.global.js'].includes(file)) return route.abort()
    const folder = file.endsWith('.global.js') ? runtime : starter
    await route.fulfill({ body: await readFile(new URL(file, folder)),
      contentType: file.endsWith('js') ? 'text/javascript' : 'text/html' })
  })
  await page.clock.setFixedTime(new Date('2026-12-28T11:23:00Z'))
  async function visit() {
    await page.goto('http://localhost:13440/index.html')
    await page.waitForFunction(() => document.getElementById('time').textContent &&
      document.getElementById('storage').textContent === 'Saved in this browser', null, { timeout: 10000 })
    return Promise.all(['seed', 'data'].map(id => page.locator('#' + id).textContent()))
  }
  const original = await visit()
  assert.ok(original[0] && JSON.parse(original[1]).active.length)
  runtime = current
  assert.deepEqual(await visit(), original)
  starter = current
  assert.deepEqual(await visit(), original)
  assert.match(await page.title(), /Ordinary Hours/)
  assert.ok(await page.evaluate(() => window.OrdinaryHours === window.LivingTimeline))
  assert.deepEqual(await visit(), original)
  runtime = starter = old
  assert.deepEqual(await visit(), original)
})

test('bundled ES module replays the same events and data as source', () => {
  const config = { seed: 'night', epoch: 0, dayLength: 50,
    plan({ after }) { after('pass', 3, { station: 'south' }, 14) },
    rules: { pass: {}, other: { at: [2, 10], duration: 5 } }
  }
  const a = createWorld(config), b = bundled(config)
  assert.deepEqual(a.events(0, 5000), b.events(0, 5000))
  assert.deepEqual(a.at(1011), b.at(1011))
})

test('the starter and every JavaScript recipe run as world.js in an offline kit', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'ordinary-hours-guide-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const file of ['index.html', 'ordinary-hours.global.js']) {
    await copyFile(join('dist', file), join(dir, file))
  }
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.context().setOffline(true)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  for (const { name, source, lang, expected } of await guideExamples('.')) {
    if (lang !== 'js') continue
    const classic = source.replace(/^import (\{[^}]+\}) from 'ordinary-hours'/, 'const $1 = OrdinaryHours')
    await writeFile(join(dir, 'world.js'), classic)
    const [printed] = await Promise.all([
      page.waitForEvent('console', { predicate: msg => msg.type() === 'log', timeout: 5000 }),
      page.goto(pathToFileURL(join(dir, 'index.html')).href)
    ])
    assert.deepEqual(errors, [], name)
    assert.equal(printed.text(), expected, name)
    assert.equal(await page.locator('#data').textContent(), expected, name)
  }
  const handoff = await readmeExample('dist', 'Try a handoff')
  for (const clear of [true, false]) {
    await writeFile(join(dir, 'world.js'), handoff.replace('const clear = true', 'const clear = ' + clear))
    await page.goto(pathToFileURL(join(dir, 'index.html')).href)
    assert.deepEqual(errors, [])
    assert.equal(await page.locator('#data').textContent(), clear ? 'light · accepted' : 'dark · when')
  }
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
