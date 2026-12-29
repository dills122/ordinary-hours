import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { garden, relay } from '../examples/worlds.js'
import { readmeExample } from '../tools/author-guide.mjs'

const engine = { chromium, firefox, webkit }[process.env.PW_ENGINE ?? 'chromium']
const launchOptions = { headless: true, executablePath: process.env.PW_EXECUTABLE_PATH }
const origin = 'http://localhost:12319'
const instant = Date.UTC(2026, 0, 4, 22)
const modules = ['src/index.js', 'src/time.js', 'src/random.js', 'src/seed.js', 'src/timeline.js', 'src/replay.js', 'src/checkpoint.js', 'src/cooldown.js', 'src/storage.js', 'src/history.js', 'examples/worlds.js', 'examples/after-hours.js']

// Intercept the entire test origin. No dev server, real user profile or external traffic.
async function route(context) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname.slice(1)
    if (modules.includes(path)) {
      const body = await readFile(new URL('../' + path, import.meta.url))
      return route.fulfill({ contentType: 'text/javascript', body })
    }
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Timeline test</title>' })
  })
  return context
}

async function tab(context) {
  const page = await context.newPage()
  await page.goto(origin)
  return page
}

async function visit(page, key = 'garden', mode = 'persistent') {
  return page.evaluate(async ({ key, mode, instant }) => {
    const { openSeed } = await import('/src/index.js')
    const { garden } = await import('/examples/worlds.js')
    const handle = await openSeed(key, mode)
    window.handle = handle
    return { seed: handle.seed, mode: handle.mode, at: garden(handle.seed).at(instant) }
  }, { key, mode, instant })
}

test('the README seed example reproduces the hull across browser reloads', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const content = await readmeExample('.', 'Remember just the seed')
  async function sample() {
    await page.addScriptTag({ type: 'importmap',
      content: JSON.stringify({ imports: { 'ordinary-hours': '/src/index.js' } }) })
    const [message] = await Promise.all([
      page.waitForEvent('console', { predicate: msg => msg.type() === 'log', timeout: 5000 }),
      page.addScriptTag({ type: 'module', content })
    ])
    return Promise.all(message.args().map(arg => arg.jsonValue()))
  }
  const first = await sample()
  assert.equal(first[0], 'persistent')
  assert.ok(first[1] && ['blue', 'green', 'red'].includes(first[2]))
  await page.reload()
  assert.deepEqual(await sample(), first)
})

