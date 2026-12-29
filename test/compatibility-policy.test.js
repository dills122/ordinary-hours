import assert from 'node:assert/strict'
import test from 'node:test'
import * as hours from 'ordinary-hours'
import { compare } from 'ordinary-hours/testing'

test('public entry points retain the runtime and opt-in comparison APIs', () => {
  for (const name of ['createWorld', 'createHistory', 'openWorld', 'openSeed', 'recurring',
    'overnight', 'seasonalTransition']) assert.equal(typeof hours[name], 'function', name)
  assert.deepEqual([hours.SECOND, hours.MINUTE, hours.HOUR, hours.DAY], [1000, 60000, 3600000, 86400000])
  assert.equal(typeof compare, 'function')
  assert.equal('compare' in hours, false)
})

test('the June fixture preserves seeded draws, IDs and midnight tie order from alpha.9', () => {
  const world = hours.createWorld({
    seed: 'June', epoch: 0, dayLength: 10,
    initial: ({ pick }) => ({ paint: pick('paint', ['blue', 'green', 'red']) }),
    plan({ after }) {
      after('walk', 9, 'Ada')
      after('tram', 10)
    },
    rules: {
      walk: {
        occurrenceKey: ({ data }) => data, duration: 1,
        end({ handoff, event }) { handoff('board', event.data) }
      },
      board: { duration: [2, 9] },
      tram: {}, dawn: { at: 0 }, sign: {}
    }
  })
  world.record('sign', 'Open', 10)
  const root = 'key/[9,"walk","Ada"]'
  const successor = 'handoff/' + JSON.stringify([10, 'board', root])
  assert.deepEqual(world.events(9, 11).map(e => [e.type, e.id, e.start, e.end]), [
    ['walk', root, 9, 10],
    ['tram', '10/0/tram', 10, 10],
    ['board', successor, 10, 18],
    ['dawn', '10/0/dawn', 10, 10],
    ['sign', 'deed/1', 10, 10]
  ])
  const frame = world.at(10)
  assert.equal(frame.state.paint, 'green')
  assert.deepEqual(frame.active.map(e => [e.id, e.progress]), [[successor, 0]])
})
