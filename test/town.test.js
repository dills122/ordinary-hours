import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR } from '../src/index.js'
import { draw } from '../src/random.js'

const people = ['May', 'Otto', 'Len']
const cooldown = { every: 2 * DAY, by: ({ data }) => data.who }
const options = {
  seed: 's', epoch: 0, checkpoints: { key: 'visits', revision: '1', keep: 1 },
  plan({ after }) { for (const who of people) after('visit', 9 * HOUR, { who }) },
  rules: { visit: { cooldown, duration: 2 * DAY } }
}
const copy = x => JSON.parse(JSON.stringify(x))

test('shared and per-resident cooldowns keep the same IDs and exact boundary', () => {
  const game = createWorld(options)
  const all = game.events(0, 6 * DAY)
  assert.deepEqual(all.map(e => e.data.who), [...people, ...people, ...people])
  const old = { ...options, rules: { visit: { duration: 2 * DAY, cooldown: 2 * DAY } } }
  const ordinary = createWorld(old)
  assert.deepEqual(ordinary.events(0, 6 * DAY), all.filter(e => e.data.who === 'May'))
  game.at(DAY)
  assert.equal(ordinary.restore(game.save()), false)
})

test('keys are scoped by rule, stable across reload and consumed only on acceptance', async () => {
  const keys = ['__proto__', 'constructor', '0', 0, 'a/b', '🌿']
  const rule = {
    cooldown: { every: 10, by({ data }) { const id = data.id; data.id = 'mutated'; return id } },
    when({ data }) { return data.ok }, duration: 20
  }
  const opts = { ...options, rules: { a: rule, b: rule }, plan({ after }) {
    for (const id of keys) for (const ok of [false, true, true]) {
      after('a', 0, { id, ok })
      after('b', 0, { id, ok })
    }
  } }
  const w = createWorld(opts)
  const initial = w.at(0)
  assert.deepEqual(initial.active.map(e => e.data.id), keys.flatMap(id => [id, id]))
  const cp = w.save()
  for (const at of [9, 10]) w.record('a', { id: 0, ok: true }, at)
  const r = createWorld({ ...opts, deeds: w.deeds, checkpoint: copy(cp) })
  assert.deepEqual(r.at(0), initial)
  assert.equal(r.next('a', { within: 10 }).start, 10)
  assert.deepEqual((await r.atAsync(10, { batchSize: 1 })), w.at(10))
  assert.equal(r.at(10).active.length, 13)
  assert.deepEqual(r.save(), w.save())
  assert.deepEqual(r.at(0), initial)
})

test('generated payloads supply keys, blocked residents skip when and another can start', () => {
  const result = createWorld({ ...options, plan: undefined, dayLength: 10, rules: {
    visit: { at: 0, data: ({ day }) => ({ who: people[day % 3] }),
      cooldown: { ...cooldown, every: 50 },
      when({ day }) { assert.ok(day < 3 || day >= 6); return true } }
  } }).events(0, 80)
  assert.deepEqual(result.map(e => e.start), [0, 10, 20, 60, 70])
})

test('bad definitions and unstable keys fail without committing an action', () => {
  for (const c of [{}, { every: 1 }, { ...cooldown, every: 0 }, { ...cooldown, every: 0.5 },
    { ...cooldown, every: -1 }, { every: 1, by: 2 }, { every: 1, by: async () => 's' }]) {
    assert.throws(() => createWorld({ ...options, rules: { visit: { cooldown: c } } }), /cooldown/)
  }
  for (const invalid of [undefined, null, {}, [], NaN, Infinity, 2 ** 53, 1.2, '', true, Promise.resolve(1)]) {
    const w = createWorld({ ...options, plan: undefined, rules: { visit: {
      cooldown: { every: 1, by: () => invalid }
    } } })
    w.at(0)
    const cp = w.save()
    assert.throws(() => w.record('visit', null, 1), /cooldown/)
    assert.deepEqual(w.save(), cp)
  }
})

