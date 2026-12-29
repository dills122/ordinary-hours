import test from 'node:test'
import assert from 'node:assert/strict'
import * as source from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { farwell } from '../tools/compare-farwell.mjs'

const before = { ...source, version: 'before' }
const after = { ...source, version: 'after' }
const zero = {
  frames: 0, records: 0, intervals: 0, events: 0, visible: 0,
  saves: 0, restores: 0, restoredFrames: 0, restoredRecords: 0, restoredVisible: 0
}

test('the alpha.7 Farwell control survives rewinds, midnight and both kinds of restore', () => {
  const fixture = farwell()
  const noon = fixture.times[0]
  const visits = options => source.createWorld(options).at(noon).active
    .map(e => [e.id, e.data.who, e.end - e.start])
  assert.deepEqual(visits(fixture.world), [
    ['43200000/0/lunch', 'Ada', 2735124], ['43200000/1/lunch', 'Bea', 2284023]
  ])
  assert.deepEqual(visits(farwell(['Cal', 'Ada', 'Bea']).world).slice(1), [
    ['43200000/1/lunch', 'Ada', 2284023], ['43200000/2/lunch', 'Bea', 2969664]
  ])
  assert.deepEqual(compare(before, after, fixture), {
    passed: ['frames', 'world restore', 'logs', 'records', 'history restore'], unsupported: [], empty: [],
    counts: {
      ...zero, frames: 7, records: 5, intervals: 4, events: 2,
      saves: 2, restores: 2, restoredFrames: 7, restoredRecords: 5
    }
  })
})

test('repeated reads count as samples, with one instant on the seam and none at the final edge', () => {
  const world = { seed: 'bells', epoch: 0, rules: { noon: { at: 3 }, close: { at: 4 } } }
  assert.deepEqual(compare(before, after, { world, times: [3, 4, 0, 3] }), {
    passed: ['frames', 'logs'], unsupported: ['world restore'], empty: [],
    counts: { ...zero, frames: 4, intervals: 2, events: 1 }
  })
})

test('a repeated instant gives no log interval to check', () => {
  const world = { seed: 'quiet', epoch: 0 }
  assert.deepEqual(compare(before, after, { world, times: [0, 0] }), {
    passed: ['frames'], unsupported: ['world restore', 'logs'], empty: [],
    counts: { ...zero, frames: 2 }
  })
})

test('quiet logs and empty visible arrays count as sampled but stay separate from passes', () => {
  const world = { seed: 'quiet', epoch: 0, checkpoints: { key: 'garden', revision: '1' } }
  const report = compare(before, after, { world, times: [1, 0, 1], visible: ({ frame }) => frame.active })
  assert.deepEqual(report.passed, ['frames', 'world restore'])
  assert.deepEqual(report.unsupported, [])
  assert.deepEqual(report.empty.sort(), ['logs', 'visible'])
  assert.deepEqual(report.counts, {
    ...zero, frames: 3, intervals: 1, visible: 3, saves: 1, restores: 1, restoredFrames: 3, restoredVisible: 3
  })
})

test('history-only visibility counts each requested day and its restored sample', () => {
  const { history } = farwell()
  const report = compare(before, after, {
    history, days: [4, 4, 7, 0], visible: ({ record }) => [record.lunches]
  })
  assert.deepEqual(report.passed.sort(), ['history restore', 'records', 'visible'])
  assert.deepEqual(report.empty, [])
  assert.deepEqual(report.unsupported, [])
  assert.deepEqual(report.counts, {
    ...zero, records: 4, visible: 4, saves: 1, restores: 1, restoredRecords: 4, restoredVisible: 4
  })
})

test('empty buffers and objects are flagged, while a visible zero is a value', () => {
  const fixture = { world: { seed: 'empty', epoch: 0 }, times: [0] }
  for (const value of [{}, new Uint8Array(), new Map(), new Set(), '', null]) {
    const report = compare(before, after, { ...fixture, visible: () => value })
    assert.deepEqual(report.empty, ['visible'])
  }
  assert.deepEqual(compare(before, after, { ...fixture, visible: () => 0 }).empty, [])
})

test('visible output requires both selectors and cannot hide a raw mismatch', () => {
  const fixture = farwell()
  const visible = () => ['Ada']
  assert.throws(() => compare({ ...before, visible }, after, fixture), /visible function for both/)
  assert.throws(() => compare(before, { ...after, visible: async () => [] }, { ...fixture, visible }),
    { code: 'regression', message: /synchronous/ })
  const edited = { ...after, createWorld: () => source.createWorld(farwell(['Cal', 'Ada', 'Bea']).world) }
  assert.throws(() => compare(before, edited, { ...fixture, visible }), /frames time 43200000.active\[0\].data.who/)
})

test('a combined fixture samples visible output on the world clock, including quiet frames', () => {
  const { world, history } = farwell()
  const times = [0, 12 * source.HOUR, source.DAY]
  const visible = ({ frame }) => frame.active
  const report = compare({ ...before, visible }, { ...after, visible }, { world, times, history, days: [0, 1] })
  assert.ok(report.passed.includes('visible'))
  assert.deepEqual(report.empty, [])
  assert.deepEqual(report.counts, {
    frames: 3, records: 2, intervals: 2, events: 2, visible: 3,
    saves: 3, restores: 3, restoredFrames: 3, restoredRecords: 2, restoredVisible: 3
  })
})

test('a content change reports the first differing sample with both versions and values', () => {
  const edited = { ...after, createWorld: () => source.createWorld(farwell(['Cal', 'Ada', 'Bea']).world) }
  assert.throws(() => compare(before, edited, farwell()),
    /before.*after.*Farwell.*time 43200000.*active\[0\].data.who.*expected 'Ada'.*observed 'Cal'/)
})

test('compare detects a changed instantaneous event, even when every frame matches', () => {
  const world = { seed: 'X', epoch: 0, rules: { bell: { at: 3 } } }
  const silent = { ...after, createWorld: () => source.createWorld({ ...world, rules: {} }) }
  assert.throws(() => compare(before, silent, { world, times: [0, 3, 4] }), /logs.*\[3, 4\)/)
})

test('a refused checkpoint is a failure with a reason, and the save is passed by copy', () => {
  let original
  const saving = { ...before, createWorld(options) {
    const world = source.createWorld(options)
    return { ...world, save: () => (original = world.save()) }
  } }
  const changed = { ...after, createWorld(options) {
    const world = source.createWorld({ ...options, checkpoints: { ...options.checkpoints, revision: '2' } })
    return { ...world, restore(point) {
      const accepted = world.restore(point)
      point.time = -1
      return accepted
    } }
  } }
  assert.throws(() => compare(saving, changed, farwell()), /world restore.*revision/)
  assert.equal(original.time, 43200000)
})

test('detects divergence after a successful history restore', () => {
  const changed = { ...after, createHistory(options) {
    return source.createHistory({ ...options, hydrate(state) {
      state.lunches++
      return state
    } })
  } }
  assert.throws(() => compare(before, changed, farwell()), /history restore.*day 5.*lunches/)
})
