import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld as alpha4 } from 'ordinary-hours-alpha4'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const config = seed => ({
  seed, epoch: -19, dayLength: 24, initial: { n: 0 },
  checkpoints: { key: 'lamp', revision: '1', keep: 3 },
  rules: {
    frost: { at: [0, 23], duration: [3, 29], chance: 0.65, cooldown: 13,
      start({ state, after }) { after('bell', 2, { n: ++state.n }, 7) },
      end({ after }) { after('thaw', 1) } },
    bell: { when: ({ time }) => time % 3 !== 0, duration: 3 },
    thaw: { data: ({ state }) => ({ n: state.n }) }
  },
  plan({ after, day }) {
    after('bell', 0, { day })
    after('bell', 0, { day, second: true })
  },
  signals: ({ drift }) => ({ fog: drift('fog', 8) })
})

test('clock jumps, forecasts, saves and rollbacks agree with the shipped alpha.4', () => {
  const step = fc.record({
    offset: fc.nat(250), within: fc.nat(55),
    type: fc.constantFrom('frost', 'bell', 'thaw'), reload: fc.boolean()
  })
  check(fc.property(names, fc.array(step, { minLength: 2, maxLength: 12 }), (seed, moves) => {
    const options = config(seed)
    const legacy = alpha4(options)
    let now = options.epoch
    const current = () => createWorld({ ...options, clock: () => now })
    let w = current()
    for (const { offset, within, type, reload } of moves) {
      now = options.epoch + offset
      const frame = legacy.at(now)
      assert.deepEqual(w.at(), frame)
      const saved = legacy.save()
      assert.deepEqual(w.save(), saved)
      const expected = legacy.events(now + 1, now + within + 1).find(e => e.type === type) ?? null
      assert.deepEqual(w.next(type, { within }), expected)
      assert.deepEqual(w.save(), saved)
      assert.deepEqual(w.at(), frame)
      if (reload) {
        const copy = current(), rollback = alpha4(options)
        assert.deepEqual(copy.inspectCheckpoint(saved), { ok: true })
        assert.ok(copy.restore(JSON.parse(JSON.stringify(saved))))
        assert.ok(rollback.restore(JSON.parse(JSON.stringify(w.save()))))
        assert.deepEqual(copy.at(), rollback.at(now))
        assert.deepEqual(copy.at(now + 19), rollback.at(now + 19))
        w = copy
      }
    }
  }))
})

test('diagnostics and boolean restore agree on damaged and incompatible saves', () => {
  check(fc.property(names, fc.nat(100), fc.jsonValue(), (seed, offset, value) => {
    const options = config(seed)
    const w = createWorld(options)
    w.at(options.epoch + offset)
    const saved = w.save()
    for (const point of [value, saved, ...Object.keys(saved).map(k => ({ ...saved, [k]: value }))]) {
      const before = alpha4(options).restore(point)
      const next = createWorld(options)
      assert.equal(next.inspectCheckpoint(point).ok, before)
      assert.equal(next.restore(point), before)
    }
  }))
})