test('the README reload example keeps the seed and counts departures from the first visit', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await browser.newPage()
  const script = await readmeExample('.', 'Try a reload')
  await page.route('**/*', async route => {
    const { origin: host, pathname } = new URL(route.request().url())
    if (host !== origin) return route.abort()
    const file = pathname.slice(1)
    if (!['index.html', 'world.js', 'ordinary-hours.global.js'].includes(file)) return route.abort()
    const body = file === 'world.js' ? script : await readFile(join('dist', file))
    await route.fulfill({ body, contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html' })
  })
  async function visit(time, departures) {
    await page.clock.setFixedTime(new Date(time))
    await page.goto(origin + '/index.html')
    await page.waitForFunction(() => document.getElementById('storage').textContent === 'Saved',
      null, { timeout: 10000 })
    assert.equal(await page.locator('#data').textContent(), 'Departures · ' + departures)
    return page.locator('#seed').textContent()
  }
  const seed = await visit(instant, 1)
  assert.ok(seed)
  assert.equal(await visit(instant + 1, 1), seed)
  assert.equal(await visit(instant + 86_400_000, 2), seed)
})

test('interrupted actions retry at the saved tick without replacing a competing tab', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const page = await tab(context), other = await tab(context)
  for (const fault of ['abort', 'quota']) {
    const key = 'retry/' + fault
    const mount = (page, clock) => page.evaluate(async ({ key, clock }) => {
      const { openWorld } = await import('/src/index.js')
      window.openBook = deeds => openWorld({
        clock: () => clock, deeds, checkpoints: { key, revision: '1', keep: 1 },
        initial: { entries: [] }, rules: {
          sign: { start({ state, event }) { state.entries.push(event.data) } }
        }
      })
      const book = await window.openBook()
      return [book.seed, book.epoch, book.deeds.map(d => d.data)]
    }, { key, clock })

    const [seed] = await mount(page, 10)
    const interrupted = await page.evaluate(async fault => {
      const book = await window.openBook()
      book.record('sign', 'first', 12)
      if (!await book.flush()) throw Error('Missing initial save')
      const put = IDBObjectStore.prototype.put
      let reached = false
      try {
        IDBObjectStore.prototype.put = function (...args) {
          reached = true
          if (fault === 'quota') throw new DOMException('Full', 'QuotaExceededError')
          const request = put.apply(this, args)
          // The put succeeded, but its transaction still has to commit.
          request.addEventListener('success', () => this.transaction.abort())
          return request
        }
        book.record('sign', 'offline', 12)
        const saved = await book.flush()
        window.retryDeeds = book.deeds
        return [reached, saved, book.persistence, book.at(12).state.entries]
      } finally { IDBObjectStore.prototype.put = put }
    }, fault)
    assert.deepEqual(interrupted, [true, false, 'memory', ['first', 'offline']])
    assert.deepEqual(await mount(other, 20), [seed, 10, ['first']])

    // The second tab may extend the durable prefix between opening the
    // retry and writing it. The transaction must recheck the winning branch.
    await page.evaluate(async () => { window.retryBook = await window.openBook(window.retryDeeds) })
    if (fault === 'quota') {
      assert.equal(await other.evaluate(async () => {
        const rival = await window.openBook()
        rival.record('sign', 'rival', 12)
        return rival.flush()
      }), true)
    }
    const result = await page.evaluate(async () => {
      const entries = window.retryBook.at(12).state.entries
      return [entries, await window.retryBook.flush(), window.retryBook.persistence]
    })
    assert.deepEqual(result, [['first', 'offline'], fault === 'abort', fault === 'abort' ? 'indexeddb' : 'memory'])
    await page.reload()
    assert.deepEqual(await mount(page, 30), [seed, 10, ['first', fault === 'abort' ? 'offline' : 'rival']])
  }
})

test('a blocked seed clear cannot erase a visit when the real connection arrives late', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const before = await visit(page, 'late-clear')
  assert.equal(before.mode, 'persistent')
  const result = await page.evaluate(async () => {
    const open = indexedDB.open
    let late
    indexedDB.open = function (...args) {
      const request = open.apply(this, args)
      // Inject just the notification. Let the browser complete the open.
      late = new Promise(resolve => request.addEventListener('success', resolve))
      queueMicrotask(() => request.dispatchEvent(new Event('blocked')))
      return request
    }
    try {
      const status = await window.handle.clear().then(() => 'cleared', () => 'rejected')
      await late
      return status
    } finally { delete indexedDB.open }
  })
  assert.equal(result, 'rejected')
  await page.reload()
  assert.deepEqual(await visit(page, 'late-clear'), before)
})

test('late and cancelled frames cannot evict the newest requested browser save', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const options = { seed: 'Bell', epoch: 0, dayLength: 10, rules: { bell: { at: 1 } },
    checkpoints: { key: 'bell', revision: '1', keep: 1, interval: 1 } }
  const result = await page.evaluate(async options => {
    const { openWorld } = await import('/src/index.js')
    const world = await openWorld(options)
    const pending = world.atAsync(25, { batchSize: 2 })
    world.at(15)
    const late = await pending
    const controller = new AbortController()
    const cancelled = world.atAsync(35, { signal: controller.signal })
    controller.abort()
    return [late.time, await cancelled.then(() => 'resolved', error => error.name),
      world.next('bell', { within: 10 }).start, await world.flush()]
  }, options)
  assert.deepEqual(result, [25, 'AbortError', 21, true])
  await page.reload()
  // Neither the future nor the aborted visit may displace the only checkpoint.
  assert.equal(await page.evaluate(async options => {
    const { openWorld } = await import('/src/index.js')
    const world = await openWorld({ ...options, maxSteps: 1 })
    return world.at(15).time
  }, options), 15)
})

