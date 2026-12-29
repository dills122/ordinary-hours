import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { createHistory } from '../src/index.js'
import { check } from './check.js'

// A courier visits on the first day and every period days thereafter.
// The oracle counts deliveries directly, including for negative start dates.
function expected({ start, period }, day) {
  const days = day - start + 1
  return { days, deliveries: Math.ceil(days / period) }
}

function open(real, keep) {
  return createHistory({
    key: 'courier', seed: 'North', revision: '1', start: real.start, keep,
    initial: () => ({ days: 0, deliveries: 0 }),
    step(state, day) {
      real.steps++
      if (state.days % real.period === 0) state.deliveries++
      state.days++
      if (day === real.fail) throw new Error('interrupted after mutation')
      return { day, ...state }
    }
  })
}

function observe(model, real) {
  const { history, steps } = real
  assert.equal(history.day, model.day)
  assert.deepEqual(history.state, expected(model, model.day))
  assert.equal(history.size, model.day - model.first + 1)
  for (let day = model.first; day <= model.day; day++) {
    assert.deepEqual(history.at(day), { day, ...expected(model, day) })
  }
  assert.equal(real.steps, steps, 'retained records need no replay')
}

function save(model, real) {
  model.saved = { day: model.day, first: model.first }
  real.point = real.history.save()
  assert.equal(real.point.first, model.first)
  assert.equal(real.point.day, model.day)
}

class Command {
  constructor(kind, n) { this.kind = kind; this.n = n }
  toString() { return this.kind + '(' + this.n + ')' }
  check(m) { return this.kind !== 'failPast' || m.first > m.start }
  run(m, r) {
    const n = this.n
    if (this.kind === 'save') {
      save(m, r)
    } else if (this.kind === 'restore') {
      // A wider window cannot bring back records that the saved history evicted.
      m.keep = 1 + n % 8
      const fresh = open(r, m.keep)
      const point = structuredClone(r.point)
      assert.equal(fresh.restore({ ...point, records: point.records.slice(1) }), false)
      assert.equal(fresh.day, null)
      assert.equal(fresh.restore(point), true)
      point.state.days = -1
      point.records.at(-1).days = -1
      r.history = fresh
      m.day = m.saved.day
      m.first = Math.max(m.saved.first, m.day - m.keep + 1)
    } else if (this.kind === 'failPast') {
      // Begin without any cached rewinds so the old day must run a step.
      const fresh = open(r, m.keep)
      assert.equal(fresh.restore(r.history.save()), true)
      r.history = fresh
      const day = m.start + n % (m.first - m.start)
      r.fail = day
      assert.throws(() => fresh.at(day), /interrupted/)
      r.fail = undefined
      observe(m, r)
      assert.deepEqual(fresh.at(day), { day, ...expected(m, day) })
    } else if (this.kind === 'rewind') {
      const day = m.day - n % (m.day - m.start + 1)
      assert.deepEqual(r.history.at(day), { day, ...expected(m, day) })
    } else {
      const day = m.day + 1 + n
      if (this.kind === 'failLive') {
        r.fail = m.day + 1 + Math.floor(n / 2)
        assert.throws(() => r.history.at(day), /interrupted/)
        r.fail = undefined
        assert.equal(r.history.day, null)
        assert.equal(r.history.size, 0)
        assert.throws(() => r.history.save(), /read/)
        m.first = m.start
      }
      assert.deepEqual(r.history.at(day), { day, ...expected(m, day) })
      m.day = day
      m.first = Math.max(m.first, day - m.keep + 1)
    }
    observe(m, r)
  }
}

test('host history survives changing retention, failed steps and retries from older saves', () => {
  const config = fc.record({
    start: fc.integer({ min: -30, max: 30 }), period: fc.integer({ min: 1, max: 9 }),
    keep: fc.integer({ min: 1, max: 8 })
  })
  const action = fc.tuple(fc.constantFrom('advance', 'rewind', 'save', 'restore', 'failLive', 'failPast'),
    fc.nat(30)).map(([kind, n]) => new Command(kind, n))
  const sequence = fc.array(action, { minLength: 1, maxLength: 24, size: 'max' })
  check(fc.property(config, sequence, (options, commands) => {
    const { start, keep } = options
    const model = { ...options, day: start + keep, first: start + 1 }
    const real = { ...options, steps: 0 }
    real.history = open(real, keep)
    real.history.at(model.day)
    save(model, real)
    fc.modelRun(() => ({ model, real }), commands)
  }))
})
