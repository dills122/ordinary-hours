import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createWorld, HOUR } from '../src/index.js'
import { epoch, relay } from '../examples/worlds.js'

const checkpoints = { key: 'lunch', revision: '1' }

test('trace reports the first decision in tie order without repeating skipped callbacks', () => {
  const calls = []
  const w = createWorld({ seed: 's', epoch: 0,
    plan({ after }) {
      for (const type of ['bell', 'bell', 'rain', 'visit', 'visit', 'closed']) after(type, 1)
    },
    rules: {
      bell: { cooldown: 5, data() { calls.push('bell'); return 1 } },
      rain: { chance: 0, data: () => assert.fail('chance rejected this attempt') },
      visit: {
        data() { calls.push('data'); return 'Ada' },
        cooldown: { every: 5, by({ data }) { calls.push('by'); return data } },
        when() { calls.push('when'); return true }
      },
      closed: { when: () => false }
    }
  })
  const traced = w.trace(1, 2)
  assert.deepEqual(traced.entries.map(e => [e.id, e.outcome]), [
    ['1/0/bell', 'accepted'], ['1/1/bell', 'cooldown'], ['1/0/rain', 'chance'],
    ['1/0/visit', 'accepted'], ['1/1/visit', 'keyedCooldown'], ['1/0/closed', 'when']
  ])
  assert.deepEqual(calls, ['bell', 'data', 'by', 'when', 'data', 'by'])
  calls.length = 0
  assert.deepEqual(w.events(1, 2).map(e => e.id), ['1/0/bell', '1/0/visit'])
  assert.deepEqual(calls, ['bell', 'data', 'by', 'when', 'data', 'by'])
})

test('active at the left edge includes ongoing visits, starts at the right edge are excluded', () => {
  const w = createWorld({ seed: 's', epoch: 0, checkpoints,
    plan({ after }) { for (const time of [0, 1, 2, 3]) after('visit', time, { who: 'May' }) },
    rules: { visit: { duration: 2, occurrenceKey: ({ data }) => data.who } }
  })
  w.record('visit', { who: 'Otto' }, 2)
  const saved = w.save()
  const { active, entries, truncated } = w.trace(2, 3)
  assert.deepEqual(active.map(e => e.progress), [.5, 0, 0])
  assert.equal(truncated, false)
  assert.deepEqual(entries.map(e => e.id), [active[1].id, 'deed/1'])
  assert.deepEqual(w.trace(2, 2), { active, entries: [], truncated: false })
  active[0].data.who = 'changed'
  entries[0].outcome = 'changed'
  w.trace(0, 10)
  assert.equal(w.trace(2, 3).active[0].data.who, 'May')
  assert.equal(w.trace(2, 3).entries[0].outcome, 'accepted')
  assert.equal(w.next('visit', { within: 1 }).start, 3)
  assert.deepEqual(w.save(), saved)
  assert.equal(w.deeds.length, 1)
})

test('a trace shares one replay budget across the sample and forecast and bounds entries separately', () => {
  const w = createWorld({ seed: 's', epoch: 0, checkpoints, maxSteps: 4,
    plan({ after }) { for (const t of [1, 2, 3, 4]) after('bell', t) },
    rules: { bell: {} }
  })
  const report = w.trace(2, 4, { limit: 1 })
  assert.deepEqual(report.entries, [{ time: 2, type: 'bell', id: '2/0/bell', outcome: 'accepted' }])
  assert.equal(report.truncated, true)
  assert.equal(w.trace(2, 4, { limit: 2 }).truncated, false)
  assert.throws(() => w.save(), /successful/)
  w.at(1)
  const point = w.save()
  assert.throws(() => w.trace(1, 5, { limit: 1 }), /maxSteps/)
  for (const limit of [0, -1, 1.5, Infinity]) assert.throws(() => w.trace(1, 2, { limit }), RangeError)
  assert.throws(() => w.trace(1, 0), RangeError)
  assert.throws(() => w.trace(-1, 1), RangeError)
  assert.deepEqual(w.save(), point)
  assert.doesNotThrow(() => w.record('bell', null, 1))
})

test('decision collection limits output without cloning the population per attempt', t => {
  const clone = structuredClone
  let copies = 0
  t.mock.method(globalThis, 'structuredClone', value => {
    if (value?.population) copies++
    return clone(value)
  })
  const world = createWorld({ seed: 's', epoch: 0, initial: { population: ['Ada'] },
    plan({ after }) { for (let i = 0; i < 101; i++) after('bell', 0) },
    rules: { bell: { when: ({ read }) => read('population', 0) === 'Ada' } }
  })
  const result = world.trace(0, 1)
  assert.equal(copies, 2) // Initial state and private replay cursor.
  assert.equal(result.entries.length, 100)
  assert.equal(result.truncated, true)
  assert.equal(world.events(0, 1).length, 101)
  assert.equal(copies, 3)
})

test('the inspector separates starts at the chosen instant from ongoing and upcoming visits', () => {
  const cli = fileURLToPath(new URL('../examples/inspect.js', import.meta.url))
  const inspect = (time, hours) => JSON.parse(execFileSync(process.execPath,
    [cli, 'relay', 'South', new Date(time).toISOString(), '--trace', String(hours)]))
  const [event] = relay('South').events(epoch, epoch + 6 * HOUR)
  const before = inspect(epoch, .001)
  assert.deepEqual([before.ongoing, before.startingNow, before.upcoming, before.rejected], [[], [], [], []])
  const now = inspect(event.start, 6)
  assert.equal(now.startingNow[0].id, event.id)
  assert.equal(now.ongoing.length, 0)
  assert.ok(now.upcoming.length > 0 && now.upcoming.every(e => e.time > event.start))
  const later = inspect(event.start + 1, 6)
  assert.equal(later.ongoing[0].id, event.id)
  assert.ok(later.ongoing[0].progress > 0)
})
