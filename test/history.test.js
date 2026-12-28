import test from 'node:test'
import assert from 'node:assert/strict'
import { createHistory } from '../src/index.js'

const setup = {
  seed: 'lake', key: 'harbor', revision: '1', start: -2, keep: 3,
  initial: () => ({ boats: new Map(), total: 0 }),
  step(state, day) {
    state.boats.set('next', day + 1)
    return { day, count: ++state.total }
  }
}

test('old reads do not rewind the host, and sequential old dates reuse their own cursor', () => {
  let steps = 0
  const h = createHistory({ ...setup, step(s, d) { steps++; return setup.step(s, d) } })
  assert.equal(h.at(100).count, 103)
  const state = h.state
  assert.equal(h.size, 3)
  assert.equal(h.at(98).count, 101)
  assert.equal(steps, 103)
  for (let n = 0; n < 40; n++) assert.equal(h.at(n).count, n + 3)
  assert.equal(steps, 145)
  assert.equal(h.state, state)
  assert.equal(h.state.total, 103)
  assert.equal(h.at(101).count, 104)
  assert.equal(h.at(-2).count, 1)
  assert.equal(h.day, 101)
  assert.throws(() => h.at(-3), RangeError)
})

test('one detached checkpoint restores state, maps and the retained window together', () => {
  const h = createHistory(setup)
  assert.throws(() => h.save(), /read/)
  h.at(16)
  const cp = h.save()
  h.at(18)
  const next = createHistory({ ...setup, maxSteps: 2, keep: 2 })
  assert.equal(next.restore(cp), true)
  cp.state.boats.clear()
  cp.records[2].count = -1
  assert.equal(next.state.boats.get('next'), 17)
  assert.equal(next.size, 2)
  assert.equal(next.at(16).count, 19)
  assert.equal(next.restore(cp), false)
  assert.throws(() => next.at(14), /maxSteps/)
  assert.throws(() => next.at(19), /maxSteps/)
  assert.equal(next.day, 16)
  assert.deepEqual(next.at(18), h.at(18))
})

test('mismatches and malformed restores cannot replace the initial state', () => {
  const h = createHistory(setup)
  h.at(4)
  const point = h.save()
  for (const option of [{ seed: 'other' }, { key: 'other' }, { revision: '2' }, { start: 1 },
    { hydrate() { throw Error('unreadable') } }]) {
    assert.equal(createHistory({ ...setup, ...option }).restore(point), false)
  }
  const fresh = createHistory(setup)
  for (const bad of [null, {}, { ...point, records: [] }, { ...point, day: -4 }, { ...point, state: null }]) {
    assert.equal(fresh.restore(bad), false)
  }
  assert.equal(fresh.at(4).count, 7)
  for (const option of [{keep:0},{start:1.5},{maxSteps:-1},{seed:''},{revision:''},{key:''}]) {
    assert.throws(() => createHistory({ ...setup, ...option }))
  }
})

test('a failed step invalidates partial state and retries deterministically', async () => {
  let fail = true
  const h = createHistory({ ...setup, step(s,d) {
    const value = setup.step(s,d)
    if (fail && d === 1) { fail = false; throw Error('interrupted') }
    return value
  } })
  assert.throws(() => h.at(2), /interrupted/)
  assert.throws(() => h.save(), /read/)
  assert.deepEqual(h.at(2), {day:2,count:5})
  assert.equal(await h.flush(), false)
  assert.equal(await createHistory(setup).load(), false)
  assert.throws(() => createHistory({ ...setup, step: async () => 1 }).at(0), /synchronous/)
})
