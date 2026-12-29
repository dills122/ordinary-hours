import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check } from './check.js'

const DAY = 6, END = 2 * DAY

function street({ walks, meal, seats }, checkpoint) {
  return createWorld({
    seed: 'Porch', epoch: 0, dayLength: DAY, checkpoint,
    checkpoints: { key: 'walks', revision: '1', keep: 2 },
    plan({ after, day }) {
      if (!day) {
        walks.forEach((duration, who) => after('walk', 0, who, duration))
        after('door', DAY)
      }
    },
    rules: {
      door: {}, bell: { at: 0 },
      walk: { end({ event, handoff }) { handoff('lunch', event.data, meal) } },
      lunch: {
        when: ({ active }) => active.filter(e => e.type === 'lunch').length < seats,
        end({ event, handoff }) { handoff('home', event.data) }
      },
      home: { duration: 1 },
      stop: { start({ event, active, end }) {
        const walk = active.find(e => e.type === 'walk' && e.data === event.data)
        if (walk) end(walk.id)
      } }
    }
  })
}

// A walk's log keeps the planned length. Only its occupancy and lunch use
// the earlier stop. Scan the accepted starts in order, without a finish queue.
function reference({ walks, stops, seats, meal }) {
  const leaves = walks.map((length, who) => Math.min(length, stops[who] || length))
  const events = [], entries = []
  for (let time = 0; time < END; time++) {
    function start(type, data = null, duration = 0) {
      const full = type === 'lunch' && events.filter(e => e.type === 'lunch' && e.end > time).length >= seats
      entries.push({ time, type, outcome: full ? 'when' : 'accepted' })
      if (!full) events.push({ type, data, start: time, end: time + duration })
    }
    if (time === DAY) start('door')
    for (const e of events.filter(e => e.start < time && e.end === time)) {
      if (e.type === 'walk' && leaves[e.data] === time) start('lunch', e.data, meal)
      if (e.type === 'lunch') start('home', e.data, 1)
    }
    if (time % DAY === 0) start('bell')
    if (!time) walks.forEach((length, who) => start('walk', who, length))
    stops.forEach((stop, who) => {
      if (stop && stop === time) {
        start('stop', who)
        if (time < walks[who]) start('lunch', who, meal)
      }
    })
  }
  return { events, entries, leaves }
}

test('walks, early stops and tied handoffs match a tick-by-tick occupancy model', () => {
  const scene = fc.record({
    walks: fc.integer({ min: 2, max: DAY }).map(n => [n, n, DAY]),
    stops: fc.tuple(fc.nat(DAY), fc.nat(DAY)), // Zero leaves the walk uninterrupted.
    seats: fc.integer({ min: 1, max: 3 }), meal: fc.nat(4)
  })
  const moves = fc.array(fc.tuple(fc.nat(END - 1), fc.boolean()), { maxLength: 8 })
  check(fc.property(scene, moves, (config, commands) => {
    const expected = reference(config)
    let world = street(config)
    const reload = () => street(config, JSON.parse(JSON.stringify(world.save())))
    let last = 0
    for (let time = 1; time <= DAY; time++) {
      config.stops.forEach((stop, who) => {
        if (time !== stop) return
        world.record('stop', who, time)
        last = time
        world = reload()
      })
    }
    const log = world.events(0, END)
    const plain = ({ id, ...entry }) => entry
    assert.deepEqual(log.map(plain), expected.events)
    assert.equal(new Set(log.map(e => e.id)).size, log.length)
    const { entries } = world.trace(0, END)
    assert.deepEqual(entries.map(plain), expected.entries)
    assert.deepEqual(entries.filter(e => e.outcome === 'accepted').map(e => e.id), log.map(e => e.id))

    for (const [time, restore] of [[last], [DAY - 1], [DAY, true], [DAY + 1], [0], ...commands]) {
      if (restore) world = reload()
      const active = log.filter(e => e.start <= time && time < (e.type === 'walk' ? expected.leaves[e.data] : e.end))
      assert.deepEqual(world.at(time).active, active.map(e => ({
        ...e, progress: (time - e.start) / (e.end - e.start)
      })))
      const type = time < DAY ? 'lunch' : 'home'
      const next = log.find(e => e.type === type && e.start > time)
      assert.deepEqual(world.next(type, { within: END - 1 - time }), next ?? null)
    }
  }))
})