test('a rejected open before reload leaves the first visit for the corrected painting', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const options = { seed: 'June', checkpoints: { key: 'porch', revision: '1' } }
  const error = await page.evaluate(async options => {
    const { openWorld } = await import('/src/index.js')
    try {
      await openWorld({ ...options, clock: () => 100, rules: { visit: { duration: -1 } } })
    } catch (error) { return error.message }
  }, options)
  assert.match(error, /visit.duration/)
  await page.reload()
  const result = await page.evaluate(async options => {
    const { openWorld, DAY } = await import('/src/index.js')
    const world = await openWorld({ ...options, clock: () => DAY + 100, rules: { visit: { duration: 1 } } })
    return [world.epoch, world.at().day, await world.flush()]
  }, options)
  assert.deepEqual(result, [86400100, 0, true])
})

test('a bad animation clock cannot set the first visit or replace a valid save', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const result = await page.evaluate(async () => {
    const { openWorld } = await import('/src/index.js')
    let time = 0.5
    const options = {
      seed: 'Porch', clock: () => time,
      checkpoints: { key: 'porch', revision: '1', interval: 1 },
      rules: { lamp: { at: 1 } }
    }
    async function reject(read) {
      try { await read() } catch (e) {
        if (e instanceof RangeError && /integer milliseconds/.test(e.message)) return
        throw e
      }
      throw new Error('Accepted fractional time')
    }
    await reject(() => openWorld(options))
    time = -10
    const world = await openWorld(options)
    const frame = world.at()
    if (!await world.flush()) throw new Error('Expected IndexedDB')
    let writes = 0
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) { writes++; return put.apply(this, args) }
    try {
      time = 1.5
      await reject(() => world.at())
      await reject(() => world.atAsync(1.5))
      await world.flush()
    } finally { IDBObjectStore.prototype.put = put }
    const next = world.next('lamp', { within: 1 }).start
    time = 100
    const reopened = await openWorld(options)
    const first = await new Promise(resolve => requestAnimationFrame(resolve))
    const stamp = await new Promise(resolve => requestAnimationFrame(resolve))
    const elapsed = Math.floor(stamp - first)
    const resumed = reopened.at(reopened.epoch + elapsed)
    return { writes, next, first: frame.time, origin: resumed.time - elapsed }
  })
  assert.deepEqual(result, { writes: 0, next: -9, first: -10, origin: -10 })
})

test('successful and failed inspections leave the last persisted world alone', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const result = await page.evaluate(async () => {
    const { openWorld } = await import('/src/index.js')
    const world = await openWorld({
      seed: 'rain', epoch: 0, dayLength: 10, maxSteps: 5,
      checkpoints: { key: 'rain', revision: '1', interval: 1 },
      rules: { shower: { at: 1, duration: 4 } }
    })
    world.at(0)
    if (!await world.flush()) throw new Error('Expected IndexedDB')
    let writes = 0, failed = false
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) { writes++; return put.apply(this, args) }
    try {
      const view = world.trace(2, 10)
      try { world.trace(2, 100) } catch (e) { failed = e instanceof RangeError }
      await world.flush()
      return { writes, failed, progress: view.active[0].progress, next: world.next('shower', { within: 1 }).start }
    } finally { IDBObjectStore.prototype.put = put }
  })
  assert.deepEqual(result, { writes: 0, failed: true, progress: .25, next: 1 })
})

