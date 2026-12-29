import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { DAY } from '../src/index.js'
import { itinerary, lateSupper } from '../examples/itinerary.js'
import { check, names } from './check.js'

test('itineraries match hand-written plans and adding a neighbour preserves tied residents', () => {
  const length = fc.integer({ min: 1, max: 20 })
  check(fc.property(names, length, length, length, fc.nat(20), (seed, walk, stop, supper, beforeMidnight) => {
    const at = DAY - walk - Math.min(stop, beforeMidnight), meal = at + walk + stop
    const steps = [
      { type: 'walk', duration: walk }, { type: 'stop', duration: stop }, { type: 'supper', duration: supper }
    ]
    const make = people => lateSupper(seed, itinerary(people.map(who => ({ who, at, steps }))))
    const manual = lateSupper(seed, ({ after, day }) => {
      for (const who of ['Ada', 'Bea']) {
        const data = { who, planDay: day }
        after('walk', at, data, walk)
        after('stop', at + walk, data, stop)
        after('supper', meal, data, supper)
      }
    })
    const original = ['Ada', 'Bea']
    const w = make(original), restored = make(original), edited = make(['Cal', ...original])
    assert.deepEqual(w.at(at), manual.at(at))
    assert.ok(restored.restore(JSON.parse(JSON.stringify(w.save()))))
    for (const time of [at + walk, DAY, meal, meal + supper, DAY + meal, at - 1, meal]) {
      const expected = manual.at(time)
      assert.deepEqual(w.at(time), expected)
      assert.deepEqual(restored.at(time), expected)
      const extra = edited.at(time)
      assert.deepEqual(extra.active.filter(e => e.data.who !== 'Cal'), expected.active)
      assert.deepEqual(extra.state.plates.filter(p => p.who !== 'Cal'), expected.state.plates)
    }
    const end = DAY + meal + supper
    assert.deepEqual(restored.events(0, end), manual.events(0, end))
    assert.deepEqual(edited.events(0, end).filter(e => e.data.who !== 'Cal'), manual.events(0, end))
  }))
})
