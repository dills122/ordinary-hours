import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, HOUR, DAY } from '../src/index.js'

const epoch = Date.UTC(2026, 0, 1, 5)
const options = { seed: 'Airfield', epoch }

test('a day can start at 05:00 UTC and a slower cycle can span two days', () => {
  const world = createWorld({ ...options, signals: ({ phase }) => ({ cycle: phase(2 * DAY) }) })
  const now = world.at(Date.UTC(2026, 0, 2, 11))
  assert.equal(now.day, 1)
  assert.equal(now.dayProgress, 0.25)
  assert.equal(now.signals.cycle, 0.625)
  assert.equal(world.at(epoch + DAY - 1).day, 0)
  assert.equal(world.at(epoch + DAY).dayProgress, 0)
})

test('a fictional day can be shorter than 24 hours', () => {
  const world = createWorld({ ...options, dayLength: 1000 })
  assert.equal(world.at(epoch + 3500).day, 3)
  assert.equal(world.at(epoch + 3500).dayProgress, 0.5)
})

test('initial generation is keyed by world seed and independent of draw order', () => {
  function initial({ random, pick }) {
    return { height: random('height'), type: pick('type', ['blue', 'red']) }
  }
  const a = createWorld({ ...options, initial })
  const b = createWorld({ ...options, initial: ctx => { ctx.random('extra'); return initial(ctx) } })
  const c = createWorld({ ...options, seed: 'Other', initial })
  const state = a.at(epoch).state
  assert.ok(state.height >= 0 && state.height < 1)
  assert.ok(['blue', 'red'].includes(state.type))
  assert.deepEqual(state, b.at(epoch + DAY).state)
  assert.notEqual(state.height, c.at(epoch).state.height)
})

test('a slow signal interpolates smoothly and survives a jump in either direction', () => {
  const world = createWorld({ ...options, signals: ({ drift }) => ({ fog: drift('fog', HOUR) }) })
  const fog = offset => world.at(epoch + offset).signals.fog
  const a = fog(0), b = fog(HOUR)
  assert.notEqual(a, b)
  assert.ok(Math.abs(fog(HOUR / 2) - (a + b) / 2) < 1e-10)
  assert.ok(Math.abs(fog(HOUR - 1) - fog(HOUR + 1)) < 1e-9)
  assert.equal(fog(0), a)
})

test('viewers cannot change world history through snapshots or signals', () => {
  const initial = { sites: [{ count: 1 }] }
  const world = createWorld({ ...options, initial, signals: ({ state }) => ({ sites: state.sites }) })
  const snapshot = world.at(epoch)
  snapshot.state.sites[0].count = 90
  snapshot.signals.sites.pop()
  assert.deepEqual(world.at(epoch).state, { sites: [{ count: 1 }] })
  assert.equal(initial.sites.length, 1)
})

test('invalid clocks and visits before the epoch fail explicitly', () => {
  assert.throws(() => createWorld({ ...options, dayLength: 0 }), /dayLength/)
  assert.throws(() => createWorld(options).at(epoch - 1), /epoch/)
  assert.throws(() => createWorld(options).at(NaN), /time/)
})

test('an empty choice set fails before a broken entity can enter the world', () => {
  assert.throws(() => createWorld({ ...options, initial: ({ pick }) => ({ id: pick('id', []) }) }), RangeError)
})
