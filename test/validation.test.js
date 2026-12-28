import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR } from '../src/index.js'

const options = { seed: 'Test', epoch: 0 }

test('invalid windows, negative cooldowns and invalid probabilities fail before playback', () => {
  for (const rule of [
    { at: DAY }, { at: -1 }, { at: [5, 3] }, { at: [0] }, { at: null },
    { duration: [0, NaN] }, { duration: -1 }, { chance: 1.01 }, { chance: NaN },
    { cooldown: -100 }, { at: 0, start: 'abc' }
  ]) {
    assert.throws(() => createWorld({ ...options, rules: { tide: rule } }), /tide/)
  }
})

test('an invalid follow-up cannot silently disappear on retry', () => {
  const world = createWorld({
    ...options, rules: { day: { at: 0, start({ after }) { after('typo', HOUR) } } }
  })
  for (let i = 0; i < 2; i++) assert.throws(() => world.at(0), /typo/)
})

test('zero-delay loops from event hooks are rejected', () => {
  const world = createWorld({
    ...options, rules: { a: { at: 0, start({ after }) { after('a', 0) } } }
  })
  assert.throws(() => world.at(0), /delay/)
})

test('invalid query bounds never move the live clock', () => {
  const world = createWorld(options)
  assert.throws(() => world.events(2, 1), RangeError)
  assert.throws(() => world.events(-1, 1000), RangeError)
  assert.throws(() => world.at(1.5), RangeError)
  assert.equal(world.at(0).time, 0)
})

test('a chain cannot schedule an event outside the safe time range', () => {
  const world = createWorld({
    ...options, epoch: Number.MAX_SAFE_INTEGER - 5,
    rules: { a: { at: 0, duration: 10 } }
  })
  assert.throws(() => world.at(Number.MAX_SAFE_INTEGER), RangeError)
})

test('invalid times never trigger coercion in a migration boundary check', () => {
  const cfg = { seed: 's', epoch: 0, checkpoints: { key: 'town', revision: '1' } }
  const original = createWorld(cfg)
  original.at(5)
  const updated = createWorld({ ...cfg, checkpoints: { key: 'town', revision: '2' } })
  updated.migrate(original.save(), { from: '1' })
  for (const game of [original, updated]) {
    const point = game.save()
    for (const value of [{ toString: 0 }, Symbol(), { valueOf() { throw Error('unexpected coercion') } }]) {
      assert.throws(() => game.at(value), RangeError)
      assert.throws(() => game.events(value, 10), RangeError)
    }
    assert.deepEqual(game.save(), point)
  }
})

test('a runaway recurrence fails with guidance instead of hanging the renderer', () => {
  const world = createWorld({
    ...options, maxSteps: 10,
    rules: { pulse: { at: 0, start({ after }) { after('pulse', 1) } } }
  })
  assert.throws(() => world.at(50), /maxSteps/)
  assert.equal(world.events(0, 2).length, 2)
})

test('changing read-only callback inputs cannot rewrite the snapshot, payload or live state', () => {
  const world = createWorld({
    ...options, initial: { trail: [] },
    rules: {
      a: {
        at: 0, duration: 100, data: () => ({ label: 'original' }),
        when({ data }) { data.label = 'accident'; return true },
        start({ state, event }) { state.trail.push(event.data.label) }
      }
    },
    signals({ state, active }) {
      state.trail.length = 0
      active[0].data.label = 'editing'
      return {}
    }
  })
  assert.deepEqual(world.at(1).state.trail, ['original'])
  assert.equal(world.at(2).active[0].data.label, 'original')
  assert.equal(world.events(0, 50)[0].data.label, 'original')
})

test('async callbacks fail immediately instead of changing an already sampled world', () => {
  for (const name of ['initial', 'signals', 'plan', 'data', 'when', 'start', 'end']) {
    const rule = { at: 0, duration: 1 }
    const config = { ...options, rules: { shower: rule } }
    const target = ['initial', 'signals', 'plan'].includes(name) ? config : rule
    target[name] = async () => true
    assert.throws(() => createWorld(config).at(10), /synchronous/)
  }
  const delayed = { at: 0, start: () => Promise.resolve() }
  assert.throws(() => createWorld({ ...options, rules: { delayed } }).at(1), /synchronous/)
})

test('malformed options are rejected without running the artist’s initializer', () => {
  let initialized = false
  assert.throws(() => createWorld({
    ...options, initial() { initialized = true; return {} }, rules: { bad: { chance: 2 } }
  }), RangeError)
  assert.equal(initialized, false)
})
