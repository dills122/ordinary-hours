import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const base = { seed: 'Studio', epoch: 0, dayLength: 10 }
const invalidObject = fc.oneof(fc.constant(null), fc.boolean(), fc.string(), fc.double(), fc.array(fc.integer()))

test('invalid rule definitions and invalid callback shapes fail at creation', () => {
  check(fc.property(names, invalidObject, (name, value) => {
    assert.throws(() => createWorld({ ...base, rules: { [name]: value } }), TypeError)
    assert.throws(() => createWorld({ ...base, rules: value }), TypeError)
    for (const field of ['when', 'data', 'start', 'end']) {
      assert.throws(() => createWorld({ ...base, rules: { [name]: { [field]: value } } }), TypeError)
    }
    for (const field of ['plan', 'signals']) {
      assert.throws(() => createWorld({ ...base, [field]: value }), TypeError)
    }
  }))
})

test('read-only selection callbacks cannot change history even if a candidate is rejected', () => {
  check(fc.property(names, fc.nat(100), (name, t) => {
    const w = createWorld({
      ...base, initial: { stats: { seen: 0 } },
      rules: { [name]: {
        at: 0,
        data({ state }) { state.stats.seen++; return state.stats.seen },
        when({ state }) { state.stats.seen++; return false }
      } }
    })
    assert.equal(w.at(t).state.stats.seen, 0)
    assert.equal(w.events(0, t + 1).length, 0)
  }))
})

test('random schedules cannot smuggle a non-boolean predicate into a start', () => {
  const notBoolean = fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.constant({}), fc.constant([]))
  check(fc.property(notBoolean, fc.nat(9), (verdict, offset) => {
    const world = createWorld({ ...base, rules: { a: { at: offset, when: () => verdict } } })
    assert.throws(() => world.at(offset), /when/)
  }))
})

test('schedules remain exact near the limits of integer time', () => {
  check(fc.property(fc.boolean(), fc.integer({min: 1, max: 1000}), (negative, delta) => {
    const epoch = negative ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER - 5000
    const world = createWorld({
      ...base, epoch, dayLength: 1001, rules: { pulse: { at: 0, duration: delta } }
    })
    assert.equal(world.at(epoch + delta - 1).active.length, 1)
    assert.equal(world.at(epoch + delta).active.length, 0)
    assert.equal(world.at(epoch + 3003).day, 3)
    assert.equal(world.events(epoch, epoch + 3003).length, 3)
  }))
})
