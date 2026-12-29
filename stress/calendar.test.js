import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { DAY, HOUR, MINUTE } from '../src/index.js'
import { rollingVisits, joinStarts, detroitDepartures } from '../examples/calendar.js'
import { check } from './check.js'

const width = 3 * MINUTE
const visit = fc.record({ minute: fc.integer({ min: -9, max: 12 }), length: fc.nat(9) })
const seek = fc.record({ from: fc.integer({ min: -6, max: 9 }), step: fc.nat(width) })

test('rolling seeks and joins agree with one ordered list of visits, including ties', () => {
  check(fc.property(fc.array(visit, { maxLength: 24 }), fc.array(seek, { minLength: 2, maxLength: 8 }),
    (visits, moves) => {
      const all = visits.map(({ minute, length }, index) => ({
        data: { index }, start: minute * MINUTE, end: (minute + length) * MINUTE
      })).sort((a, b) => a.start - b.start)
      const street = rollingVisits({
        seed: 'street', longest: 9 * MINUTE,
        plan({ time, after }) {
          for (const v of all) {
            if (time <= v.start && v.start < time + width) after('visit', v.start - time, v.data, v.end - v.start)
          }
        }
      })
      const plain = ({ id, type, ...row }) => row
      for (const { from, step } of moves) {
        const t = from * MINUTE
        const left = street.at(t), right = street.at(t + step)
        const joined = joinStarts(left, right)
        assert.deepEqual(joined.map(plain), all.filter(v => t <= v.start && v.start < t + step + width))
        assert.equal(new Set(joined.map(e => e.id)).size, joined.length)
        const now = t + step
        const active = all.filter(v => v.start <= now && now < v.end)
        assert.deepEqual(right.active.map(plain), active.map(v => ({
          ...v, progress: (now - v.start) / (v.end - v.start)
        })))
        assert.ok(street.size <= 5)
        const before = structuredClone(right)
        for (const e of right.starts) e.data.index = -1
        assert.deepEqual(street.at(t + step), before)
      }
    }))
})

test('Detroit departures match a UTC scan with the two known 2026 offset changes', () => {
  const spring = Date.UTC(2026, 2, 8, 7), autumn = Date.UTC(2026, 10, 1, 6)
  const west = t => t >= spring && t < autumn ? 4 * HOUR : 5 * HOUR
  const date = fc.oneof(fc.nat(364), fc.constantFrom(66, 304))
  check(fc.property(date, day => {
    const midnight = Date.UTC(2026, 0, 1 + day)
    const start = midnight + west(midnight), end = midnight + DAY + west(midnight + DAY)
    const expected = []
    for (let t = start; t < end; t += MINUTE) {
      const local = t - west(t) - midnight
      if (local === 90 * MINUTE || local === 150 * MINUTE) expected.push(t)
    }
    assert.deepEqual(detroitDepartures('park', start, end).map(e => e.start), expected)
  }))
})
