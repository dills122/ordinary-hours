import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR } from '../src/index.js'

const checkpoints = { key: 'lamps', revision: '1', keep: 1 }
const options = { seed: 'winter', epoch: 0, dayLength: 24, checkpoints,
  rules: { light: { at: 20, duration: 10 }, bell: { at: 7 } } }

test('game clock supplies exactly one default per read, including jumps and rewinds', async () => {
  let time = 2 * HOUR, calls = 0
  const w = createWorld({ epoch: -19 * HOUR, clock: () => { calls++; return time } })
  assert.equal(w.at().day, 0)
  time = 5 * HOUR
  assert.equal((await w.atAsync()).day, 1)
  time += 5 * DAY
  assert.equal(w.at().day, 6)
  assert.equal(w.at(-19 * HOUR).time, -19 * HOUR)
  assert.equal((await w.atAsync(0)).time, 0)
  time = 0
  assert.equal(w.at().time, 0)
  assert.equal(calls, 4)
})

test('bad clocks fail visibly without clamping or falling back to wall time', async () => {
  for (const clock of [true, null, 0, async () => 0]) {
    assert.throws(() => createWorld({ epoch: 0, clock }), /clock/)
  }
  for (const time of [0.5, NaN, -1, 1e20, undefined, Promise.resolve(2)]) {
    const w = createWorld({ epoch: 0, clock: () => time })
    assert.throws(() => w.at(), /time|clock/)
    await assert.rejects(w.atAsync(), /time|clock/)
    assert.equal(w.at(1).time, 1)
  }
})

test('a forecast starts strictly after the last sample and includes its upper endpoint', async () => {
  const w = createWorld(options)
  assert.throws(() => w.next('bell', { within: 4 }), /read/)
  w.at(20)
  const saved = w.save()
  assert.equal(w.next('light', { within: 23 }), null)
  assert.equal(w.next('light', { within: 24 }).start, 44)
  assert.equal(w.next('bell', { within: 11 }).start, 31)
  assert.equal(w.next('bell', { within: 0 }), null)
  assert.deepEqual(w.save(), saved)
  await w.atAsync(3)
  assert.equal(w.next('bell', { within: 4 }).start, 7)
  assert.throws(() => w.next('typo', { within: 2 }), /rule/)
  for (const within of [-1, NaN, Infinity, 0.5, undefined, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => w.next('bell', { within }), RangeError)
  }
})

test('forecast stops at first accepted event, runs end chains and detaches all data', () => {
  const w = createWorld({ epoch: 0, maxSteps: 4, initial: { n: 0 },
    rules: {
      repair: { at: 0, duration: 2, end({ state, after }) { after('visit', 1, { n: ++state.n }) } },
      visit: { start({ after }) { after('visit', 1) } }
    }
  })
  w.at(0)
  const event = w.next('visit', { within: DAY })
  assert.equal(event.start, 3)
  event.data.n = 90
  assert.deepEqual(w.next('visit', { within: DAY }).data, { n: 1 })
  assert.throws(() => w.next('repair', { within: DAY }), /maxSteps/)
  assert.equal(w.at(0).state.n, 0)
  assert.equal(w.at(3).state.n, 1)
})

test('forecast from the live cursor does not re-run a thousand days, even without saves', () => {
  let planned = 0
  const w = createWorld({ ...options, checkpoints: undefined, plan() { planned++ } })
  w.at(24000)
  assert.equal(w.next('bell', { within: 24 }).start, 24007)
  assert.equal(planned, 1001)
})

test('forecast respects insertion order and cannot publish a failed prediction', async () => {
  let calls = 0
  const world = createWorld({ ...options, initial: { n: 0 },
    clock: () => { calls++; return 0 },
    rules: {
      mark: { start({ state }) { state.n++ } },
      fail: { start() { throw Error('future error') } }
    },
    plan({ after }) {
      after('mark', 2, { name: 'first' }, 2)
      after('mark', 2, { name: 'second' })
      after('fail', 3)
    }
  })
  world.at()
  const point = world.save()
  assert.equal(world.next('mark', { within: 8 }).data.name, 'first')
  assert.throws(() => world.next('fail', { within: 8 }), /future error/)
  assert.deepEqual(world.save(), point)
  assert.equal(calls, 1)
  assert.equal((await world.atAsync(2)).state.n, 2)
})

test('forecast reads the last completed sample during a batched replay', async () => {
  const world = createWorld(options)
  world.at(0)
  const marks = []
  await world.atAsync(48, { batchSize: 2, onProgress() {
    marks.push(world.next('bell', { within: 24 }).start)
  } })
  assert.ok(marks.length > 1 && marks.every(t => t === 7))
  assert.equal(world.next('bell', { within: 24 }).start, 55)
})

test('inspectCheckpoint diagnoses refusal without installing, evicting or exposing saved state', () => {
  const a = createWorld(options)
  a.at(145)
  const point = JSON.parse(JSON.stringify(a.save()))
  const status = (changes, expected) => {
    const b = createWorld({ ...options, ...changes })
    assert.deepEqual(b.inspectCheckpoint(point), { ok: false, reason: expected })
    if (expected !== 'disabled') assert.equal(b.restore(point), false)
  }
  status({ checkpoints: undefined }, 'disabled')
  status({ checkpoints: { ...checkpoints, key: 'other' } }, 'key')
  status({ checkpoints: { ...checkpoints, revision: '2' } }, 'revision')
  status({ seed: 'summer' }, 'seed')
  status({ epoch: 1 }, 'epoch')
  status({ dayLength: 25 }, 'dayLength')
  status({ rules: {} }, 'definition')
  status({ initial: { flag: true } }, 'definition')
  const b = createWorld({ ...options, maxSteps: 2, clock: () => 146 })
  assert.deepEqual(b.inspectCheckpoint(point), { ok: true })
  assert.throws(() => b.at(), /maxSteps/)
  assert.ok(b.restore(point))
  assert.deepEqual(b.at(), a.at(146))
  const saved = b.save()
  for (const bad of [null, {}, 0, { get time() { throw Error() } }, { ...point, data: 1 }]) {
    assert.deepEqual(b.inspectCheckpoint(bad), { ok: false, reason: 'invalid' })
    assert.equal(b.restore(bad), false)
  }
  assert.deepEqual(b.inspectCheckpoint({ ...point, checksum: -1 }), { ok: false, reason: 'checksum' })
  const identity = JSON.parse(point.identity)
  identity[0]++
  assert.deepEqual(b.inspectCheckpoint({ ...point, identity: JSON.stringify(identity) }),
    { ok: false, reason: 'format' })
  assert.deepEqual(b.inspectCheckpoint({ ...point, identity: 'not JSON' }), { ok: false, reason: 'invalid' })
  assert.deepEqual(b.save(), saved)
})
