import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import * as pinned from 'ordinary-hours-alpha7'
import * as source from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { check, names } from './check.js'

const checkpoints = { key: 'route', revision: '1' }

test('a keyed chain covers every tick exactly once across unrelated edits and a mid-chain save', () => {
  const lengths = fc.array(fc.integer({ min: 1, max: 12 }), { minLength: 2, maxLength: 9 })
  check(fc.property(names, names, lengths, (seed, key, steps) => {
    function route(extra, checkpoint) {
      return source.createWorld({
        seed, epoch: 0, dayLength: 10, checkpoints, checkpoint,
        plan({ day, after }) {
          if (day) return
          if (extra) after('step', 0, { who: 0, index: 0 }, steps[0])
          after('step', 0, { who: key, index: 0 }, steps[0])
        },
        rules: { step: {
          occurrenceKey: ({ data }) => data.who,
          end({ event, handoff }) {
            const { who, index } = event.data
            if (index + 1 < steps.length) handoff('step', { who, index: index + 1 }, steps[index + 1])
          }
        } }
      })
    }
    const solo = route(false)
    let pair = route(true)
    let time = 0
    for (const [index, duration] of steps.entries()) {
      const start = time
      for (; time < start + duration; time++) {
        const { active } = solo.at(time)
        assert.equal(active.length, 1)
        assert.deepEqual(active[0].data, { who: key, index })
        assert.equal(active[0].progress, (time - start) / duration)
        assert.deepEqual(pair.at(time).active.filter(e => e.data.who === key), active)
      }
      if (index === 1) pair = route(true, JSON.parse(JSON.stringify(pair.save())))
    }
    assert.deepEqual(pair.at(time).active, [])
    assert.deepEqual(solo.at(time).active, [])
  }))
})

test('unchanged planned transitions match alpha.7 frames, visible draws, logs and save bytes', () => {
  check(fc.property(names, fc.integer({ min: 1, max: 10 }), (seed, length) => {
    const world = {
      seed, checkpoints, epoch: 0, dayLength: 10, initial: { arrivals: 0 },
      plan({ after }) {
        for (const who of ['Ada', 'Bea']) after('walk', 10 - length, who)
      },
      rules: {
        walk: {
          duration: length,
          start({ event, after }) { after('lunch', event.end - event.start, event.data) },
          end({ state }) { state.arrivals++ }
        },
        lunch: { chance: .8, duration: [1, 9], when: ({ read }) => read('arrivals') > 0 }
      }
    }
    const times = [10 - length, 9, 10, 11, 20, 0, 10]
    const report = compare({ ...pinned, version: 'alpha.7' }, { ...source, version: 'checkout' }, {
      world, times, visible: ({ frame }) => frame.active.map(e => [e.data, e.type, e.id, e.end])
    })
    assert.deepEqual(report.unsupported, [])
    assert.equal(report.counts.restoredVisible, times.length)
    const old = pinned.createWorld(world), current = source.createWorld(world)
    for (const time of times) {
      old.at(time)
      current.at(time)
      assert.deepEqual(current.save(), old.save())
    }
  }))
})

test('same-tick interruptions across saves reproduce IDs and draws without consuming ordinary ties', () => {
  check(fc.property(names, names, fc.integer({ min: 1, max: 9 }), (seed, key, time) => {
    const config = { seed, checkpoints, epoch: 0, initial: { seen: [] },
      plan({ after }) {
        for (const who of [1, 2]) after('walk', 0, { who })
        after('meal', time, { who: 3 })
        after('meal', time, { who: 4, key })
      },
      rules: {
        walk: {
          duration: 10, occurrenceKey: ({ data }) => data.who,
          end({ event, handoff }) { handoff('meal', event.data) }
        },
        meal: {
          duration: [1, 12],
          occurrenceKey({ data }) {
            assert.ok(data.who > 2)
            return data.key
          },
          start({ state, random }) { state.seen.push(random('dish')) }
        },
        stop: { start({ event, active, end }) {
          const walk = active.find(e => e.type === 'walk' && e.data.who === event.data)
          assert.ok(end(walk.id))
        } }
      }
    }
    let live = source.createWorld(config)
    live.at(time)
    for (const who of [1, 2]) {
      const point = JSON.parse(JSON.stringify(live.save()))
      live = source.createWorld({ ...config, checkpoint: point })
      live.record('stop', who, time)
    }
    const replay = source.createWorld({ ...config, deeds: live.deeds })
    const frame = live.at(time)
    assert.deepEqual(frame.active.map(e => e.data.who), [3, 4, 1, 2])
    assert.equal(new Set(frame.active.map(e => e.id)).size, 4)
    assert.equal(frame.active[0].id, time + '/0/meal')
    assert.deepEqual(frame, replay.at(time))
    assert.deepEqual(live.save(), replay.save())
    assert.deepEqual(live.trace(time, time + 1).active, frame.active)
  }))
})
