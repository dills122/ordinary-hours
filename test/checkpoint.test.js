import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/index.js'

const checkpoints = { key: 'port', revision: 'v1' }
const base = {
  seed: 'test', epoch: 0, dayLength: 10, checkpoints,
  initial: { visits: 0, sent: [] },
  plan({ after }) {
    after('boat', 0, 'early', 16)
    after('boat', 0, 'late', 10)
    after('pilot', 4)
  },
  rules: {
    boat: {
      start({ state }) { state.visits++ },
      end({ after, event }) { after('mail', 5, event.data) }
    },
    pilot: { cooldown: 21, duration: [1, 28], data: ({ random }) => random('scale') },
    mail: { start({ state, event }) { state.sent.push(event.data) } }
  },
  signals: ({ drift }) => ({ tide: drift('port', 50) })
}

function saved(time, options = base) {
  const w = createWorld(options)
  w.at(time)
  return JSON.parse(JSON.stringify(w.save()))
}

test('portable resume restores active order, future work, IDs, cooldowns and exact boundaries', () => {
  const a = createWorld(base), checkpoint = saved(100)
  const b = createWorld({ ...base, checkpoint, maxSteps: 40 })
  for (const t of [100, 104, 105, 110, 116, 120, 0, 111, 102, 101]) {
    assert.deepEqual(b.at(t), a.at(t))
  }
  assert.deepEqual(b.events(101, 115), a.events(101, 115))
  assert.deepEqual(b.at(101), a.at(101))
  assert.throws(() => createWorld({ ...base, maxSteps: 40 }).at(101), /maxSteps/)
})

test('logs use a strictly earlier checkpoint to include starts exactly at from', () => {
  const a = createWorld(base)
  const b = createWorld({ ...base, maxSteps: 30, checkpoint: saved(95) })
  assert.equal(b.restore(saved(100)), true)
  assert.deepEqual(b.events(100, 111), a.events(100, 111))
  assert.deepEqual(b.events(0, 10), a.events(0, 10))
  assert.deepEqual(b.events(100, 100), [])
  assert.deepEqual(b.at(102), a.at(102))
})

test('invalid, damaged and incompatible checkpoints are ignored without mutating caller data', () => {
  const cp = saved(100)
  const a = createWorld(base)
  for (const entry of [null, {}, { ...cp, time: 99 }, { ...cp, data: 'broken' }, { ...cp, checksum: -1 }]) {
    assert.equal(a.restore(entry), false)
  }
  for (const change of [
    { initial: { visits: 1, sent: [] } }, { epoch: 1 }, { dayLength: 15 }, { seed: 'other' },
    { checkpoints: { ...checkpoints, key: 'other' } }, { checkpoints: { ...checkpoints, revision: 'v2' } },
    { rules: { ...base.rules, extra: {} } }
  ]) {
    const w = createWorld({ ...base, ...change, checkpoint: cp })
    assert.equal(w.restore(cp), false)
    assert.deepEqual(w.at(112), createWorld({ ...base, ...change }).at(112))
  }
  assert.equal(a.restore(cp), true)
  cp.data = 'broken'
  assert.deepEqual(a.at(103), createWorld(base).at(103))
})

test('saving requires explicit identity and a successful sample, no partial saves', () => {
  assert.throws(() => createWorld({ ...base, checkpoints: undefined }).save(), /checkpoints/)
  assert.throws(() => createWorld({ ...base, checkpoints: { key: 'x' } }), /revision/)
  const w = createWorld({ ...base, maxSteps: 5 })
  assert.throws(() => w.save(), /successful/)
  w.at(0)
  assert.equal(w.save().time, 0)
  assert.throws(() => w.at(999), /maxSteps/)
  assert.throws(() => w.save(), /successful/)
  assert.deepEqual(w.at(1), createWorld(base).at(1))
})

test('nonportable data is rejected for checkpoints and still works in legacy mode', () => {
  const options = { seed: 'a', epoch: 0, initial: { set: new Set([1]) } }
  assert.deepEqual(createWorld(options).at(5).state, options.initial)
  assert.throws(() => createWorld({ ...options, checkpoints }), /JSON/)
  assert.throws(() => createWorld({ ...options, checkpoints, initial: { v: -0 } }), /JSON/)
  const sparse = Object.assign(Array(1), { lost: 'value' })
  assert.throws(() => createWorld({ ...options, checkpoints, initial: { sparse } }), /JSON/)
  for (const value of [sparse, new Map(), { count: NaN }, [undefined]]) {
    const w = createWorld({ epoch: 0, checkpoints, plan({ after }) { after('a', 10, value) }, rules: { a: {} } })
    w.at(1)
    assert.throws(() => w.save(), /JSON/)
  }
})

test('the default API retains a completed advance even if a signal throws', () => {
  const w = createWorld({ seed: 'a', epoch: 0, dayLength: 10, maxSteps: 1, plan() {},
    signals({ time }) { if (time === 10) throw new Error('signal') } })
  w.at(0)
  assert.throws(() => w.at(10), /signal/)
  assert.equal(w.at(20).day, 2)
})

