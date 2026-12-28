import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR, MINUTE } from '../src/index.js'

const base = { seed: 'Lowland', epoch: 0 }

test('an overnight event has half-open boundaries, progress and lasting consequences', () => {
  const world = createWorld({
    ...base, initial: { visits: 0, left: false },
    rules: {
      visitor: {
        at: 23 * HOUR, duration: 2 * HOUR,
        start({ state }) { state.visits++ },
        end({ state }) { state.left = true }
      }
    }
  })
  assert.equal(world.at(23 * HOUR - 1).state.visits, 0)
  assert.equal(world.at(23 * HOUR).active[0].progress, 0)
  const midnight = world.at(DAY)
  assert.equal(midnight.active[0].progress, 0.5)
  assert.equal(midnight.active[0].type, 'visitor')
  assert.deepEqual(midnight.state, { visits: 1, left: false })
  const after = world.at(25 * HOUR)
  assert.deepEqual(after.state, { visits: 1, left: true })
  assert.deepEqual(after.active, [])
  assert.deepEqual(world.at(DAY), midnight)
})

test('follow-ups carry their own data across days without leaking the future', () => {
  const world = createWorld({
    ...base, initial: { crop: [] },
    rules: {
      sow: {
        at: HOUR, when: ({ day }) => day === 0,
        start({ after }) { after('harvest', 3 * DAY, { bed: 7 }) }
      },
      harvest: {
        duration: HOUR,
        start({ state, event }) { state.crop.push(event.data.bed) }
      }
    }
  })
  const t = 3 * DAY + HOUR
  assert.deepEqual(world.at(t - 1).state.crop, [])
  assert.deepEqual(world.at(t).state.crop, [7])
  assert.equal(world.at(t).active[0].data.bed, 7)
  assert.deepEqual(world.at(t + 20 * DAY).state.crop, [7])
  assert.deepEqual(world.at(0).state.crop, [])
})

test('an event ending on the boundary frees a slot before new conditions run', () => {
  const world = createWorld({
    ...base, initial: { order: [] },
    rules: {
      first: {
        at: 0, duration: DAY, when: ({ day }) => day === 0,
        end({ state }) { state.order.push('end') }
      },
      second: {
        at: 0, duration: HOUR, when: ({ active }) => active.length === 0,
        start({ state }) { state.order.push('start') }
      }
    }
  })
  assert.deepEqual(world.at(0).active.map(e => e.type), ['first'])
  assert.deepEqual(world.at(DAY).state.order, ['end', 'start'])
  assert.deepEqual(world.at(DAY).active.map(e => e.type), ['second'])
})

test('instant events appear only in the half-open log, and run once per visit time', () => {
  const world = createWorld({
    ...base, initial: { bells: 0 },
    rules: { ring: { at: 0, start({ state }) { state.bells++ } } }
  })
  assert.equal(world.at(0).state.bells, 1)
  assert.equal(world.at(0).state.bells, 1)
  assert.deepEqual(world.at(0).active, [])
  assert.deepEqual(world.events(DAY, 3 * DAY).map(e => e.start), [DAY, 2 * DAY])
  assert.equal(world.at(1).state.bells, 1)
  assert.deepEqual(world.events(0, 0), [])
})

test('plan can populate a day with overlapping occurrences of the same kind', () => {
  const world = createWorld({
    ...base, rules: { pass: { duration: 20 * MINUTE } },
    plan({ after }) {
      after('pass', 0, { id: 1 })
      after('pass', 0, { id: 2 })
      after('pass', 5 * MINUTE, { id: 3 })
    }
  })
  const { active } = world.at(10 * MINUTE)
  assert.deepEqual(active.map(e => e.progress), [0.5, 0.5, 0.25])
  assert.equal(new Set(active.map(e => e.id)).size, 3)
  active[0].data.id = 99
  assert.equal(world.at(MINUTE * 11).active[0].data.id, 1)
  assert.deepEqual(world.at(20 * MINUTE).active.map(e => e.data.id), [3])
})

