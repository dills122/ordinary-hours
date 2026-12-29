import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as alpha7 } from 'ordinary-hours-alpha7'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const checkpoints = { key: 'kitchen', revision: '1' }
const request = fc.record({
  time: fc.integer({ min: 2, max: 6 }), extra: fc.nat(3), allowed: fc.boolean(),
  override: fc.option(fc.nat(5), { nil: undefined })
})

test('start-time durations follow a count of unfinished orders through ties, restores and rewinds', () => {
  check(fc.property(fc.integer({ min: 1, max: 4 }), fc.array(request, { maxLength: 10 }),
    fc.array(fc.nat(20), { maxLength: 6 }), (rush, requests, probes) => {
      const first = { time: 2, extra: 0, allowed: true }
      const orders = [first, first, ...requests]
      const options = {
        seed: 'kitchen', epoch: 0, checkpoints, initial: { queue: 0 },
        plan({ after }) {
          orders.forEach(({ time, override, ...data }, index) => after('order', time, { index, ...data }, override))
        },
        rules: {
          rush: { at: 1, start({ state }) { state.queue = rush } },
          order: {
            when: ({ data }) => data.allowed,
            duration: ({ read, data }) => read('queue') + data.extra,
            start({ state, event }) { if (event.end > event.start) state.queue++ },
            end({ state }) { state.queue-- }
          }
        }
      }
      // Count older orders that have yet to finish instead of replaying hooks.
      const expected = []
      for (let start = 2; start <= 6; start++) {
        orders.forEach(({ time, allowed, extra, override }, index) => {
          if (time !== start || !allowed) return
          const busy = expected.filter(e => e.end > start).length
          expected.push({ index, start, end: start + (override ?? rush + busy + extra) })
        })
      }
      const world = createWorld(options)
      world.at(2)
      const restored = createWorld({ ...options, checkpoint: JSON.parse(JSON.stringify(world.save())) })
      const log = restored.events(2, 7).map(({ start, end, data }) => ({ index: data.index, start, end }))
      assert.deepEqual(log, expected)
      for (const t of [2, 7, 0, 2, ...probes]) {
        const frame = restored.at(t)
        assert.deepEqual(frame, world.at(t))
        const active = expected.filter(e => e.start <= t && t < e.end)
        assert.deepEqual(frame.active.map(e => e.data.index), active.map(e => e.index))
        assert.equal(frame.state.queue, (t >= 1 ? rush : 0) + active.length)
      }
    }))
})

test('numeric and range durations retain alpha.7 draws, ordering and checkpoint bytes', () => {
  check(fc.property(names, fc.nat(10), fc.nat(20), (seed, min, span) => {
    const options = { seed, epoch: 0, checkpoints, dayLength: 10, rules: {
      fixed: { at: 1, duration: min },
      variable: { at: 1, duration: [min, min + span], data: ({ random }) => random('order') }
    } }
    const old = alpha7(options), current = createWorld(options)
    assert.deepEqual(current.events(0, 40), old.events(0, 40))
    assert.deepEqual(current.at(11), old.at(11))
    assert.deepEqual(current.save(), old.save())
    const dynamic = createWorld({ ...options, rules: { ...options.rules, fixed: { at: 1, duration: () => min } } })
    dynamic.at(11)
    assert.equal(old.restore(dynamic.save()), false)
    assert.equal(dynamic.restore(old.save()), false)
  }))
})
