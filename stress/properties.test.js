import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const nat = max => fc.integer({ min: 0, max })
const window = max => fc.tuple(nat(max), nat(max)).map(([a, b]) => [Math.min(a, b), Math.max(a, b)])
const epoch = fc.oneof(fc.integer(), fc.constant(Date.UTC(2026, 0, 1)), fc.constant(-1234))
const duration = window(50)

test('random timelines obey event windows, cooldown, replay and split-log invariants', () => {
  check(fc.property(names, names, epoch, window(15), duration, nat(32), nat(10), nat(128),
    (seed, type, origin, at, duration, cooldown, odds, cut) => {
      const options = {
        seed, epoch: origin, dayLength: 16, initial: { starts: 0, ends: 0 },
        rules: { [type]: {
          at, duration, cooldown, chance: odds / 10,
          data: ({ random }) => ({ draw: random('weight') }),
          start({ state }) { state.starts++ },
          end({ state }) { state.ends++ }
        } }
      }
      const a = createWorld(options), b = createWorld(options)
      const mid = origin + cut, stop = origin + 129
      const all = a.events(origin, stop)
      assert.deepEqual([...b.events(origin, mid), ...b.events(mid, stop)], all)
      assert.equal(new Set(all.map(e => e.id)).size, all.length)
      if (odds === 0) assert.deepEqual(all, [])
      if (odds === 10 && cooldown === 0) assert.ok(all.length >= 8)
      let prev = -Infinity
      for (const e of all) {
        const offset = (e.start - origin) % 16
        assert.ok(offset >= at[0] && offset <= at[1])
        assert.ok(e.start - prev >= cooldown)
        assert.ok(e.end - e.start >= duration[0] && e.end - e.start <= duration[1])
        assert.ok(e.data.draw >= 0 && e.data.draw < 1)
        prev = e.start
      }
      a.at(stop - 1)
      const frame = a.at(mid)
      assert.deepEqual(frame, b.at(mid))
      assert.equal(frame.state.starts, all.filter(e => e.start <= mid).length)
      assert.equal(frame.state.ends, all.filter(e => e.end <= mid && e.end > e.start).length)
      assert.deepEqual(frame.active, all.filter(e => e.start <= mid && mid < e.end)
        .map(e => ({ ...e, progress: (mid - e.start) / (e.end - e.start) })))
      assert.deepEqual(a.at(stop - 1), b.at(stop - 1))
    }))
})

test('named draws stay invariant under unrelated rules, draws, reads and mutations', () => {
  check(fc.property(names, names, fc.jsonValue(), nat(45), (seed, key, payload, t) => {
    const options = {
      seed, epoch: 0, dayLength: 10,
      initial: ({ random }) => ({ nested: [payload, random(key)] }),
      rules: { a: { at: [0, 9], duration: [1, 20], data: ({ pick }) => ({ value: pick(key, [1, 2, 3]) }) } }
    }
    const a = createWorld(options)
    const b = createWorld({
      ...options, initial(ctx) { ctx.random('other'); return options.initial(ctx) },
      rules: { b: { at: 1 }, ...options.rules }
    })
    const frame = a.at(t)
    frame.state.nested.length = 0
    if (frame.active.length) frame.active[0].data.value = 'edited'
    const log = a.events(0, 60)
    log[0].data.value = 'edited'
    assert.deepEqual(a.at(t), b.at(t))
    assert.deepEqual(a.events(0, 60), b.events(0, 60).filter(e => e.type === 'a'))
  }))
})

test('continuous channels are bounded and interpolate between their own knots', () => {
  check(fc.property(names, names, epoch, fc.integer({ min: 1, max: 1_000_000 }), nat(1000),
    (seed, key, origin, period, n) => {
      const a = createWorld({ seed, epoch: origin,
        signals: ({ phase, drift }) => ({ wave: phase(period), air: drift(key, period) }) })
      const t = origin + n * period
      const start = a.at(t).signals, end = a.at(t + period).signals
      const mid = a.at(t + Math.floor(period / 2)).signals
      assert.equal(start.wave, 0)
      assert.equal(end.wave, 0)
      assert.ok(mid.wave >= 0 && mid.wave < 1)
      assert.ok(Math.min(start.air, end.air) <= mid.air && mid.air <= Math.max(start.air, end.air))
      assert.ok(mid.air >= 0 && mid.air <= 1)
      assert.deepEqual(a.at(t).signals, start)
    }))
})

test('malformed time values cannot poison a running cursor', () => {
  const bad = fc.oneof(fc.jsonValue(), fc.constantFrom(Infinity, NaN, -Infinity, 2 ** 53, -1, 0.5))
    .filter(x => !Number.isSafeInteger(x) || x < 0)
  check(fc.property(bad, (value) => {
    const a = createWorld({ seed: 'case', epoch: 0, rules: { sun: { at: 0, duration: 20 } } })
    const before = a.at(10)
    assert.throws(() => a.at(value), RangeError)
    assert.throws(() => a.events(0, value), RangeError)
    assert.deepEqual(a.at(10), before)
    for (const key of ['at', 'cooldown', 'duration']) {
      const def = { [key]: value }
      if (key !== 'cooldown' && Array.isArray(value) && value.length === 2 &&
        value.every(x => Number.isSafeInteger(x) && x >= 0) && value[0] <= value[1]) continue
      assert.throws(() => createWorld({ seed: 'case', epoch: 0, rules: { sun: def } }), RangeError)
    }
  }))
})

test('scheduled duration overrides preserve membership across overlapping intervals', () => {
  const entry = fc.record({ start: nat(60), length: nat(120) })
  check(fc.property(fc.array(entry, { maxLength: 16 }), nat(180), (entries, t) => {
    const w = createWorld({
      seed: 'studio', epoch: 0, rules: { visit: { duration: 17 } },
      plan({ after }) {
        entries.forEach(({ start, length }, id) => after('visit', start, id, length))
      }
    })
    const log = entries.map(({ start, length }, data) => ({ data, start, end: start + length }))
      .sort((a, b) => a.start - b.start)
    assert.deepEqual(w.events(0, 181).map(({ data, start, end }) => ({ data, start, end })), log)
    assert.deepEqual(w.at(t).active.map(e => e.data), log.filter(e => e.start <= t && t < e.end).map(e => e.data))
  }))
})