test('a filtered forecast sees live queue lengths without saving its predictions', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  async function play(resume) {
    return page.evaluate(async resume => {
      const { openWorld } = await import('/src/index.js')
      let calls = 0
      const w = await openWorld({
        seed: 'Cafe', epoch: 0, checkpoints: { key: 'dining', revision: '1', interval: 1 },
        initial: { queue: 0 }, maxSteps: 3,
        plan({ after }) {
          after('rush', 1)
          for (const who of ['Ada', 'Bea']) after('visit', 2, who)
        },
        rules: {
          rush: { start({ state }) { state.queue = 3 } },
          visit: {
            duration({ read }) { calls++; return read('queue') },
            start({ state }) { state.queue++ }
          }
        }
      })
      if (resume) {
        const frame = w.at(2)
        return { calls, active: frame.active }
      }
      w.at(1)
      if (!await w.flush()) throw new Error('Expected IndexedDB')
      const result = w.next('visit', { within: 1, where: e => e.data === 'Bea' })
      await w.flush()
      return result
    }, resume)
  }
  const visit = await play(false)
  assert.equal(visit.end, 6)
  await page.reload()
  // A cold read exceeds the budget. A published prediction would skip both calls.
  const result = await play(true)
  assert.equal(result.calls, 2)
  assert.deepEqual(result.active[1], { ...visit, progress: 0 })
})

test('an overnight handoff resumes from IndexedDB with the same forecast and successor ID', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  function sample(time) {
    return page.evaluate(async time => {
      const { openWorld } = await import('/src/index.js')
      const w = await openWorld({
        seed: 'Lanterns', epoch: 0, dayLength: 10, checkpoints: { key: 'route', revision: '1' },
        // A cold replay to 10 takes five steps. The restored walk needs only three.
        maxSteps: 3,
        rules: {
          walk: { at: 8, duration: 2, end({ handoff }) { handoff('rest', 'Ada') } },
          rest: { duration: 3, end({ handoff }) { handoff('home', 'Ada', 2) } },
          home: {}
        }
      })
      const [current] = w.at(time).active
      const next = time < 13 ? w.next(time < 10 ? 'rest' : 'home', { within: 3 }) : null
      if (!await w.flush()) throw new Error('Expected IndexedDB')
      return { current, next }
    }, time)
  }
  const walk = await sample(9)
  await page.reload()
  const rest = await sample(10)
  assert.deepEqual(rest.current, { ...walk.next, progress: 0 })
  await page.reload()
  const home = await sample(13)
  assert.deepEqual(home.current, { ...rest.next, progress: 0 })
})

test('keyed visits keep active and pending IDs across an IndexedDB reload', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  async function play(resume) {
    return page.evaluate(async resume => {
      const { openWorld } = await import('/src/index.js')
      const w = await openWorld({
        seed: 'Farwell', epoch: 0, checkpoints: { key: 'lunch', revision: '1' },
        // After reload only a restored world can finish within one step.
        maxSteps: resume ? 1 : 3,
        plan({ after }) { after('visit', 0, 'Ada'); after('visit', 1, 'Bea') },
        rules: { visit: { duration: [5, 10], occurrenceKey: ({ data }) => data } }
      })
      if (resume) return w.at(1)
      const [ada] = w.at(0).active
      const bea = w.next('visit', { within: 1 })
      if (!await w.flush()) throw new Error('Expected IndexedDB')
      return [ada.id, bea.id]
    }, resume)
  }
  const expected = await play(false)
  await page.reload()
  const frame = await play(true)
  assert.deepEqual(frame.active.map(e => e.data), ['Ada', 'Bea'])
  assert.deepEqual(frame.active.map(e => e.id), expected)
})

test('resident cooldowns and narrow reads survive an IndexedDB reload', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  async function play(time) {
    return page.evaluate(async time => {
      const { openWorld } = await import('/src/index.js')
      const w = await openWorld({
        seed: 'doors', epoch: 0, checkpoints: { key: 'doors', revision: 'v1' },
        initial: { door: { May: true, Otto: true }, visits: [] },
        rules: { visit: {
          cooldown: { every: 10, by: ({ data }) => data.who },
          when: ({ data, read }) => read('door', data.who),
          start({ state, event }) { state.visits.push(event.data.who) }
        } }
      })
      w.record('visit', { who: 'May' }, time)
      if (time) w.record('visit', { who: 'Otto' }, time)
      return [w.at(time).state.visits, await w.flush()]
    }, time)
  }
  assert.deepEqual(await play(0), [['May'], true])
  await page.reload()
  assert.deepEqual(await play(9), [['May', 'Otto'], true])
  await page.reload()
  assert.deepEqual(await play(10), [['May', 'Otto', 'May'], true])
})

