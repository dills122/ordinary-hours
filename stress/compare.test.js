import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { check } from './check.js'
import * as first from 'living-timeline-alpha1'
import * as previous from 'ordinary-hours-alpha6'
import * as pinned from 'ordinary-hours-alpha7'
import * as source from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { farwell } from '../tools/compare-farwell.mjs'

const current = { ...source, version: 'checkout' }

test('reordered and repeated reads count each instantaneous start exactly once in the sampled span', () => {
  const ticks = fc.array(fc.integer({ min: 0, max: 12 }), { minLength: 1, maxLength: 16 })
  check(fc.property(ticks, ticks, (times, starts) => {
    const world = { seed: 'bells', epoch: 0, rules: { bell: {} }, plan({ after }) {
      for (const time of starts) after('bell', time)
    } }
    const report = compare({ ...pinned, version: 'alpha.7' }, current, { world, times })
    const first = Math.min(...times), last = Math.max(...times)
    const total = starts.filter(time => first <= time && time < last).length
    assert.equal(report.counts.frames, times.length)
    assert.equal(report.counts.intervals, new Set(times).size - 1)
    assert.equal(report.counts.events, total)
    assert.equal(report.passed.includes('logs'), total > 0)
    assert.equal(report.empty.includes('logs'), first < last && total === 0)
    assert.equal(report.unsupported.includes('logs'), first === last)
  }))
})

for (const [version, runtime] of [['alpha.6', previous], ['alpha.7', pinned]]) {
  test('Farwell reads and restores the published ' + version + ' world and host history', () => {
    const report = compare({ ...runtime, version }, current, farwell())
    assert.deepEqual(report.unsupported, [])
    assert.deepEqual(report.empty, [])
    assert.deepEqual(report.passed, ['frames', 'world restore', 'logs', 'records', 'history restore'])
    assert.deepEqual(report.counts, {
      frames: 7, records: 5, intervals: 4, events: 2, visible: 0,
      saves: 2, restores: 2, restoredFrames: 7, restoredRecords: 5, restoredVisible: 0
    })
  })
}

test('alpha.1 can compare frames and logs without claiming to support saves or host history', () => {
  assert.deepEqual(compare({ ...first, version: 'alpha.1' }, current, farwell()), {
    passed: ['frames', 'logs'], unsupported: ['world restore', 'records', 'history restore'], empty: [],
    counts: {
      frames: 7, records: 0, intervals: 4, events: 2, visible: 0,
      saves: 0, restores: 0, restoredFrames: 0, restoredRecords: 0, restoredVisible: 0
    }
  })
})

test('a visible comparison that needs missing alpha.1 history is unsupported, never quiet', () => {
  const fixture = { ...farwell(), visible: ({ record }) => [record.lunches] }
  const report = compare({ ...first, version: 'alpha.1' }, current, fixture)
  assert.deepEqual(report.passed, ['frames', 'logs'])
  assert.deepEqual(report.empty, [])
  assert.ok(report.unsupported.includes('visible'))
  assert.equal(report.counts.visible, 0)
  assert.equal(report.counts.restoredVisible, 0)
})
