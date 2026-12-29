import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check } from './check.js'

test('clock bounds and day arithmetic agree with exact differences across the safe integer range', () => {
  const instant = fc.oneof(fc.maxSafeInteger(), fc.constantFrom(Number.MIN_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER))
  check(fc.property(instant, instant, fc.integer({ min: 1, max: 1000 }), (epoch, time, dayLength) => {
    const world = createWorld({ seed: 'clock', epoch, dayLength })
    // Safe endpoints can still be more than MAX_SAFE_INTEGER ticks apart.
    const elapsed = BigInt(time) - BigInt(epoch)
    if (elapsed < 0n) assert.throws(() => world.at(time), /before the epoch/)
    else if (elapsed > BigInt(Number.MAX_SAFE_INTEGER)) assert.throws(() => world.at(time), /time since epoch.*safe integer/)
    else {
      const frame = world.at(time)
      assert.equal(frame.day, Number(elapsed / BigInt(dayLength)))
      assert.equal(frame.dayProgress, Number(elapsed % BigInt(dayLength)) / dayLength)
    }
  }))
})

test('mixed invalid reads cannot move the cursor, alter a save or skip the next opening', async () => {
  const bad = fc.oneof(fc.integer().map(n => n + 0.5), fc.constantFrom(NaN, Infinity, -Infinity, 2 ** 53, -(2 ** 53)))
  const read = fc.record({ viaClock: fc.boolean(), async: fc.boolean(), time: bad })
  await check(fc.asyncProperty(fc.integer(), fc.nat(80), fc.array(read, { minLength: 1, maxLength: 8 }),
    async (epoch, offset, reads) => {
      let now = epoch + offset
      const w = createWorld({ seed: 'open', epoch, dayLength: 8, clock: () => now,
        checkpoints: { key: 'doors', revision: '1' }, initial: { openings: 0 },
        rules: { open: { at: 0, start({ state }) { state.openings++ } } }
      })
      w.at()
      const saved = w.save()
      for (const read of reads) {
        now = read.time
        const time = read.viaClock ? undefined : now
        if (read.async) await assert.rejects(w.atAsync(time), RangeError)
        else assert.throws(() => w.at(time), RangeError)
        assert.deepEqual(w.save(), saved)
      }
      const next = Math.floor(offset / 8) + 1
      now = epoch + next * 8
      assert.equal(w.next('open', { within: 8 }).start, now)
      assert.equal((await w.atAsync()).state.openings, next + 1)
    }))
})
