import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import * as pinned from 'ordinary-hours-alpha7'
import * as source from '../src/index.js'
import { diner, pedestrians } from '../tools/compare-diner.mjs'
import { check, names } from './check.js'

const draw = pedestrians()
const { DAY } = source

test('upgrade and rollback preserve the diner sign, cast and positions across midnight and rewinds', () => {
  check(fc.property(names, fc.nat(30), fc.integer({ min: 1, max: 10 }), fc.nat(DAY - 1),
    (name, day, gap, offset) => {
      const seed = 'diner/' + name
      const fixture = diner()
      const options = {
        ...fixture.world, seed,
        initial: ({ pick }) => ({ color: pick('paint', ['red', 'green']), sign: 'Closed' }),
        rules: { sign: { start({ event, state }) { state.sign = event.data } } }
      }

      function open(runtime, saved) {
        const world = runtime.createWorld(options)
        const history = runtime.createHistory({ ...fixture.history, seed })
        if (saved) {
          assert.ok(world.restore(saved.world))
          assert.ok(history.restore(saved.history))
        }
        return { world, history, view(time) {
          const frame = world.at(time)
          return { ...frame.state, people: draw({ time, record: history.at(frame.day) }) }
        } }
      }

      const original = open(pinned)
      const midnight = (day + 1) * DAY
      original.world.record('sign', 'Open', midnight - 1)
      assert.equal(original.view(midnight - 1).sign, 'Open')
      const saved = { world: original.world.save(), history: original.history.save() }
      const copy = { world: JSON.parse(JSON.stringify(saved.world)), history: structuredClone(saved.history) }
      const later = midnight + gap * DAY + offset
      const times = [midnight - 1, midnight, later, midnight - 1, later]
      const expected = times.map(original.view)

      const trial = open(source, copy)
      assert.deepEqual(times.map(trial.view), expected)
      trial.world.record('sign', 'Closed', later + 1)
      assert.equal(trial.view(later + 1).sign, 'Closed')
      assert.notDeepEqual(trial.world.save(), saved.world)
      assert.deepEqual(copy, saved)

      const rollback = open(pinned, saved)
      assert.deepEqual(times.map(rollback.view), expected)
      assert.equal(rollback.view(later + 1).sign, 'Open')
    }))
})