test('two tabs writing different deeds at the same tick persist only one delivery', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const pages = await Promise.all([tab(context), tab(context)])
  const open = page => page.evaluate(async () => {
    const { openWorld } = await import('/src/index.js')
    window.mail = await openWorld({
      seed: 'letter', epoch: 0, checkpoints: { key: 'mail', revision: '1', keep: 1 },
      initial: { received: [] },
      rules: {
        send: { start({ after, event }) { after('deliver', 3, event.data) } },
        deliver: { start({ state, event }) { state.received.push(event.data) } }
      }
    })
    return window.mail.deeds.map(d => d.data)
  })
  assert.deepEqual(await Promise.all(pages.map(open)), [[], []])
  const results = await Promise.all(pages.map((page, i) => page.evaluate(async i => {
    window.mail.record('send', i, 0)
    return window.mail.flush()
  }, i)))
  assert.equal(results.filter(Boolean).length, 1)
  const winner = results.indexOf(true), stale = pages[1 - winner]
  assert.deepEqual(await stale.evaluate(async () => {
    window.mail.record('send', 'late', 1)
    return [window.mail.at(4).state.received, await window.mail.flush()]
  }), [[1 - winner, 'late'], false])
  await stale.reload()
  assert.deepEqual(await open(stale), [winner])
  assert.deepEqual(await stale.evaluate(() => window.mail.at(4).state.received), [winner])
})

test('record, reload, migrate, reload again and deliver just once in IndexedDB', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  async function play(stage) {
    return page.evaluate(async stage => {
      const { createWorld, openWorld } = await import('/src/index.js')
      const config = {
        seed: 'letter', epoch: 0, checkpoints: { key: 'mail', revision: '1', keep: 1 },
        initial: { received: [] },
        rules: {
          send: { start({ after, cancel, event }) { cancel('post'); after('post', 7, event.data) } },
          post: { start({ state, event }) { state.received.push(event.data) } }
        }
      }
      const next = { ...config, checkpoints: { ...config.checkpoints, revision: '2' } }
      if (stage === 0) {
        const w = await openWorld(config)
        w.record('send', 'draft', 0)
        w.record('send', 'final', 2)
        return w.flush()
      }
      if (stage === 1) {
        const w = await openWorld(config)
        w.at(5)
        const checkpoint = createWorld(next).migrate(w.save(), { from: '1' })
        const fresh = await openWorld({ ...next, checkpoint })
        fresh.at(6)
        return fresh.flush()
      }
      const w = await openWorld(next)
      const before = w.at(8).state
      const after = w.at(15).state
      return [before.received, after.received, await w.flush()]
    }, stage)
  }
  assert.ok(await play(0))
  await page.reload()
  assert.ok(await play(1))
  await page.reload()
  assert.deepEqual(await play(2), [[], ['final'], true])
})

test('overnight schedules and a seasonal wrap match Node after a browser reload', async t => {
  const { afterHours } = await import('../examples/after-hours.js')
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const page = await tab(await route(await browser.newContext()))
  const midnight = Date.UTC(2027, 0, 1)
  const times = [midnight - 1, midnight, midnight + 1, Date.UTC(2027, 0, 8), Date.UTC(2026, 10, 28)]
  const reference = afterHours('Evening')
  const expected = times.map(time => reference.at(time))
  for (let i = 0; i < 2; i++) {
    const frames = await page.evaluate(async times => {
      const { afterHours } = await import('/examples/after-hours.js')
      const scene = afterHours('Evening')
      return times.map(time => scene.at(time))
    }, times)
    assert.deepEqual(frames, expected)
    if (!i) await page.reload()
  }
})

