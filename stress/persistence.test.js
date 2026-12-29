import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import * as engine from '../src/index.js'

function setup(t) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
  globalThis.window = { indexedDB: new IDBFactory() }
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'window', before)
    else delete globalThis.window
  })
}
const options = {
  seed: 'river', epoch: 0, dayLength: 100,
  checkpoints: { key: 'fish', revision: 'v1', keep: 3, interval: 100 },
  initial: { eggs: 0 },
  rules: { lay: { at: 0, duration: 141, start({ state }) { state.eggs++ } } }
}
const open = extra => engine.openWorld({ ...options, ...extra })

test('flushing a retry at a saved tick writes the entire extended action log', async t => {
  setup(t)
  for (const previous of [false, true]) {
    const spec = { ...options, seed: 'tied-' + previous }
    const original = await engine.openWorld(spec)
    if (previous) original.record('lay', 'saved', 5)
    original.at(5)
    assert.equal(await original.flush(), true)

    const copy = engine.createWorld({ ...spec, deeds: original.deeds })
    copy.record('lay', 'retried', 5)
    const retry = await engine.openWorld({ ...spec, deeds: copy.deeds })
    assert.deepEqual(retry.at(5), copy.at(5))
    // No manual save or forward read should be necessary to persist the retry.
    assert.equal(await retry.flush(), true)
    const recovered = await engine.openWorld(spec)
    assert.deepEqual(recovered.deeds, copy.deeds)
    assert.deepEqual(recovered.at(5), copy.at(5))
  }
})

test('a player action persists immediately and a stale tab cannot replace it', async t => {
  setup(t)
  const a = await open(), stale = await open()
  stale.at(1000)
  await stale.flush()
  const first = a.record('lay', 11, 5)
  assert.ok(await a.flush())
  stale.record('lay', 22, 1010)
  assert.equal(await stale.flush(), false)
  const b = await open()
  assert.deepEqual(b.deeds, [first])
  assert.deepEqual(b.at(1100), a.at(1100))
  assert.ok(await b.flush())
  await assert.rejects(open({ deeds: [] }), /game checkpoint/)
})

test('a supplied migrated save supersedes a plain preview at the new revision', async t => {
  setup(t)
  const preview = await open()
  preview.at(200)
  await preview.flush()
  const old = engine.createWorld({ ...options, checkpoints: { ...options.checkpoints, revision: 'old' } })
  old.at(10)
  const checkpoint = engine.createWorld(options).migrate(old.save(), {
    from: 'old', migrateState: () => ({ eggs: 25 })
  })
  const game = await open({ checkpoint })
  assert.equal(game.at(10).state.eggs, 25)
  assert.ok(await game.flush())
  assert.equal((await open()).at(10).state.eggs, 25)
})

test('openWorld uses game time for first visit, reload and implicit reads only', async t => {
  setup(t)
  let time = 25
  const config = { epoch: undefined, backstory: 5, clock: () => time }
  const first = await open(config)
  assert.equal(first.epoch, 20)
  assert.equal(first.at().time, 25)
  assert.ok(await first.flush())
  time = 105
  const again = await open(config)
  assert.equal(again.epoch, 20)
  assert.deepEqual((await again.atAsync()), first.at(105))
  assert.equal(again.next('lay', { within: 20 }).start, 120)
  assert.equal(again.save().time, 105)
  const explicit = await open({ clock: () => { throw Error('paused') } })
  assert.equal(explicit.at(0).time, 0)
})

test('failed automatic serialization never publishes a partial async save', async t => {
  setup(t)
  const w = await open({ plan({ state, day }) { if (day > 0) state.extra = new Set() } })
  const initial = w.at(0)
  await assert.rejects(w.atAsync(101), /JSON/)
  assert.equal(w.save().time, 0)
  assert.deepEqual(w.at(0), initial)
  assert.equal(await w.flush(), true)
})

