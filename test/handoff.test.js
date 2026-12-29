import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld } from '../src/index.js'

const base = { seed: 'Porch', epoch: 0, dayLength: 10, checkpoints: { key: 'porch', revision: '1' } }

function walk(mode) {
  return createWorld({ ...base, rules: {
    walk: { at: 0, duration: 8,
      start({ event, after }) {
        if (mode === 'planned') after('lunch', event.end - event.start)
      },
      end({ after, handoff }) {
        if (mode === 'gap') after('lunch', 1)
        if (mode === 'actual') handoff('lunch')
      }
    },
    lunch: { duration: 2 },
    stop: { start({ active, end }) { end(active[0].id) } }
  } })
}

test('the planned finish closes a one-tick gap, the actual finish also follows an interruption', () => {
  for (const [mode, normal, early] of [['gap', 9, 4], ['planned', 8, 8], ['actual', 8, 3]]) {
    const world = walk(mode)
    const interrupted = walk(mode)
    interrupted.record('stop', null, 3)
    for (const [scene, finish, start] of [[world, 8, normal], [interrupted, 3, early]]) {
      assert.equal(scene.at(finish - 1).active[0].type, 'walk')
      assert.equal(scene.at(finish).active.length, Number(finish === start))
      assert.equal(scene.at(start).active[0].progress, 0)
      assert.deepEqual(scene.at(start + 1).active.map(e => e.type), ['lunch', ...(start === 9 ? ['walk'] : [])])
      assert.deepEqual(scene.events(0, 10).filter(e => e.type === 'lunch').map(e => e.start), [start])
    }
  }
})

test('tied finishes and the day plan run before queued starts, then deeds', async () => {
  const world = createWorld({ ...base, initial: { order: [] },
    plan({ after, state, day }) {
      if (day === 0) {
        for (const who of ['Ada', 'Bea']) after('walk', 1, { who })
        after('door', 10)
      } else {
        state.order.push('plan')
        after('bell', 0)
      }
    },
    rules: {
      walk: { duration: 9, end({ state, handoff, event }) {
        state.order.push('end ' + event.data.who)
        handoff('lunch', event.data, 3)
        event.data.who = 'edited'
      } },
      door: { start({ state }) { state.order.push('door') } },
      lunch: { when: ({ read }) => read('order').includes('door'),
        start({ state, event }) { state.order.push(event.data.who) } },
      bell: { start({ state }) { state.order.push('bell') } },
      deed: { start({ state }) { state.order.push('deed') } }
    }
  })
  world.record('deed', null, 10)
  const frame = world.at(10)
  assert.deepEqual(frame.state.order, ['end Ada', 'end Bea', 'plan', 'door', 'Ada', 'Bea', 'bell', 'deed'])
  assert.deepEqual(frame.active.map(e => [e.data.who, e.start, e.end]), [['Ada', 10, 13], ['Bea', 10, 13]])
  assert.deepEqual(await world.eventsAsync(10, 11, { batchSize: 1 }), world.events(10, 11))
  world.at(9)
  assert.deepEqual(await world.atAsync(10, { batchSize: 1 }), frame)
})

test('a queued successor can be cancelled, rejected, or accepted for zero time', () => {
  const world = createWorld({ ...base,
    plan({ after }) {
      after('walk', 0, 'cancel')
      after('walk', 0, 'reject')
      after('walk', 0, 'instant')
      after('close', 2)
    },
    rules: {
      walk: { duration: 2, end({ handoff, event }) { handoff('visit', event.data, 0) } },
      close: { start({ cancel }) { assert.equal(cancel('visit', item => item.data === 'cancel'), 1) } },
      visit: { duration: 3, when: ({ data }) => data !== 'reject',
        end() { assert.fail('an instant has no finish') } }
    }
  })
  assert.deepEqual(world.trace(2, 3).entries.map(e => e.outcome), ['accepted', 'when', 'accepted'])
  assert.deepEqual(world.events(2, 3).map(e => [e.type, e.data, e.end]), [['close', null, 2], ['visit', 'instant', 2]])
  assert.deepEqual(world.at(5).active, [])
})

test('a handoff is local to one end hook, validates overrides and preserves the delay guard', () => {
  function create(end) {
    return createWorld({ ...base, rules: { a: { at: 0, duration: 1, end }, b: {} } })
  }
  for (const [end, error] of [
    [({ after }) => after('b', 0), /delay/],
    [({ handoff }) => handoff('missing'), /Unknown rule/],
    [({ handoff }) => handoff('b', null, -1), /duration/],
    [({ handoff }) => handoff('b', null, 0.5), /duration/],
    [({ handoff }) => { handoff('b'); handoff('b') }, /handoff/]
  ]) {
    const world = create(end)
    for (let i = 0; i < 2; i++) assert.throws(() => world.at(1), error)
  }
  let late
  create(({ handoff }) => { late = handoff }).at(1)
  assert.throws(() => late('b'), /handoff/)
})

test('the successor uses the target rule for generated data, chance and cooldowns', () => {
  const world = createWorld({ ...base,
    plan({ after }) {
      after('walk', 0, 'closed')
      after('walk', 0, 'visit')
      after('walk', 0, 'visit')
    },
    rules: {
      walk: { duration: 2, end({ event, handoff }) { handoff(event.data) } },
      closed: { chance: 0 },
      visit: { data: ({ time }) => ({ who: 'Ada', arrived: time }),
        cooldown: { every: 5, by: ({ data }) => data.who } }
    }
  })
  assert.deepEqual(world.trace(2, 3).entries.map(e => e.outcome), ['chance', 'accepted', 'keyedCooldown'])
  assert.deepEqual(world.events(2, 3).map(e => e.data), [{ who: 'Ada', arrived: 2 }])
})

test('ending an event at its own start cannot create a zero-time handoff loop', () => {
  const world = createWorld({ ...base, rules: {
    a: { at: 1, duration: 5, end({ handoff }) { handoff('a') } },
    stop: { start({ active, end }) { end(active[0].id) } }
  } })
  world.at(1)
  const point = world.save()
  assert.throws(() => world.record('stop', null, 1), /handoff requires positive elapsed time/)
  assert.deepEqual(world.deeds, [])
  assert.deepEqual(world.save(), point)
})

test('a positive self-chain costs replay steps and keeps IDs bounded over long runs', () => {
  const options = { ...base, plan({ after, day }) { if (!day) after('step', 0) },
    rules: { step: { duration: 1, end({ handoff }) { handoff('step') } } } }
  const events = createWorld(options).events(0, 1001)
  assert.equal(new Set(events.map(e => e.id)).size, 1001)
  assert.ok(events.at(-1).id.length < 100)
  const limited = createWorld({ ...options, maxSteps: 3 })
  limited.at(0)
  limited.save()
  assert.throws(() => limited.at(2), /maxSteps/)
  assert.equal(limited.at(1).active[0].start, 1)
})
