import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/index.js'

const base = { seed: 'Diner', epoch: 0, checkpoints: { key: 'lunch', revision: '1' } }

test('accepted visits without overrides select a duration from the queue at their actual start', () => {
  const calls = []
  const w = createWorld({
    ...base, initial: { kitchen: { queue: 0 }, served: [], left: [] },
    plan({ after }) {
      after('rush', 1)
      for (const who of ['closed', 'Ada', 'Bea', 'pickup']) after('visit', 2, { who })
      after('visit', 2, { who: 'Cal' }, 0)
      after('visit', 2, { who: 'Don' }, 8)
    },
    rules: {
      rush: { start({ state }) { state.kitchen.queue = 3 } },
      visit: {
        when({ state, data }) {
          const open = data.who !== 'closed'
          state.kitchen.queue = 99
          data.who = 'edited'
          return open
        },
        duration({ state, data, read, active }) {
          calls.push([data.who, state.kitchen.queue, active.length])
          const instant = data.who === 'pickup'
          data.who = 'edited'
          if (active.length) active[0].data.who = 'edited'
          state.kitchen.queue = 99
          read('kitchen').queue = 99
          return instant ? 0 : read('kitchen', 'queue')
        },
        start({ state, event }) {
          state.kitchen.queue++
          state.served.push([event.data.who, event.end])
        },
        end({ state, event }) { state.left.push(event.data.who) }
      }
    }
  })
  const frame = w.at(2)
  assert.deepEqual(calls, [['Ada', 3, 0], ['Bea', 4, 1], ['pickup', 5, 2]])
  assert.deepEqual(frame.state.served, [['Ada', 5], ['Bea', 6], ['pickup', 2], ['Cal', 2], ['Don', 10]])
  assert.deepEqual(frame.active.map(e => e.data.who), ['Ada', 'Bea', 'Don'])
  assert.deepEqual(w.at(10).state.left, ['Ada', 'Bea', 'Don'])
})

test('rejections and an explicit zero on a handoff bypass duration selection', () => {
  const duration = () => assert.fail('unexpected duration callback')
  const w = createWorld({
    ...base,
    plan({ after }) {
      for (const type of ['shared', 'keyed']) {
        after(type, 0, 'Ada', 0)
        after(type, 1, 'Ada')
      }
    },
    rules: {
      closed: { at: 1, chance: 0, duration },
      shared: { cooldown: 2, duration },
      keyed: { cooldown: { every: 2, by: ({ data }) => data }, duration },
      walk: { at: 0, duration: 2, end({ handoff }) { handoff('arrival', 'Ada', 0) } },
      arrival: { duration }
    }
  })
  assert.deepEqual(w.events(1, 3).map(e => [e.type, e.end]), [['arrival', 2]])
})

test('named draws agree across selectors, forecasts and traces without changing the live world', () => {
  const w = createWorld({ ...base, rules: { visit: {
    at: 2,
    data: ({ random, pick }) => ({ coin: random('coin'), stay: pick('stay', [2, 5, 7]) }),
    duration({ random, pick, data }) {
      assert.equal(random('coin'), data.coin)
      assert.equal(pick('stay', [2, 5, 7]), data.stay)
      return data.stay
    }
  } } })
  w.at(0)
  const saved = w.save()
  const next = w.next('visit', { within: 2 })
  assert.equal(next.end, 2 + next.data.stay)
  assert.deepEqual(w.trace(2, 3).active, [{ ...next, progress: 0 }])
  assert.deepEqual(w.save(), saved)
  assert.deepEqual(w.at(2).active, [{ ...next, progress: 0 }])
})

test('invalid durations fail before start and leave a previous save and input log usable', () => {
  assert.throws(() => createWorld({ ...base, rules: { visit: { duration: async () => 1 } } }), /synchronous/)
  for (const bad of [-1, 0.5, Infinity, NaN, null, undefined, '1', [1, 2], 2 ** 53,
    Number.MAX_SAFE_INTEGER, Promise.resolve(1)]) {
    let starts = 0
    const w = createWorld({ ...base, rules: { visit: {
      cooldown: 10, duration: ({ data }) => data ? 2 : bad, start() { starts++ }
    } } })
    w.at(0)
    const saved = w.save()
    assert.throws(() => w.record('visit', false, 1), bad instanceof Promise ? /synchronous/ : RangeError)
    assert.equal(starts, 0)
    assert.deepEqual(w.deeds, [])
    assert.deepEqual(w.save(), saved)
    w.record('visit', true, 1)
    assert.equal(w.at(1).active[0].end, 3)
  }
})

test('switching to a selector requires migration and keeps already scheduled finishes', () => {
  const options = (duration, revision) => ({
    ...base, checkpoints: { ...base.checkpoints, revision }, rules: { visit: { duration } },
    plan({ after }) {
      after('visit', 1)
      after('visit', 3)
      after('visit', 4, null, 6)
    }
  })
  const old = createWorld(options(10, '1'))
  old.at(2)
  const saved = old.save()
  const sameRevision = createWorld(options(() => 2, '1'))
  assert.deepEqual(sameRevision.inspectCheckpoint(saved), { ok: false, reason: 'definition' })
  const changed = options(() => 2, '2')
  const boundary = createWorld(changed).migrate(saved, { from: '1' })
  const resumed = createWorld({ ...changed, checkpoint: boundary })
  assert.deepEqual(resumed.at(4).active.map(e => e.end), [11, 5, 10])
})