test('a bad option cannot silently set the epoch of a later first visit', async t => {
  setup(t)
  const invalid = { ...options.checkpoints, keep: 0 }
  await assert.rejects(open({ epoch: undefined, backstory: 1000000, checkpoints: invalid }), /positive/)
  const before = Date.now()
  const w = await open({ epoch: undefined })
  assert.ok(w.epoch >= before)
  await assert.rejects(open({ backstory: 0 }), /epoch or backstory/)
  await assert.rejects(open({ seed: '' }), /seed string/)
  await assert.rejects(open({ checkpoints: undefined }), /key/)
  await assert.rejects(open({ epoch: undefined, backstory: -1 }), /backstory/)
})

test('rejected first visits leave no start time, even after loading a saved game', async t => {
  setup(t)
  // A shared game with an explicit epoch can already exist at the proposed time.
  const shared = await open()
  const deed = shared.record('lay', null, 1)
  assert.equal(await shared.flush(), true)

  let time = 0
  const personal = { epoch: undefined, clock: () => time }
  await assert.rejects(open({ ...personal, rules: { lay: { duration: -1 } } }), /lay.duration/)
  await assert.rejects(open({ ...personal, deeds: [] }), /stored game checkpoint/)
  time = 125
  const retry = await open({ ...personal, backstory: 25 })
  assert.equal(retry.epoch, 100)
  assert.equal(retry.at().day, 0)
  assert.deepEqual(retry.deeds, [])
  assert.equal(await retry.flush(), true)
  assert.deepEqual((await open()).deeds, [deed])
})

test('racing first visits share a start time and run each initializer and clock once', async t => {
  setup(t)
  const counts = [0, 0]
  const clocks = [0, 0]
  const worlds = await Promise.all([100, 500].map((time, i) => open({
    epoch: undefined, clock() { clocks[i]++; return time },
    initial() { counts[i]++; return { eggs: 0 } }
  })))
  assert.deepEqual(counts, [1, 1])
  assert.deepEqual(clocks, [1, 1])
  const epoch = worlds[0].epoch
  assert.ok(epoch === 100 || epoch === 500)
  for (const world of worlds) {
    assert.equal(world.epoch, epoch)
    assert.deepEqual(world.at(600), engine.createWorld({ ...options, epoch }).at(600))
    assert.equal(await world.flush(), true)
  }
  assert.equal((await open({ epoch: undefined, clock: () => 700 })).epoch, epoch)
})

test('a blocked checkpoint database falls back immediately and closes a late connection', async t => {
  setup(t)
  let closed = false
  const request = { result: { close() { closed = true } } }
  window.indexedDB = { open() {
    queueMicrotask(() => request.onblocked())
    return request
  } }
  const a = await open({ epoch: undefined, seed: 'blocked' })
  assert.equal(a.persistence, 'memory')
  request.onsuccess()
  assert.equal(closed, true)
  const b = await open({ epoch: undefined, seed: 'blocked', backstory: 1000 })
  assert.equal(b.epoch, a.epoch)
  a.at(a.epoch)
  assert.equal(await a.flush(), false)
})

