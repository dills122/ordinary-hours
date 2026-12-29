import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as old } from 'ordinary-hours-alpha6'
import { createWorld, DAY, HOUR } from '../src/index.js'
import { check, names } from './check.js'

const key = fc.oneof(names, fc.integer({ min: -3, max: 3 }),
  fc.constantFrom('May', 'May', 'Otto', '0', 0, 'constructor', '__proto__'))
const attempts = fc.array(fc.record({
  dt: fc.integer({ min: 0, max: 3 }), who: key, ok: fc.boolean(),
  type: fc.constantFrom('visit', 'send'), save: fc.boolean()
}), { minLength: 3, maxLength: 55 })
const copy = x => JSON.parse(JSON.stringify(x))

test('alpha.6 shared timers retain their save format and can migrate to per-resident timers', () => {
  const options = {
    seed: 's', epoch: 0, checkpoints: { key: 'visits', revision: '1', keep: 1 },
    plan({ after }) { for (const who of ['May', 'Otto', 'Len']) after('visit', 9 * HOUR, { who }) },
    rules: { visit: { duration: 2 * DAY, cooldown: 2 * DAY } }
  }
  const ordinary = createWorld(options), reference = old(options)
  assert.deepEqual(ordinary.at(DAY), reference.at(DAY))
  assert.deepEqual(ordinary.save(), reference.save())
  const legacy = old({ ...options, plan: undefined, rules: { visit: { cooldown: 10 } } })
  legacy.record('visit', { who: 'Otto' }, 1)
  const perPerson = createWorld({ ...options, plan: undefined,
    checkpoints: { ...options.checkpoints, revision: '2' },
    rules: { visit: { cooldown: { every: 2 * DAY, by: ({ data }) => data.who } } }
  })
  perPerson.migrate(legacy.save(), { from: '1' })
  perPerson.record('visit', { who: 'May' }, 2)
  assert.equal(perPerson.events(2, 3).length, 1)
})

test('keyed cooldowns match independent resident clocks through deeds, rewinds, saves and changes of interval', () => {
  check(fc.property(names, attempts, fc.integer({ min: 1, max: 20 }),
    fc.integer({ min: 1, max: 20 }), (seed, inputs, first, second) => {
      function config(revision, every) {
        const rule = { duration: 8, cooldown: { every, by: ({ data }) => data.who },
          when: ({ data }) => data.ok,
          start({ state, event }) { state.ids.push(event.id) } }
        return { seed, epoch: -1, initial: { ids: [] }, rules: { visit: rule, send: rule },
          checkpoints: { key: 'town', revision, keep: 1 } }
      }
      const expected = []
      let options = config('1', first), game = createWorld(options), time = -1
      const midpoint = Math.floor(inputs.length / 2)
      for (const [i, { dt, who, ok, type, save }] of inputs.entries()) {
        if (i === midpoint) {
          options = config('2', second)
          const next = createWorld(options)
          const boundary = next.migrate(copy(game.save()), { from: '1' })
          game = createWorld({ ...options, checkpoint: copy(boundary) })
        }
        time += dt
        const prior = expected.findLast(e => e.type === type && e.who === who)
        if (ok && (!prior || time - prior.time >= (i < midpoint ? first : second))) {
          expected.push({ type, who, time, id: 'deed/' + (i + 1) })
        }
        game.record(type, { who, ok }, time)
        if (save) {
          const checkpoint = copy(game.save())
          game = createWorld({ ...options, checkpoint })
          if (i < midpoint) game.at(-1)
        }
        const frame = game.at(time)
        assert.deepEqual(frame.state.ids, expected.map(e => e.id))
        assert.deepEqual(frame.active.map(e => e.id), expected.filter(e => e.time + 8 > time).map(e => e.id))
      }
    }))
})

test('narrow reads and original selector snapshots match published alpha.6 including game checkpoint bytes', () => {
  check(fc.property(names, fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 80 }),
    (seed, count, until) => {
      const options = {
        seed, epoch: 0, dayLength: 10, initial: { residents: [{ ready: true, trips: 0 }] },
        checkpoints: { key: 'return', revision: '1' },
        plan({ after }) { for (let i = 0; i < count; i++) after('go', i) },
        rules: { go: {
          duration: 5, cooldown: 2,
          data(ctx) {
            const resident = ctx.read ? ctx.read('residents', 0) : ctx.state.residents[0]
            resident.trips++
            return { trips: resident.trips, active: ctx.active.length }
          },
          when({ state, active, data, random }) {
            state.residents[0].ready = false
            active.length = 0
            return data.trips > 0 && random('ok') > .2
          },
          start({ state }) { state.residents[0].trips++ }
        } }
      }
      const previous = old(options), candidate = createWorld(options)
      for (const w of [previous, candidate]) w.record('go', { trips: 4 }, 0)
      assert.deepEqual(candidate.at(until), previous.at(until))
      assert.deepEqual(candidate.events(0, until + 1), previous.events(0, until + 1))
      assert.deepEqual(candidate.save(), previous.save())
      assert.deepEqual(old({ ...options, checkpoint: candidate.save() }).at(until + 15),
        createWorld({ ...options, checkpoint: previous.save() }).at(until + 15))
    }))
})
