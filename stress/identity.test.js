import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as alpha7 } from 'ordinary-hours-alpha7'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

function visits(seed, guests, keyed) {
  const visit = {
    chance: .7, duration: [1, 23],
    cooldown: { every: 13, by: ({ data }) => data.who },
    when: ({ random, data }) => data.who !== null && random('open') < .9
  }
  if (keyed) visit.occurrenceKey = ({ data }) => data.who
  return {
    seed, epoch: 0, dayLength: 10, checkpoints: { key: 'cafe', revision: '1' },
    plan({ after }) { for (const who of guests) after('visit', 5, { who }) },
    rules: { visit }
  }
}

const guests = fc.uniqueArray(fc.oneof(names, fc.integer()), { minLength: 2, maxLength: 8 })

test('chance, keyed cooldowns, predicate draws and durations survive unrelated schedule edits', () => {
  check(fc.property(names, guests, (seed, [extra, ...regulars]) => {
    const before = createWorld(visits(seed, regulars, true))
    const after = createWorld(visits(seed, [extra, ...regulars.slice().reverse()], true))
    const prior = before.events(0, 60), all = after.events(0, 60)
    for (const who of regulars) {
      assert.deepEqual(all.filter(e => e.data.who === who),
        prior.filter(e => e.data.who === who))
    }
  }))
})

test('published alpha.7 and a keyed rule refuse each other’s saves at the same revision', () => {
  const options = visits('Cafe', ['Ada', 'Bea'], true)
  const old = alpha7(options), keyed = createWorld(options)
  old.at(0)
  keyed.at(0)
  assert.equal(old.restore(keyed.save()), false)
  assert.equal(keyed.restore(old.save()), false)
})

test('unkeyed schedules retain alpha.7 saves byte for byte, including pending work and deeds', () => {
  check(fc.property(names, guests, (seed, people) => {
    const options = visits(seed, people, false)
    const old = alpha7(options), current = createWorld(options)
    for (const world of [old, current]) world.at(10)
    assert.deepEqual(current.save(), old.save())
    for (const world of [old, current]) world.record('visit', { who: people[0] }, 15)
    assert.deepEqual(current.events(0, 36), old.events(0, 36))
    assert.deepEqual(current.save(), old.save())
    assert.deepEqual(createWorld({ ...options, checkpoint: old.save() }).at(36), old.at(36))
  }))
})