test('an unexpected checkpoint schema leaves the original seed database intact', async t => {
  setup(t)
  const original = await engine.openSeed('fish')
  await new Promise((resolve, reject) => {
    const request = window.indexedDB.open('living-timeline:checkpoints:v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('other')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => { request.result.close(); resolve() }
  })
  const world = await open({ seed: undefined })
  assert.equal(world.persistence, 'memory')
  assert.equal(world.seed, original.seed)
  assert.equal((await engine.openSeed('fish')).seed, original.seed)
})

test('persistent first visits establish one epoch per seed even with multiple tabs', async t => {
  setup(t)
  const personal = { seed: undefined, epoch: undefined, backstory: 500 }
  const start = Date.now()
  const [a,b] = await Promise.all([open(personal), open(personal)])
  assert.equal(a.persistence, 'indexeddb')
  assert.equal(a.seed, b.seed)
  assert.equal(a.epoch, b.epoch)
  assert.ok(a.epoch >= start - 500 && a.epoch <= Date.now() - 500)
  const handle = await engine.openSeed('fish')
  assert.equal(handle.seed, a.seed)
  await handle.clear()
  assert.notEqual((await open(personal)).seed, a.seed)
})

test('a late write from an older tab cannot replace newer checkpoints', async t => {
  setup(t)
  const a = await open(), b = await open()
  const snapshot = a.at(10000)
  assert.equal(await a.flush(), true)
  b.at(300)
  await b.flush()
  const c = await open({ maxSteps: 5 })
  assert.deepEqual(c.at(10000), snapshot)
  assert.deepEqual(c.at(305), b.at(305))
  assert.deepEqual(c.at(10020), a.at(10020))
  assert.deepEqual(c.events(10001, 10101), a.events(10001, 10101))
  await c.flush()
})

test('flush persists an exact bundled checkpoint for subsequent visits without the bundle', async t => {
  setup(t)
  const builder = engine.createWorld(options)
  const frame = builder.at(10000)
  const first = await open({ checkpoint: builder.save(), maxSteps: 2 })
  assert.deepEqual(first.at(frame.time), frame)
  assert.equal(await first.flush(), true)
  const second = await open({ maxSteps: 2 })
  assert.deepEqual(second.at(frame.time), frame)
})

test('old cache entries are evicted and revisions and changed initial state do not mix', async t => {
  setup(t)
  const a = await open()
  for (const t of [500, 900, 1000, 2000]) a.at(t)
  await a.flush()
  const b = await open({ maxSteps: 3 })
  assert.throws(() => b.at(500), /maxSteps/)
  assert.equal(b.at(910).state.eggs, 10)
  for (const change of [{ seed: 'other' }, { epoch: 20 }, { initial: { eggs: 200 } },
    { checkpoints: { ...options.checkpoints, revision: 'v2' } }]) {
    const c = await open({ ...change, maxSteps: 3 })
    assert.throws(() => c.at(2000), /maxSteps/)
  }
})

test('broken persistence falls back to a playable world with memory checkpoints', async t => {
  setup(t)
  t.mock.method(IDBObjectStore.prototype, 'put', () => { throw Error('storage full') })
  const w = await open()
  w.at(1020)
  assert.equal(await w.flush(), false)
  assert.equal(w.persistence, 'memory')
  assert.deepEqual(w.at(1100), engine.createWorld(options).at(1100))
  Object.defineProperty(window, 'indexedDB', { get() { throw Error('denied') } })
  const fallback = await open()
  assert.equal(fallback.persistence, 'memory')
  assert.deepEqual(fallback.at(1500), engine.createWorld(options).at(1500))
})

test('damaged records are skipped and replaced on a subsequent successful read', async t => {
  setup(t)
  const a = await open()
  const broken = a.save.bind(a)
  a.at(300)
  await a.flush()
  const point = { ...broken(), data: 'garbage' }
  await a.flush()
  const put = IDBObjectStore.prototype.put
  const mock = t.mock.method(IDBObjectStore.prototype, 'put', function (_, key) {
    return put.call(this, [point], key)
  })
  a.at(1500)
  await a.flush()
  mock.mock.restore()
  const w = await open()
  const clean = engine.createWorld(options).at(1620)
  assert.deepEqual(w.at(1620), clean)
  assert.equal(await w.flush(), true)
  assert.deepEqual((await open({ maxSteps: 1 })).at(1620), clean)
})

test('daily history checkpoints survive competing writers and respect scene, revision and target date', async t => {
  setup(t)
  const spec = { seed: 'red', key: 'tower', revision: '1', keep: 4, initial: () => ({ n: 0 }),
    step: state => ++state.n }
  const a = engine.createHistory(spec), b = engine.createHistory(spec)
  assert.equal(await a.flush(), false)
  assert.equal(await a.load(), false)
  a.at(500)
  b.at(30)
  assert.equal(await a.flush(), true)
  assert.equal(await b.flush(), false)
  const c = engine.createHistory({ ...spec, maxSteps: 2 })
  assert.equal(await c.load(499), false)
  assert.equal(await c.load(500), true)
  assert.equal(c.at(502), 503)
  assert.equal(await c.load(), false)
  assert.equal(await engine.createHistory({ ...spec, revision: '2' }).load(), false)
  assert.equal(await engine.createHistory({ ...spec, seed: 'blue' }).load(), false)
  Object.defineProperty(window, 'indexedDB', { get() { throw Error('denied') } })
  assert.equal(await c.flush(), false)
  assert.equal(c.at(503), 504)
})
