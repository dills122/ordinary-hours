import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR, MINUTE } from '../src/index.js'

const noon = 12 * HOUR
const byGuest = ({ data }) => data?.who
const checkpoints = { key: 'cafe', revision: '1' }
function cafe(guests, rule = {}, options = {}) {
  return createWorld({
    seed: 'Farwell', epoch: 0, checkpoints,
    plan({ after }) { for (const who of guests) after('lunch', noon, { who }) },
    rules: { lunch: { occurrenceKey: byGuest, duration: [12 * MINUTE, 50 * MINUTE], ...rule } },
    ...options
  })
}

test('independent lunches keep their draws while a shared last seat still follows plan order', () => {
  const rule = {
    when: ({ data }) => data.who !== 'Closed',
    start({ state, event, random }) { state[event.data.who] = random('menu') }
  }
  const a = cafe(['Ada', 'Bea'], rule).at(noon)
  const b = cafe(['Closed', 'Cal', 'Bea', 'Ada'], rule).at(noon)
  assert.deepEqual(a.active.map(e => e.end - e.start), [2436763, 1494165])
  assert.deepEqual(b.active.slice(1).reverse(), a.active)
  for (const who of ['Ada', 'Bea']) assert.equal(b.state[who], a.state[who])
  const seat = { when: ({ active }) => !active.length }
  for (const order of [['Ada', 'Bea'], ['Bea', 'Ada']]) {
    assert.deepEqual(cafe(order, seat).at(noon).active.map(e => e.data.who), [order[0]])
  }
})

test('keys are typed and scoped to time and rule, separate from unkeyed starts and deeds', () => {
  const rule = { occurrenceKey({ data }) {
    const who = data.who
    data.who = 'changed'
    return who
  } }
  const keys = [0, '0', 'a/b', '__proto__', undefined, 'a/b"c', undefined]
  const w = createWorld({ epoch: 0, seed: 's', rules: { a: rule, b: rule },
    plan({ after }) { for (const who of keys) for (const type of ['a', 'b']) after(type, 0, { who }) }
  })
  w.record('a', { who: 0 }, 0)
  const events = w.events(0, DAY + 1)
  assert.equal(events.length, 4 * keys.length + 1)
  assert.equal(new Set(events.map(e => e.id)).size, events.length)
  assert.deepEqual(events.filter(e => e.start === 0 && e.type === 'a').map(e => e.data.who), [...keys, 0])
  assert.deepEqual(events.filter(e => !e.start && e.data.who === undefined).map(e => e.id),
    ['0/0/a', '0/0/b', '0/1/a', '0/1/b'])
  assert.equal(events[2 * keys.length].id, 'deed/1')
})

test('duplicate attempts fail even after rejection, across batch boundaries, without touching a save', async () => {
  for (const chance of [0, 1]) {
    const w = cafe(['Ada', 'Ada'], { chance })
    w.at(0)
    const point = w.save()
    await assert.rejects(w.atAsync(noon, { batchSize: 1 }), /[Dd]uplicate.*occurrenceKey.*lunch/)
    assert.throws(() => w.events(0, DAY), /[Dd]uplicate.*occurrenceKey/)
    assert.deepEqual(w.save(), point)
  }
})

test('key selection precedes generated data and chance, with synchronous validated results', () => {
  const w = createWorld({ seed: 's', epoch: 0, rules: { bell: {
    at: 0, occurrenceKey({ data, time }) { assert.equal(data, undefined); return time },
    data: ({ random }) => random('pitch')
  } } })
  const [bell] = w.events(0, DAY)
  assert.equal(typeof bell.data, 'number')
  assert.deepEqual(w.events(0, DAY), [bell])
  for (const occurrenceKey of [false, async () => 'Ada']) {
    assert.throws(() => cafe(['Ada'], { occurrenceKey }), /occurrenceKey/)
  }
  for (const key of ['', null, false, {}, NaN, 1.5, 2 ** 53, Promise.resolve('Ada')]) {
    assert.throws(() => cafe(['Ada'], { occurrenceKey: () => key, chance: 0 }).at(noon), /occurrenceKey/)
  }
})

test('forecasts, restores, rewinds and revision changes preserve the right visit IDs', () => {
  const plan = ({ after }) => {
    after('lunch', 0, { who: 'Ada' })
    after('lunch', 10, { who: 'Bea' })
  }
  const make = (rule, opts) => cafe([], rule, { plan, ...opts })
  const w = make()
  const initial = w.at(0)
  const cp = JSON.parse(JSON.stringify(w.save()))
  const forecast = w.next('lunch', { within: 10 })
  const resumed = make()
  assert.equal(resumed.restore(cp), true)
  assert.deepEqual(resumed.at(10), w.at(10))
  assert.deepEqual(resumed.save(), w.save())
  assert.deepEqual(w.events(10, 11), [forecast])
  assert.deepEqual(w.at(0), initial)
  const legacy = make({ occurrenceKey: undefined })
  assert.deepEqual(legacy.inspectCheckpoint(cp), { ok: false, reason: 'definition' })
  const before = legacy.at(0)
  const old = legacy.save()
  assert.equal(w.restore(old), false)
  const updated = make({}, { checkpoints: { ...checkpoints, revision: '2' } })
  updated.migrate(old, { from: '1' })
  assert.deepEqual(updated.at(0), before)
  assert.equal(updated.at(10).active[1].id, forecast.id)
})
