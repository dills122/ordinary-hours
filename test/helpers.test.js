import assert from 'node:assert/strict'
import test from 'node:test'
import * as hours from 'ordinary-hours'
import { worldTime } from 'ordinary-hours/helpers'

test('the fixed-rate clock scales only the elapsed time and leaves explicit reads alone', async () => {
  assert.equal('worldTime' in hours, false)
  const epoch = Date.parse('2026-01-01T00:00:00Z')
  const rate = Object.freeze({ epoch, speed: 24 })
  let now = epoch + hours.MINUTE
  const world = hours.createWorld({ seed: 'Pier', epoch, clock: () => worldTime(rate, now) })
  assert.equal(world.at().time, epoch + 24 * hours.MINUTE)
  assert.equal(world.at(epoch + 5).time, epoch + 5)
  now = epoch
  assert.equal((await world.atAsync()).time, epoch)
  assert.equal(worldTime({ epoch: -10, speed: 0.5 }, -7), -9)
  assert.equal(worldTime({ epoch: 0, speed: 1 }, Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER)
})

test('the clock rejects invalid rates, times before the epoch and unsafe intermediate spans', () => {
  const max = Number.MAX_SAFE_INTEGER
  for (const speed of [undefined, null, '2', NaN, Infinity, -1, 0]) {
    assert.throws(() => worldTime({ epoch: 0, speed }, 0), /speed/)
  }
  for (const instant of [undefined, NaN, '1', 1.5, Infinity, max + 1]) {
    assert.throws(() => worldTime({ epoch: instant, speed: 1 }, 2), /epoch/)
    assert.throws(() => worldTime({ epoch: 0, speed: 1 }, instant), /now/)
  }
  for (const [epoch, speed, now] of [[1, 0.5, 0], [-max, 0.5, 1], [-max, 2, 0],
    [max - 1, 2, max], [0, Number.MAX_VALUE, 2]]) {
    assert.throws(() => worldTime({ epoch, speed }, now), RangeError)
  }
})
