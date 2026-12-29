import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/index.js'

const checkpoints = { key: 'forecast', revision: '1' }
const cafe = () => createWorld({
  seed: 'Juniper', epoch: 0, checkpoints, initial: { ready: false },
  plan({ after }) {
    after('visit', 0, { guest: { name: 'Bea' } })
    after('bell', 1)
    for (const name of ['Closed', 'Ada', 'Bea', 'Cal']) after('visit', 2, { guest: { name } })
  },
  rules: {
    bell: {},
    visit: {
      occurrenceKey: ({ data }) => data.guest.name,
      duration: 1,
      when({ data, time, read, active }) {
        if (time === 0) return true
        if (data.guest.name === 'Bea') return read('ready') && active[0]?.data.guest.name === 'Ada'
        return data.guest.name !== 'Closed'
      },
      start({ state, event }) { state.ready = event.data.guest.name === 'Ada' }
    }
  }
})

test('where sees only accepted visits, in order, strictly after now through the horizon', () => {
  const w = cafe()
  w.at(0)
  const saved = w.save()
  const seen = []
  function where(event) {
    const name = event.data.guest.name
    seen.push(name)
    // Editing Ada must not change Bea's admission. Editing Bea must not change the answer.
    event.data.guest.name = 'edited'
    event.id = 'other'
    event.end = 0
    return name === 'Bea'
  }
  assert.equal(w.next('visit', { within: 0, where }), null)
  assert.equal(w.next('visit', { within: 1, where }), null)
  assert.deepEqual(seen, [])
  const bea = w.next('visit', { within: 2, where })
  assert.deepEqual(seen, ['Ada', 'Bea'])
  assert.deepEqual(bea, w.events(2, 3)[1])
  assert.equal(bea.data.guest.name, 'Bea')
  assert.equal(w.next('visit', { within: 2 }).data.guest.name, 'Ada')
  assert.equal(w.next('visit', { within: 2, where: () => false }), null)
  assert.deepEqual(w.save(), saved)
})

test('a rewind and restore preserve the order of a handoff and a recorded visit at the same time', () => {
  const make = () => createWorld({ seed: 'town', epoch: 0, checkpoints, rules: {
    walk: { at: 1, duration: 2, end({ handoff }) { handoff('visit', 'Ada') } },
    visit: {}
  } })
  const w = make(), restored = make()
  const deed = w.record('visit', 'Bea', 3)
  w.at(2)
  const saved = w.save()
  assert.ok(restored.restore(JSON.parse(JSON.stringify(saved))))
  for (const world of [w, restored]) {
    world.at(2)
    const seen = []
    const answer = world.next('visit', { within: 1, where({ data }) {
      seen.push(data)
      return data === 'Bea'
    } })
    assert.deepEqual(seen, ['Ada', 'Bea'])
    assert.equal(answer.id, deed.id)
    assert.deepEqual(world.save(), saved)
  }
})

test('one forecast budget covers all skipped matches and stops before later work', () => {
  for (const maxSteps of [2, 3]) {
    const w = createWorld({ seed: 'town', epoch: 0, checkpoints, maxSteps,
      rules: { visit: {}, fail: { start() { throw new Error('too far') } } },
      plan({ after }) {
        after('visit', 1, 'Ada')
        after('visit', 2, 'Bea')
        after('fail', 2)
      }
    })
    w.at(0)
    const saved = w.save()
    assert.equal(w.next('visit', { within: 10, where: e => e.data === 'Bea' }).start, 2)
    assert.throws(() => w.next('visit', { within: 10, where: () => false }),
      maxSteps === 2 ? /maxSteps/ : /too far/)
    assert.deepEqual(w.save(), saved)
  }
})

test('invalid, asynchronous and throwing filters never publish a forecast or lock out input', async () => {
  const w = cafe()
  w.at(0)
  const saved = w.save()
  for (const where of [null, 0, true, {}, async () => true]) {
    assert.throws(() => w.next('visit', { within: 0, where }), /where/)
  }
  for (const result of [0, 1, undefined, {}, Promise.resolve(true), Promise.reject(Error('later'))]) {
    assert.throws(() => w.next('visit', { within: 2, where: () => result }), /where/)
  }
  await new Promise(resolve => setImmediate(resolve))
  const error = new Error('host error')
  assert.throws(() => w.next('visit', { within: 2, where() { throw error } }), e => e === error)
  assert.deepEqual(w.save(), saved)
  assert.equal(w.record('bell', null, 1).time, 1)
})
