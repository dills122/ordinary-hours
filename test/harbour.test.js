import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DAY, HOUR, MINUTE } from '../src/index.js'
import { defaults, harbour, timetable } from '../examples/harbour/world.js'

test('the harbour opening frame and cancelled trips replay after arbitrary jumps', () => {
  const world = harbour(defaults)
  const time = 18 * HOUR + 45 * MINUTE
  const opening = world.at(time)
  assert.equal(opening.active.find(e => e.type === 'ferry').progress, 0.5)
  const blocked = timetable(world).filter(e => e.cancelled)
  assert.deepEqual(blocked.map(e => e.start), [6 * HOUR, 12 * HOUR])
  for (const t of [0, DAY - 1, time, 12 * HOUR, time - 1, 6 * HOUR, time]) {
    assert.deepEqual(world.at(t), harbour(defaults).at(t))
  }
  assert.deepEqual(world.at(time), opening)
})

test('harbour tracks agree with decisions, crossing counts and event boundaries', () => {
  for (const seed of ['Driftwood', 'Beacon', 'Rain']) {
    for (const fog of ['Auto', 'Dense', 'Clear']) {
      for (const interval of [2, 3, 4]) {
        const world = harbour({ ...defaults, seed, fog, interval, flocks: 12 })
        const schedule = timetable(world)
        const trips = schedule.filter(e => e.type === 'ferry')
        assert.equal(trips.length, 1 + Math.floor(15 / interval))
        let done = 0
        for (const trip of trips) {
          const frame = world.at(trip.start)
          assert.equal(frame.state.crossings, done)
          assert.equal(Boolean(trip.cancelled), frame.signals.foggy)
          assert.equal(frame.active.some(e => e.type === 'ferry'), !trip.cancelled)
          if (!trip.cancelled) done++
          assert.equal(world.at(trip.end).state.crossings, done)
        }
        if (fog === 'Dense') assert.equal(done, 0)
        if (fog === 'Clear') assert.equal(done, trips.length)
        const gulls = schedule.filter(e => e.type === 'gulls')
        assert.equal(gulls.length, 12)
        assert.ok(gulls.every((e, i) => i === 0 || gulls[i - 1].end <= e.start))
        const quiet = harbour({ ...defaults, seed, fog, interval, flocks: 0 })
        assert.deepEqual(timetable(quiet), schedule.filter(e => e.type !== 'gulls'))
      }
    }
  }
})
