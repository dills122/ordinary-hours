import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY } from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { attempt, pair } from '../tools/outcomes.mjs'

const fail = error => () => { throw error }

test('attempt labels individual setup failures and retains the original cause', () => {
  const point = { time: 10 }
  assert.equal(attempt('save', () => point), point)
  const original = new Error('invalid point')
  assert.throws(() => attempt('restore', fail(original)), error => {
    assert.equal(error.cause, original)
    assert.match(error.message, /restore.*invalid point/)
    return true
  })
  assert.throws(() => attempt('save', async () => point), /save.*must be synchronous/)
})

test('pair preserves successful values and distinguishes thrown values from returns', () => {
  const item = new Map()
  const [a, b] = pair('read', () => undefined, () => item)
  assert.equal(a, undefined)
  assert.equal(b, item)
  assert.throws(() => pair('read', () => undefined, fail(undefined)),
    { code: 'regression', message: /baseline returned.*candidate threw.*undefined/ })
  assert.throws(() => pair('read', fail('missing'), () => 0),
    { code: 'baseline-only', message: /baseline threw.*missing.*candidate returned/ })
  assert.throws(() => pair('read', fail(null), fail(false)), { code: 'different-failures' })
  assert.throws(() => pair('read', () => 1, async () => 1),
    { code: 'regression', message: /must be synchronous/ })
})

test('pair compares error names and messages, preserving both original failures', () => {
  const original = new RangeError('too early')
  for (const changed of [new TypeError('too early'), new RangeError('too late')]) {
    assert.throws(() => pair('read', fail(original), fail(changed)), error => {
      assert.equal(error.code, 'different-failures')
      assert.equal(error.cause.baseline, original)
      assert.equal(error.cause.candidate, changed)
      return true
    })
  }
  assert.throws(() => pair('read', fail(original), fail(new RangeError('too early'))),
    { code: 'shared-failure', message: /baseline threw RangeError: too early.*candidate threw RangeError: too early/ })
})

const world = { seed: 'Pier', epoch: 0 }
const times = [0, 399, 400, DAY, 0]

test('compare samples the candidate even when the baseline frame throws, then stops', () => {
  const calls = []
  const runtime = version => ({ version, createWorld: options => createWorld({
    ...options,
    signals({ time }) {
      calls.push([version, time])
      if (version === 'old' && time === 399) throw new RangeError('before opening')
      return {}
    }
  }) })
  assert.throws(() => compare(runtime('old'), runtime('new'), { world, times }),
    { code: 'baseline-only', message: /old.*new.*Pier.*frames time 399.*RangeError: before opening/ })
  assert.deepEqual(calls, [['old', 0], ['new', 0], ['old', 399], ['new', 399]])
})

test('a candidate-only crash on the restored rewind names the failing sample', () => {
  const visits = []
  const candidate = { version: 'new', createWorld(options) {
    const timeline = createWorld(options)
    let resumed = false
    return { ...timeline,
      restore(point) { resumed = timeline.restore(point); return resumed },
      at(time) {
        if (resumed) {
          visits.push(time)
          if (time === 0 && visits.length > 1) throw new RangeError('rewind failed')
        }
        return timeline.at(time)
      }
    }
  } }
  const checkpoints = { key: 'Pier', revision: '1' }
  assert.throws(() => compare({ version: 'old', createWorld }, candidate, { world: { ...world, checkpoints }, times }),
    { code: 'regression', message: /old.*new.*Pier.*world restore.*time 0.*RangeError: rewind failed/ })
  assert.deepEqual(visits, times)
})

test('compare reports a shared log failure at the first failing interval', () => {
  const runtime = version => ({ version, createWorld(options) {
    const timeline = createWorld(options)
    return { ...timeline, events(from, to) {
      if (from === 399) throw new Error('log missing')
      return timeline.events(from, to)
    } }
  } })
  assert.throws(() => compare(runtime('old'), runtime('new'), { world, times }),
    { code: 'shared-failure', message: /old.*new.*Pier.*logs \[399, 400\).*log missing/ })
})