test('a failed async sample cannot replace a valid live checkpoint', async () => {
  const w = createWorld({ ...base, signals({ time }) { if (time === 40) throw new Error('signal') } })
  w.at(0)
  await assert.rejects(w.atAsync(40, { batchSize: 3 }), /signal/)
  assert.equal(w.save().time, 0)
  await assert.rejects(w.atAsync(40, { batchSize: 0 }), /positive/)
  await assert.rejects(w.eventsAsync(0, 10, { budget: Infinity }), /positive/)
  assert.equal(w.save().time, 0)
})

test('worlds with no events survive a JSON round trip', () => {
  const options = { epoch: -10, seed: 'empty', checkpoints }
  const checkpoint = saved(20, options)
  const w = createWorld(options)
  assert.equal(w.restore(checkpoint), true)
  assert.deepEqual(w.at(500), createWorld(options).at(500))
})

test('async catch-up and history yield, report progress and preserve the synchronous guard', async () => {
  const w = createWorld({ ...base, maxSteps: 15 })
  const reference = createWorld(base)
  const progress = []
  const settings = { budget: 500, batchSize: 12, onProgress: x => progress.push(x.steps) }
  assert.throws(() => w.at(110), /maxSteps/)
  assert.deepEqual(await w.atAsync(110, settings), reference.at(110))
  assert.ok(progress.length > 1 && progress.every((v, i) => i === 0 || v > progress[i-1]))
  assert.deepEqual(await w.eventsAsync(10, 100, settings), reference.events(10, 100))
  assert.deepEqual(w.at(110), reference.at(110))
  const cp = w.save()
  assert.deepEqual(await w.atAsync(0), reference.at(0))
  assert.deepEqual(await w.atAsync(111), reference.at(111))
  assert.deepEqual(await w.eventsAsync(111, 118), reference.events(111, 118))
  assert.equal(cp.time, 110)
})

test('cancellation and step limits never publish intermediate states including same-time work', async () => {
  const w = createWorld({ ...base, maxSteps: 10 })
  w.at(0)
  const c = new AbortController()
  await assert.rejects(w.atAsync(900, { batchSize: 1, signal: c.signal,
    onProgress: () => c.abort() }), { name: 'AbortError' })
  assert.equal(w.save().time, 0)
  await assert.rejects(w.atAsync(900, { budget: 11, batchSize: 6 }), /budget/)
  await assert.rejects(w.atAsync(900, { batchSize: 2 }), /budget/)
  assert.equal(w.save().time, 0)
  const loop = createWorld({ seed: 'a', epoch: 0, checkpoints, maxSteps: 10,
    rules: { a: { at: 0, start({ after }) { after('a', 1) } } } })
  loop.at(1)
  const clone = createWorld({ seed: 'a', epoch: 0, checkpoints, maxSteps: 10, checkpoint: loop.save(),
    rules: { a: { at: 0, start({ after }) { after('a', 1) } } } })
  assert.throws(() => clone.at(100), /maxSteps/)
  await assert.rejects(clone.atAsync(100, { budget: 20 }), /budget/)
})

test('a yield in the middle of a tie preserves event IDs and the last completed sample', async () => {
  const options = { ...base, maxSteps: 2 }
  const reference = createWorld(base)
  const w = createWorld(options)
  await w.atAsync(1, { budget: 10 })
  const steps = []
  const frame = await w.atAsync(32, {
    budget: 100, batchSize: 1,
    onProgress({ steps: n }) {
      steps.push(n)
      assert.equal(w.save().time, 1)
    }
  })
  assert.deepEqual(frame, reference.at(32))
  assert.ok(steps.length > 10)
  assert.equal(w.save().time, 32)
  const log = await w.eventsAsync(10, 33, { budget: 100, batchSize: 1 })
  assert.deepEqual(log, reference.events(10, 33))
  assert.equal(w.save().time, 32)
})

test('a published alpha.2 checkpoint keeps its live event on upgrade', () => {
  const options = { epoch: 0, seed: 'alpha2', checkpoints: { key: 'parity', revision: '1' },
    dayLength: 10, rules: { bird: { at: 2, duration: 6 } } }
  // Written by v0.3.0-alpha.2 from this exact definition at time 104.
  const point = {
    time: 104, checksum: 0.42184840491972864,
    identity: '[1,"0.3.0-alpha.2","parity","1","alpha2",0,10,{},false,[["bird",2,6,0,1,false,false,false,false]]]',
    data: '{"state":{},"active":["102/0/bird"],"lastStart":[["bird",102]],"queue":[{"time":108,"finish":{"id":"102/0/bird","type":"bird","start":102,"end":108,"data":null}}],"nextDay":110}'
  }
  const upgraded = createWorld({ ...options, maxSteps: 3 })
  assert.ok(upgraded.restore(point))
  assert.deepEqual(upgraded.at(105), createWorld(options).at(105))
  assert.deepEqual(upgraded.at(115), createWorld(options).at(115))
})