test('persistent seeds survive simultaneous first opens, reloads and a full browser restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'living-timeline-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const launch = async () => route(await engine.launchPersistentContext(dir, launchOptions))
  let context = await launch()
  try {
    const pages = await Promise.all(Array.from({ length: 6 }, () => tab(context)))
    const results = await Promise.all(pages.map(p => visit(p)))
    const first = results[0]
    assert.equal(first.mode, 'persistent')
    for (const result of results) assert.deepEqual(result, first)
    assert.deepEqual(first.at, garden(first.seed).at(instant))
    await pages[0].reload()
    assert.deepEqual(await visit(pages[0]), first)
    const saved = await pages[0].evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open('living-timeline:v1')
      open.onsuccess = () => {
        const db = open.result
        const query = db.transaction('seeds').objectStore('seeds').getAll()
        query.onsuccess = () => resolve(query.result)
        query.onerror = () => reject(query.error)
        db.close()
      }
      open.onerror = () => reject(open.error)
    }))
    assert.deepEqual(saved, [first.seed])
    await context.close()
    context = await launch()
    const page = await tab(context)
    assert.deepEqual(await visit(page), first)
    await page.evaluate(() => new Promise((resolve, reject) => {
      const deletion = indexedDB.deleteDatabase('living-timeline:v1')
      deletion.onsuccess = () => resolve()
      deletion.onerror = () => reject(deletion.error)
      deletion.onblocked = () => reject(new Error('Connection leaked'))
    }))
    const next = await visit(page)
    assert.notEqual(next.seed, first.seed)
    assert.deepEqual(next.at, garden(next.seed).at(instant))
  } finally { await context.close() }
})

test('session seeds survive reload, independent tabs and new sessions get separate seeds', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const a = await tab(context), b = await tab(context)
  const first = await visit(a, 'scene', 'session')
  assert.equal(first.mode, 'session')
  await a.reload()
  assert.deepEqual(await visit(a, 'scene', 'session'), first)
  assert.notEqual((await visit(b, 'scene', 'session')).seed, first.seed)
  assert.notEqual((await visit(a, 'scene', 'persistent')).seed, first.seed)
  await a.close()
  const c = await tab(context)
  assert.notEqual((await visit(c, 'scene', 'session')).seed, first.seed)
})

test('clearing one scene leaves other seeds, user data and existing worlds alone', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const a = await tab(context), b = await tab(context)
  const other = await visit(a, '潮/1')
  await a.evaluate(() => localStorage.setItem('unrelated', 'keep'))
  const first = await visit(a)
  await visit(b)
  assert.equal(await a.evaluate(() => window.handle.clear()), true)
  const fresh = await visit(a)
  assert.notEqual(first.seed, fresh.seed)
  assert.equal(await b.evaluate(() => window.handle.clear()), false)
  assert.deepEqual(await visit(b), fresh)
  assert.deepEqual(await visit(a, '潮/1'), other)
  assert.equal(await b.evaluate(() => localStorage.getItem('unrelated')), 'keep')
  assert.deepEqual(first.at, garden(first.seed).at(instant))
})

test('blocked reads and failed writes fall back explicitly to page memory', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  for (const failure of ['read', 'write']) {
    const context = await route(await browser.newContext())
    await context.addInitScript(failure => {
      if (failure === 'read') {
        for (const key of ['indexedDB', 'sessionStorage']) {
          Object.defineProperty(window, key, { get() { throw new DOMException('denied') } })
        }
      } else {
        IDBObjectStore.prototype.put = () => { throw new DOMException('full') }
        Storage.prototype.setItem = () => { throw new DOMException('full') }
      }
    }, failure)
    const page = await tab(context)
    const session = await visit(page, 'garden', 'session')
    assert.equal(session.mode, 'memory')
    const first = await visit(page)
    assert.notEqual(first.seed, session.seed)
    assert.equal(first.mode, 'memory')
    assert.deepEqual(await visit(page), first)
    assert.equal(await page.evaluate(() => window.handle.clear()), true)
    assert.notEqual((await visit(page)).seed, first.seed)
    await page.reload()
    assert.notEqual((await visit(page)).seed, first.seed)
    await context.close()
  }
})

