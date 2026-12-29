import test from 'node:test'
import assert from 'node:assert/strict'
import * as source from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { farwell } from '../tools/compare-farwell.mjs'

const before = { ...source, version: 'before' }
const after = { ...source, version: 'after' }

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
    passed: ['frames', 'world restore', 'logs', 'records', 'history restore'], unsupported: []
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
