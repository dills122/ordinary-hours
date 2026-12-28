import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as original } from 'living-timeline-alpha1'
import { createWorld, recurring, overnight, seasonalTransition } from '../src/index.js'
import { check, names } from './check.js'

test('recurring offsets agree with a tick scan and can be iterated again', () => {
  check(fc.property(fc.nat(1000), fc.nat(150), fc.integer({ min: 1, max: 160 }), (from, span, every) => {
    const offsets = recurring({ from, until: from + span, every })
    const expected = []
    for (let i = 0; i < span; i++) if (i % every === 0) expected.push(from + i)
    assert.deepEqual([...offsets], expected)
    assert.deepEqual([...offsets], expected)
    if (expected.length > 1) {
      assert.throws(() => recurring({ from, until: from + span, every, limit: expected.length - 1 }), RangeError)
    }
  }))
})

test('overnight membership and progress follow the originating day through a rewind', () => {
  check(fc.property(fc.integer({ min: 1, max: 48 }), fc.nat(500), fc.nat(500), fc.nat(200), (dayLength, a, b, tick) => {
    const start = a % dayLength, end = b % (start + 1)
    const w = createWorld({ seed: 'night', epoch: -1, dayLength, rules: { night: overnight(start, end, dayLength) } })
    for (const t of [tick % (dayLength * 4), dayLength, start, dayLength + end, dayLength + start]) {
      const active = w.at(t - 1).active
      const d = Math.floor(t / dayLength), hour = t % dayLength
      const on = hour >= start || (d > 0 && hour < end)
      assert.equal(active.length, Number(on))
      if (on) {
        const origin = hour >= start ? d : d - 1
        assert.equal(active[0].start, origin * dayLength + start - 1)
        assert.equal(active[0].end, (origin + 1) * dayLength + end - 1)
        assert.equal(active[0].progress, (t - origin * dayLength - start) / (dayLength - start + end))
      }
    }
  }))
})

test('fixed cycles match explicit seasons before and after the origin', () => {
  check(fc.property(fc.integer({ min: 2, max: 128 }), fc.nat(256), fc.nat(256), fc.nat(256), fc.nat(256),
    fc.integer({ min: -5000, max: 5000 }), (period, a, b, c, d, time) => {
      const start = a % period, span = 1 + b % (period - 1), end = (start + span) % period
      const fadeIn = c % (span + 1), fadeOut = d % (span - fadeIn + 1)
      const options = { period, start, end, fadeIn, fadeOut }
      const last = start + Math.floor((time - start) / period) * period
      let x = 0
      if (time < last + span) {
        x = Math.min(1, fadeIn ? (time - last) / fadeIn : 1, fadeOut ? (last + span - time) / fadeOut : 1)
      }
      const result = seasonalTransition(time, options)
      assert.ok(result >= 0 && result <= 1)
      assert.ok(Math.abs(result - (3 * x ** 2 - 2 * x ** 3)) < 1e-12)
      assert.equal(result, seasonalTransition(time - 7 * period, options))
    }))
})

test('invalid durations never silently coerce to a schedule', () => {
  const bad = fc.anything().filter(value => !Number.isSafeInteger(value) || value < 1)
  check(fc.property(bad, value => {
    assert.throws(() => recurring({ every: value }), RangeError)
    // undefined is a valid default for dayLength and period.
    if (value !== undefined) {
      assert.throws(() => overnight(0, 0, value), RangeError)
      assert.throws(() => seasonalTransition(0, { start: 0, end: 1, period: value }), RangeError)
    }
  }))
})

test('generated reads, log queries and checkpoint restarts match hand-written alpha.1 plans', () => {
  check(fc.property(names, fc.integer({ min: 3, max: 9 }), fc.array(fc.nat(95), { minLength: 2, maxLength: 8 }),
    (seed, every, times) => {
      const common = { seed, epoch: 0, dayLength: 16, initial: { visits: 0 } }
      const ferry = { chance: .8, duration: [1, 4], end({ state }) { state.visits++ } }
      const baseline = original({ ...common,
        rules: { ferry, watch: { at: 12, duration: 8 } },
        plan({ after, random }) {
          for (let at = 0; at < 16; at += every) after('ferry', at, random('boat/' + at))
        }
      })
      const timesOfDay = recurring({ every, until: 16 })
      const options = { ...common, checkpoints: { key: 'boats', revision: '1' },
        rules: { ferry, watch: overnight(12, 4, 16) },
        plan({ after, random }) {
          for (const at of timesOfDay) after('ferry', at, random('boat/' + at))
        }
      }
      let w = createWorld(options)
      for (const t of times) {
        assert.deepEqual(w.at(t), baseline.at(t))
        if (t % 3 === 0) w = createWorld({ ...options, checkpoint: JSON.parse(JSON.stringify(w.save())) })
        if (t % 3 === 1) assert.deepEqual(w.events(t, t + 17), baseline.events(t, t + 17))
      }
    }))
})
