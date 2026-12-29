import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorld } from '../src/index.js'

const options = { seed: 'River', epoch: -10, checkpoints: { key: 'river', revision: '1' },
  rules: { lamp: { at: 4, duration: 5 } } }
const range = message => ({ name: 'RangeError', message })

test('fractional, non-finite and unsafe timestamps name the field and unit without coercion', async () => {
  const poison = { [Symbol.toPrimitive]() { throw Error('unexpected coercion') } }
  for (const [value, reason] of [
    [0.5, 'integer milliseconds.*fractional'], [-11.5, 'integer milliseconds.*fractional'],
    [Infinity, 'finite.*milliseconds'], [NaN, 'finite.*milliseconds'],
    [2 ** 53, 'safe integer.*milliseconds'], [-(2 ** 53), 'safe integer.*milliseconds'],
    [poison, 'milliseconds'], [1n, 'milliseconds'], [Symbol(), 'milliseconds']
  ]) {
    const error = field => range(new RegExp('^' + field + ' .*' + reason))
    assert.throws(() => createWorld({ ...options, epoch: value }), error('epoch'))
    const w = createWorld({ ...options, clock: () => value })
    assert.throws(() => w.at(value), error('time'))
    await assert.rejects(w.atAsync(value), error('time'))
    assert.throws(() => w.at(), error('clock time'))
    await assert.rejects(w.atAsync(), error('clock time'))
    assert.throws(() => w.record('lamp', null, value), error('time'))
    assert.throws(() => w.trace(value, 10), error('from'))
    await assert.rejects(w.eventsAsync(0, value), error('to'))
  }
})

test('a valid earlier instant is distinct from an unsafe elapsed interval or forecast target', () => {
  const min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER
  const w = createWorld({ epoch: min })
  assert.equal(w.at(min).day, 0)
  assert.equal(w.at(0).time, 0)
  assert.throws(() => w.at(1), range(/time since epoch.*safe integer.*milliseconds/))
  assert.throws(() => createWorld({ epoch: max }).at(min), range(/time.*before the epoch.*milliseconds/))
  const future = createWorld({ epoch: max, rules: { lamp: {} } })
  future.at(max)
  assert.throws(() => future.next('lamp', { within: 1 }), range(/forecast time.*safe integer.*milliseconds/))
})

test('bad clock reads leave an active visit and save intact, and explicit reads bypass the clock', async () => {
  let calls = 0
  const w = createWorld({ ...options, clock() { calls++; return -11 } })
  const frame = w.at(-5), saved = w.save()
  assert.equal(frame.active.length, 1)
  assert.throws(() => w.at(), range(/before the epoch.*-10 milliseconds/))
  await assert.rejects(w.atAsync(), range(/before the epoch.*-10 milliseconds/))
  assert.throws(() => w.events(-10, -11), range(/to.*before the epoch/))
  assert.throws(() => w.events(-5, -6), range(/to.*from.*milliseconds/))
  assert.deepEqual(w.save(), saved)
  assert.deepEqual(await w.atAsync(-5), frame)
  assert.equal(calls, 2)
})
