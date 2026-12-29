import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { worldTime } from 'ordinary-hours/helpers'
import { createWorld } from '../src/index.js'
import { check } from './check.js'

test('fixed-rate integer clocks agree with exact arithmetic up to both safe boundaries', () => {
  const instant = fc.oneof(fc.maxSafeInteger(), fc.integer(), fc.constant(0))
  const max = BigInt(Number.MAX_SAFE_INTEGER)
  check(fc.property(instant, instant, fc.integer({ min: 1, max: 720 }), (epoch, now, speed) => {
    const span = BigInt(now) - BigInt(epoch)
    const ticks = span * BigInt(speed)
    const expected = BigInt(epoch) + ticks
    const read = () => worldTime({ epoch, speed }, now)
    if (span < 0n || ticks > max || expected > max) assert.throws(read, RangeError)
    else assert.equal(read(), Number(expected))
  }))
})

class ClockRead {
  constructor(kind, offset) { Object.assign(this, { kind, offset }) }
  check() { return true }
  toString() { return this.kind + '(' + this.offset + ')' }
  run(model, real) {
    const { kind, offset } = this
    const { epoch, quarters } = model
    const world = real.world
    real.now = epoch + offset
    if (kind === 'reject') {
      real.now = epoch - 1
      assert.throws(() => world.at(), RangeError)
    } else if (kind === 'resume') {
      const next = real.open()
      assert.equal(next.restore(structuredClone(world.save())), true)
      real.world = next
      next.at(model.time)
    } else {
      const explicit = kind === 'explicit'
      model.time = epoch + (explicit ? offset : Math.floor(offset * quarters / 4))
      const frame = explicit ? world.at(epoch + offset) : world.at()
      assert.equal(frame.time, model.time)
      assert.equal(frame.day, Math.floor((model.time - epoch) / 10))
    }
    assert.equal(real.world.save().time, model.time)
    const nextBell = epoch + (Math.floor((model.time - epoch) / 10) + 1) * 10
    assert.equal(real.world.next('bell', { within: 10 }).start, nextBell)
  }
}

test('fractional clock reads survive scrubbing, explicit overrides, failed reads and restores', () => {
  const action = fc.tuple(fc.constantFrom('wall', 'explicit', 'reject', 'resume'), fc.nat(100))
    .map(args => new ClockRead(...args))
  const commands = fc.commands([action], { maxCommands: 15, replayPath: process.env.FC_REPLAY_PATH })
  check(fc.property(fc.integer(), fc.integer({ min: 1, max: 32 }), commands, (epoch, quarters, steps) => {
    const options = { epoch, speed: quarters / 4 }
    const real = { now: epoch, open: () => createWorld({
      epoch, seed: 'Shift', dayLength: 10, clock: () => worldTime(options, real.now),
      checkpoints: { key: 'shift', revision: '1' }, rules: { bell: { at: 0 } }
    }) }
    real.world = real.open()
    real.world.at()
    fc.modelRun(() => ({ model: { epoch, quarters, time: epoch }, real }), steps)
  }))
})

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