test('fixed replay and fresh worlds need no storage permission', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const page = await tab(context)
  const result = await page.evaluate(async time => {
    const { garden, relay } = await import('/examples/worlds.js')
    const a = garden()
    return [a.seed, a.at(time), relay('South').at(time), localStorage.length, sessionStorage.length]
  }, instant)
  assert.deepEqual(result, [result[0], garden(result[0]).at(instant), relay('South').at(instant), 0, 0])
})

test('storage still works without Web Locks and removal errors are visible', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined })
    IDBObjectStore.prototype.delete = () => { throw new Error('removal denied') }
  })
  const page = await tab(context)
  const first = await visit(page)
  assert.equal(first.mode, 'persistent')
  await assert.rejects(page.evaluate(() => window.handle.clear()), /removal denied/)
  await page.reload()
  assert.deepEqual(await visit(page), first)
})

test('browser checkpoints restore active history and the original personal epoch on reload', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const [a, b] = await Promise.all([tab(context), tab(context)])
  const open = (page, maxSteps) => page.evaluate(async limit => {
    const { openWorld } = await import('/src/index.js')
    const w = await openWorld({
      checkpoints: { key: 'visitor', revision: 'r1' }, dayLength: 100, backstory: 10_000,
      maxSteps: limit, initial: { n: 0 },
      rules: { enter: { at: 0, duration: 220, start({ state }) { state.n++ } } }
    })
    window.w = w
    return [w.seed, w.epoch, w.persistence]
  }, maxSteps)
  const [first, concurrent] = await Promise.all([open(a, 5000), open(b, 5000)])
  assert.deepEqual(first, concurrent)
  assert.equal(first[2], 'indexeddb')
  const frame = (page, offset) => page.evaluate(offset => window.w.at(window.w.epoch + offset), offset)
  const expected = await frame(a, 10_000)
  assert.equal(expected.state.n, 101)
  await a.evaluate(() => window.w.flush())
  await frame(b, 500)
  await b.evaluate(() => window.w.flush())
  await a.reload()
  assert.deepEqual(await open(a, 4), first)
  assert.deepEqual(await frame(a, 10_000), expected)
  assert.equal((await frame(a, 505)).state.n, 6)
  assert.equal((await frame(a, 10_101)).state.n, 102)
  await a.evaluate(() => window.w.flush())
})

test('a private world is usable without storage and reports page-only retention', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  await context.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('denied') } })
  })
  const page = await tab(context)
  const result = await page.evaluate(async () => {
    const { openWorld } = await import('/src/index.js')
    const checkpoints = { key: 'no-storage', revision: '1' }
    const a = await openWorld({ checkpoints }), b = await openWorld({ checkpoints })
    a.at(a.epoch)
    return [a.seed === b.seed, a.epoch === b.epoch, a.persistence, await a.flush()]
  })
  assert.deepEqual(result, [true, true, 'memory', false])
})

test('host history reloads with maps, restores the recent window and isolates an old read', async t => {
  const browser = await engine.launch(launchOptions)
  t.after(() => browser.close())
  const context = await route(await browser.newContext())
  const page = await tab(context)
  const visit = () => page.evaluate(async () => {
    const { createHistory } = await import('/src/index.js')
    let steps = 0
    const h = createHistory({
      key: 'moon', revision: 'v1', seed: 'ash', keep: 2, initial: () => ({ map: new Map() }),
      step(s, day) { steps++; s.map.set('last', day); return day }
    })
    const loaded = await h.load()
    h.at(1234)
    const advanced = steps
    h.at(1)
    return [loaded, advanced, h.state.map.get('last'), h.size, await h.flush()]
  })
  assert.deepEqual(await visit(), [false, 1235, 1234, 2, true])
  await page.reload()
  assert.deepEqual(await visit(), [true, 0, 1234, 2, true])
})