test('each rule has its own probability and minimum spacing between starts', () => {
  const world = createWorld({
    ...base, rules: {
      rare: { at: 0, cooldown: 2 * DAY, chance: 1 },
      absent: { at: 0, chance: 0 }
    }
  })
  assert.deepEqual(world.events(0, 6 * DAY).map(e => [e.type, e.start / DAY]),
    [['rare', 0], ['rare', 2], ['rare', 4]])
})

const gust = {
  at: [HOUR, 2 * HOUR], duration: [MINUTE, HOUR], chance: 0.55,
  data: ({ random }) => ({ speed: random('speed') }),
  start({ state, event }) { state.total += event.data.speed }
}
function valley(seed, extra = {}) {
  return createWorld({ ...base, seed, initial: { total: 0 }, rules: { ...extra, gust } })
}

test('adding an independent rule does not reroll other occurrences', () => {
  const events = valley('A').events(0, 60 * DAY)
  const withBirds = valley('A', { birds: { at: 0 } }).events(0, 60 * DAY)
  assert.ok(events.length > 0 && events.length < 60)
  assert.deepEqual(events, withBirds.filter(e => e.type === 'gust'))
  assert.notDeepEqual(events, valley('B').events(0, 60 * DAY))
  for (const e of events) {
    assert.ok(e.start % DAY >= HOUR && e.start % DAY <= 2 * HOUR)
    assert.ok(e.end - e.start >= MINUTE && e.end - e.start <= HOUR)
  }
})

test('two interleaved worlds, a fresh arrival and a rewind agree', () => {
  const a = valley('A'), b = valley('B')
  for (let i = 0; i < 100; i++) {
    a.at(i * DAY)
    b.at(i * DAY + 2 * HOUR)
  }
  for (const t of [101 * DAY, 4 * DAY, 64 * DAY, 64 * DAY]) {
    assert.deepEqual(a.at(t), valley('A').at(t))
    assert.deepEqual(b.at(t), valley('B').at(t))
  }
  assert.notEqual(a.at(100 * DAY).state.total, b.at(100 * DAY).state.total)
})

test('a scheduled candidate can be screened by its own payload when it arrives', () => {
  const world = createWorld({
    ...base, initial: { destination: 'north' },
    plan({ after }) {
      after('arrival', MINUTE, { destination: 'south' })
      after('arrival', MINUTE, { destination: 'north' })
    },
    rules: {
      arrival: {
        duration: HOUR,
        when: ({ state, data }) => state.destination === data?.destination
      }
    }
  })
  assert.deepEqual(world.at(MINUTE).active.map(e => e.data.destination), ['north'])
})

test('events ending simultaneously are all absent from end callbacks', () => {
  const world = createWorld({
    ...base, initial: { counts: [] },
    plan({ after }) { after('pass', 0); after('pass', 0) },
    rules: {
      pass: { duration: HOUR, end({ state, active }) { state.counts.push(active.length) } }
    }
  })
  assert.deepEqual(world.at(HOUR).state.counts, [0, 0])
})

test('individual occurrences can have their own duration, including an instantaneous override', () => {
  const world = createWorld({
    ...base, initial: { finished: [] },
    rules: { visit: { duration: 5, end({ state, event }) { state.finished.push(event.data) } } },
    plan({ after }) {
      after('visit', 1, 'short', 2)
      after('visit', 2, 'instant', 0)
      after('visit', 3, 'normal')
      after('visit', 3, 'overnight', DAY)
    }
  })
  assert.deepEqual(world.events(0, DAY).map(e => e.end), [3, 2, 8, DAY + 3])
  assert.deepEqual(world.at(3).state.finished, ['short'])
  assert.deepEqual(world.at(4).active.map(e => e.data), ['normal', 'overnight'])
  assert.deepEqual(world.at(DAY).active.map(e => e.data), ['overnight'])
})

test('occurrence durations must be nonnegative integer milliseconds', () => {
  for (const duration of [-1, 1.25, NaN, Infinity, null]) {
    const world = createWorld({
      ...base, rules: { a: {} },
      plan({after}) { after('a', 0, null, duration) }
    })
    assert.throws(() => world.at(0), /duration/)
  }
})
