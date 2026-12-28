import { test } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as previous } from 'living-timeline-alpha1'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const checkpoints = { key: 'test/island', revision: '1', keep: 4 }
const input = fc.record({
  seed: names, epoch: fc.oneof(fc.integer(), fc.constant(Date.UTC(2026, 0, 1))),
  duration: fc.nat(28), cooldown: fc.nat(17), weight: fc.nat(8),
  hour: fc.nat(9), wait: fc.integer({ min: 1, max: 38 })
})
function definitions({ seed, epoch, duration, cooldown, weight, hour, wait }) {
  return {
    seed, epoch, dayLength: 10,
    initial: ({ random }) => ({ n: 0, sum: random('initial'), parcels: [] }),
    plan({ day, after, pick }) {
      // Coinciding candidates share a type. Their index within the tie affects their ID.
      after('visit', hour, { id: day, slot: 0 }, duration)
      after('visit', hour, { id: day, slot: pick('letter', [1, 2, 3]) })
    },
    rules: {
      visit: {
        at: [0, 9], duration: [0, 22], chance: weight / 8, cooldown,
        when: ({ active }) => active.length < 8,
        data: ({ day, random }) => ({ id: day, slot: random('slot') }),
        start({ event, state, random, after }) {
          state.n++
          state.sum += random('tip')
          after('receipt', wait, event.id)
        },
        end({ state, event }) { state.parcels.push(event.data) }
      },
      receipt: { duration: 5, end({ state, random }) { state.sum += random('stamp') } },
      shift: { at: 0, duration: 10 }
    },
    signals: ({ drift, phase }) => ({ wind: drift('wind', 7), moon: phase(31) })
  }
}

test('alpha.1 tarball and alpha.2 default API agree on snapshots, events and errors', () => {
  check(fc.property(input, fc.array(fc.nat(100), { minLength: 2, maxLength: 9 }), (args, times) => {
    const options = definitions(args)
    const a = previous(options), b = createWorld(options)
    for (const t of times) assert.deepEqual(b.at(args.epoch + t), a.at(args.epoch + t))
    assert.deepEqual(b.events(args.epoch, args.epoch + 100), a.events(args.epoch, args.epoch + 100))
    for (const ctor of [previous, createWorld]) {
      const limited = ctor({ ...options, maxSteps: 6 })
      assert.throws(() => limited.at(args.epoch + 90), /maxSteps/)
      assert.throws(() => limited.events(args.epoch + 89, args.epoch + 90), /maxSteps/)
      assert.deepEqual(limited.at(args.epoch), a.at(args.epoch))
    }
  }))
})

test('serialized checkpoints survive repeated rewind, resume, mutation and history queries', () => {
  const command = fc.record({ offset: fc.nat(110), end: fc.nat(110), reload: fc.boolean() })
  check(fc.property(input, fc.array(command, { minLength: 4, maxLength: 10 }), (args, moves) => {
    const options = definitions(args), reference = previous(options)
    let world = createWorld({ ...options, checkpoints })
    for (const move of moves) {
      const time = args.epoch + move.offset
      const [from, to] = [time, args.epoch + move.end].sort((x, y) => x - y)
      const frame = world.at(time)
      assert.deepEqual(frame, reference.at(time))
      frame.state.parcels.length = 0
      frame.active.pop()
      const cp = JSON.parse(JSON.stringify(world.save()))
      assert.equal(world.restore({ ...cp, time: cp.time + 1 }), false)
      if (move.reload) {
        world = createWorld({ ...options, checkpoints, checkpoint: cp })
        assert.ok(world.restore(cp))
        cp.data = 'changed outside'
      }
      assert.deepEqual(world.at(time), reference.at(time))
      assert.deepEqual(world.events(from, to), reference.events(from, to))
      assert.deepEqual(world.at(time + 11), reference.at(time + 11))
    }
  }))
})

test('malformed checkpoint input has no effect on a live world', () => {
  check(fc.property(fc.jsonValue(), fc.nat(80), (bad, offset) => {
    const options = { epoch: -5, seed: 'day', dayLength: 3, rules: { test: { at: 0, duration: 4 } } }
    const w = createWorld({ ...options, checkpoints })
    w.at(offset)
    const cp = w.save()
    assert.equal(w.restore(bad), false)
    assert.equal(w.restore({ ...cp, data: cp.data + ' ' }), false)
    assert.equal(w.restore({ ...cp, identity: cp.identity + ' ' }), false)
    assert.deepEqual(w.at(offset + 5), previous(options).at(offset + 5))
  }))
})
