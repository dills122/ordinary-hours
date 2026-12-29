import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const DAY = 6
const who = fc.constantFrom(0, '0', 'Ada', 'Bea')
const slot = fc.record({ at: fc.nat(DAY - 1), who, open: fc.boolean(), duration: fc.nat(7) })
const query = fc.record({ time: fc.nat(24), within: fc.nat(12), who, minimum: fc.nat(4) })

// Scan every tick in scheduling order, including earlier visits that set
// cooldowns. No engine log or forecast supplies the expected answer.
function scan(slots, every, until) {
  const visits = []
  for (let t = 0; t <= until; t++) {
    for (const [ticket, { at, who, open, duration }] of slots.entries()) {
      if (at !== t % DAY || !open) continue
      if (visits.some(v => v.data.who === who && t - v.start < every)) continue
      visits.push({ type: 'visit', id: 'key/' + JSON.stringify([t, 'visit', ticket]),
        start: t, end: t + duration, data: { ticket, who, open } })
    }
  }
  return visits
}

test('filtered forecasts agree with a tick scan across time jumps, rewinds and JSON restores', () => {
  check(fc.property(names, fc.array(slot, { minLength: 1, maxLength: 8 }), fc.integer({ min: 1, max: 9 }),
    fc.array(query, { minLength: 2, maxLength: 7 }), (seed, slots, every, queries) => {
      const make = () => createWorld({
        seed, epoch: 0, dayLength: DAY, checkpoints: { key: 'street', revision: '1' },
        plan({ after }) {
          slots.forEach(({ at, who, open, duration }, ticket) => after('visit', at, { ticket, who, open }, duration))
        },
        rules: { visit: {
          occurrenceKey: ({ data }) => data.ticket,
          cooldown: { every, by: ({ data }) => data.who },
          when: ({ data }) => data.open
        } }
      })
      const visits = scan(slots, every, Math.max(...queries.map(q => q.time + q.within)))
      let w = make()
      for (const { time, within, who, minimum } of queries) {
        w.at(time)
        const point = w.save()
        const expected = visits.find(v => time < v.start && v.start <= time + within &&
          v.data.who === who && v.end - v.start >= minimum)
        const where = e => e.data.who === who && e.end - e.start >= minimum
        assert.deepEqual(w.next('visit', { within, where }), expected ?? null)
        assert.deepEqual(w.save(), point)
        w = make()
        assert.equal(w.restore(JSON.parse(JSON.stringify(point))), true)
      }
    }))
})

test('a filtered handoff predicts the same stay as uninterrupted playback after an early finish', () => {
  check(fc.property(names, fc.integer({ min: 1, max: 8 }), fc.nat(3), fc.boolean(),
    (seed, arrival, ahead, interrupt) => {
      const options = {
        seed, epoch: 0, initial: { waiting: 0 }, checkpoints: { key: 'line', revision: '1' },
        plan({ after }) {
          after('walk', 0, 'Bea', arrival + 1)
          for (let i = 0; i < ahead; i++) after('visit', arrival, i)
        },
        rules: {
          walk: { end({ event, handoff }) { handoff('visit', event.data) } },
          arrive: { start({ end, active }) { end(active[0].id) } },
          visit: {
            duration: ({ read, pick }) => read('waiting') + pick('stay', [2, 3]),
            start({ state }) { state.waiting++ }
          }
        }
      }
      const world = createWorld(options)
      if (interrupt) world.record('arrive', null, arrival)
      world.at(0)
      const point = world.save()
      const target = interrupt ? arrival : arrival + 1
      const where = event => event.data === 'Bea'
      assert.equal(world.next('visit', { within: target - 1, where }), null)
      const visit = world.next('visit', { within: target, where })
      assert.equal(visit.start, target)
      assert.ok([ahead + 2, ahead + 3].includes(visit.end - visit.start))
      assert.deepEqual(world.save(), point)
      const fresh = createWorld({ ...options, deeds: world.deeds })
      const restored = createWorld({ ...options, checkpoint: JSON.parse(JSON.stringify(point)) })
      for (const w of [fresh, restored]) {
        assert.deepEqual(w.at(target).active.find(where), { ...visit, progress: 0 })
        assert.equal(w.at(visit.end).active.some(where), false)
      }
    }))
})