test('keyed history survives migration, changing modes has explicit semantics', () => {
  const opts = { ...options, plan: undefined }
  const key = createWorld(opts)
  key.record('visit', { who: 'Otto' }, 1)
  const v2 = { ...opts, checkpoints: { ...opts.checkpoints, revision: '2' } }
  const fresh = createWorld(v2)
  const migrated = fresh.migrate(key.save(), { from: '1' })
  const next = createWorld({ ...v2, checkpoint: copy(migrated) })
  next.record('visit', { who: 'May' }, 2)
  next.record('visit', { who: 'Otto' }, 3)
  assert.deepEqual(next.at(3).active.map(e => e.data.who), ['Otto', 'May'])
  const single = { ...v2, rules: { visit: { cooldown: 10 } } }
  const shared = createWorld(single)
  shared.migrate(key.save(), { from: '1' })
  shared.record('visit', { who: 'May' }, 2)
  assert.equal(shared.events(2, 3).length, 0)
})

test('invalid keyed timestamps and duplicate keys are refused even with a valid checksum', () => {
  const w = createWorld(options)
  w.at(DAY)
  const cp = w.save()
  for (const keys of [[['x', DAY + 1]], [['a', 0], ['a', 1]], [[null, 0]], 'oops', [['x', 1, 2]]]) {
    const row = JSON.parse(cp.data)
    row.lastStart[0][1].keys = keys
    const data = JSON.stringify(row)
    const changed = { ...cp, data, checksum: draw(cp.identity, cp.time, data) }
    assert.equal(w.restore(changed), false)
    assert.deepEqual(w.inspectCheckpoint(changed), { ok: false, reason: 'invalid' })
  }
})

test('read selects own values, isolates subtrees and sees edits between hooks', () => {
  const w = createWorld({
    seed: 's', epoch: 0, dayLength: 10,
    initial: { people: { May: { items: ['tea'], trips: 0 } }, empty: null },
    rules: { visit: { at: 0,
      data({ read, day }) {
        const may = read('people', 'May')
        may.items.push('mine')
        assert.equal(may.trips, day)
        assert.equal(read('people', 'May', 'items', 0), 'tea')
        assert.equal(read('people', 'May', 'items', 1), undefined)
        assert.equal(read('people', '__proto__'), undefined)
        assert.equal(read('empty', 'trips'), undefined)
        assert.throws(() => read('people', {}), /path/)
        return may
      },
      when(ctx) {
        const { state, read, data } = ctx
        assert.equal(state, ctx.state)
        state.people.May.trips++
        assert.equal(read('people', 'May', 'trips'), data.trips)
        assert.deepEqual(data.items, ['tea', 'mine'])
        return true
      },
      start({ state }) { state.people.May.trips++ }
    } }
  })
  assert.deepEqual(w.at(20).state.people.May, { items: ['tea'], trips: 3 })
})

test('narrow data and when reads match whole-state reads without copying the population', t => {
  const original = structuredClone
  let copies = 0
  t.mock.method(globalThis, 'structuredClone', value => {
    if (value?.people) copies++
    return original(value)
  })
  function visits(narrow) {
    copies = 0
    const residents = Object.fromEntries(people.map(id => [id, { home: 1 }]))
    const next = turn => people[turn % people.length]
    const w = createWorld({
      seed: 's', epoch: 0, initial: { people: residents, turn: 0 },
      plan({ after }) { for (let i = 0; i < 100; i++) after('visit', i) },
      rules: { visit: {
        data: narrow ? ({ read }) => next(read('turn')) : ({ state }) => next(state.turn),
        when: narrow ? ({ read, data }) => read('people', data, 'home') === 1
          : ({ state, data }) => state.people[data].home === 1,
        start({ state }) { state.turn++ }
      } }
    })
    return w.events(0, 100)
  }
  const selected = visits(true)
  assert.equal(selected.length, 100)
  assert.equal(copies, 2) // Initial state and replay cursor.
  assert.deepEqual(visits(false), selected)
  assert.equal(copies, 2 + 2 * selected.length) // One per data and when callback.
})
