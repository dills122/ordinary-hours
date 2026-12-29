import assert from 'node:assert/strict'
import * as pinned from 'ordinary-hours-pinned'
import * as current from 'ordinary-hours'
import * as testing from 'ordinary-hours/testing'

assert.deepEqual(Object.keys(testing), ['compare'])
assert.equal('compare' in current, false)
assert.equal('worldTime' in current, false)
const before = { ...pinned, version: 'alpha.7' }
const after = { ...current, version: 'candidate' }
const seed = 'Sidewalk'
const samples = {
  world: { seed, epoch: 0, dayLength: 100, checkpoints: { key: 'street', revision: '1' } },
  times: [99, 100, 99],
  history: {
    seed, key: 'guests', revision: '1',
    initial: () => ({}),
    step: (_, day) => day === 0 ? ['Ada'] : ['Ada', 'Bea']
  },
  days: [0, 1],
  visible: ({ record }) => record
}
const report = testing.compare(before, after, samples)
assert.deepEqual(report.unsupported, [])
assert.deepEqual(report.empty, ['logs'])
assert.equal(report.counts.events, 0)
assert.equal(report.counts.visible, 3)
assert.equal(report.counts.restoredVisible, 3)

// Simulate a candidate losing a guest only after loading a history save.
function createHistory(options) {
  const history = current.createHistory(options)
  let resumed = false
  return {
    ...history,
    restore(point) {
      resumed = history.restore(point)
      return resumed
    },
    at(day) { return resumed && day === 1 ? ['Ada'] : history.at(day) }
  }
}
assert.throws(() => testing.compare(before, { ...after, createHistory }, samples),
  /world restore time 100 visible\[1\] expected 'Bea', observed <missing>/)
assert.throws(() => testing.compare(before, { ...after, visible() { throw new Error('no cast') } }, samples),
  { code: 'regression' })
