import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, MINUTE } from '../src/index.js'
import { itinerary, lateSupper } from '../examples/itinerary.js'

const walk = DAY - 15 * MINUTE, stop = DAY - 5 * MINUTE, supper = DAY + 5 * MINUTE
const activities = (world, time) => world.at(time).active.map(e => [e.data.who, e.type, e.data.planDay])
const both = (type, day) => [['Ada', type, day], ['Bea', type, day]]

test('tied residents change activity on the exact tick and keep the evening that planned them', () => {
  const w = lateSupper('Juniper')
  assert.deepEqual(activities(w, walk - 1), [])
  assert.deepEqual(activities(w, walk), both('walk', 0))
  assert.deepEqual(activities(w, stop - 1), both('walk', 0))
  assert.deepEqual(activities(w, stop), both('stop', 0))
  const midnight = w.at(DAY)
  assert.equal(midnight.day, 1)
  assert.deepEqual(midnight.active.map(e => e.progress), [0.5, 0.5])
  assert.deepEqual(activities(w, supper - 1), both('stop', 0))
  assert.deepEqual(activities(w, supper), both('supper', 0))
  assert.deepEqual(w.at(supper).state.plates.map(p => p.dish), ['pie', 'stew'])
  assert.deepEqual(activities(w, supper + 20 * MINUTE), [])
  assert.deepEqual(w.at(supper + 20 * MINUTE).state.plates, [])
  assert.deepEqual(activities(w, walk + DAY), both('walk', 1))
  assert.deepEqual(w.at(DAY), midnight)
})

test('a closed stop or an early departure leaves the supper reservation in place', () => {
  const w = lateSupper('Juniper')
  const ada = w.at(stop).active[0]
  w.record('leave', ada.id, stop + 1)
  assert.deepEqual(activities(w, stop + 1), [['Bea', 'stop', 0]])
  assert.deepEqual(activities(w, supper), both('supper', 0))
  assert.deepEqual(w.trace(stop + DAY, stop + DAY + 1).entries.map(e => e.outcome), ['when', 'when'])
  assert.deepEqual(activities(w, supper + DAY - 1), [])
  assert.deepEqual(activities(w, supper + DAY), both('supper', 1))
})

test('omitting a step moves the rest of the list earlier', () => {
  const w = lateSupper('Juniper', itinerary([{ who: 'Ada', at: walk, steps: [
    { type: 'walk', duration: 10 * MINUTE }, { type: 'supper', duration: 20 * MINUTE }
  ] }]))
  assert.deepEqual(activities(w, stop), [['Ada', 'supper', 0]])
})

test('the recipe rejects unsafe times and lists that overlap their next repetition', () => {
  const plan = (at, duration) => itinerary([{ who: 'Ada', at, steps: [{ type: 'walk', duration }] }])
  for (const at of [-1, 0.5, DAY, NaN, 2 ** 53]) assert.throws(() => plan(at, 1), RangeError)
  for (const length of [0, -1, 0.5, undefined, DAY + 1, 2 ** 53]) {
    assert.throws(() => plan(0, length), RangeError)
  }
  assert.throws(() => itinerary([{ who: 'Ada', at: walk, steps: [
    { type: 'walk', duration: DAY }, { type: 'stop', duration: 1 }
  ] }]), /overlaps/)
  const epoch = Number.MAX_SAFE_INTEGER - 1
  const w = createWorld({ seed: 'late', epoch, rules: { walk: {} }, plan: plan(0, 2) })
  assert.throws(() => w.at(epoch), /overflow/)
})
