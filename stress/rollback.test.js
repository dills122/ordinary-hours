import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld } from '../src/index.js'
import { check, names } from './check.js'

const checkpoints = { key: 'letters', revision: '1' }
const badVerdict = fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.constant([]), fc.constant({}))

test('a rewound save accepts a matching journal extension and refuses divergent or malformed inputs', () => {
  const entry = fc.record({ delay: fc.nat(3), label: names })
  check(fc.property(fc.array(entry, { minLength: 2, maxLength: 12 }), fc.nat(11), fc.nat(11),
    (entries, cut, index) => {
      const options = { seed: 'Post', epoch: 0, checkpoints, initial: { labels: [] },
        rules: { post: { start({ state, event }) { state.labels.push(event.data.label) } } } }
      const original = createWorld(options)
      let time = 0
      for (const { delay, label } of entries) original.record('post', { label }, time += delay)
      const deeds = original.deeds
      const rewind = deeds[cut % deeds.length].time
      original.at(rewind)
      const point = original.save()
      const extended = [...deeds, {
        id: 'deed/' + (deeds.length + 1), type: 'post', time, data: { label: 'extra' }
      }]
      const copy = createWorld({ ...options, deeds: extended, checkpoint: point })
      assert.deepEqual(copy.at(time).state.labels, extended.map(e => e.data.label))

      const fork = structuredClone(extended)
      const i = index % deeds.length
      fork[i].data.label += '!'
      const other = createWorld({ ...options, deeds: fork })
      other.at(rewind)
      const before = other.save()
      assert.deepEqual(other.inspectCheckpoint(point), { ok: false, reason: 'deeds' })
      assert.equal(other.restore(point), false)
      assert.deepEqual(other.save(), before)
      assert.deepEqual(other.at(time).state.labels, fork.map(e => e.data.label))
      for (const bad of [{ id: 'deed/0' }, { time: -1 }, { type: 'absent' }, { extra: true }]) {
        assert.throws(() => createWorld({ ...options, deeds: deeds.with(i, { ...deeds[i], ...bad }) }), /deed/)
      }
    }))
})

test('invalid cancellation predicates roll back earlier edits, scheduled work and handoffs', () => {
  const fault = fc.constantFrom('throw', 'invalid', 'promise', 'rejection')
  check(fc.property(names, fc.integer({ min: 2, max: 8 }), fc.nat(7), fault, badVerdict,
    (seed, count, index, mode, invalid) => {
      const stop = index % count
      const failure = new Error('predicate interrupted')
      const world = createWorld({
        seed, epoch: 0, checkpoints, initial: { edits: 0, opened: 0 },
        plan({ after }) {
          after('route', 0)
          for (let i = 0; i < count; i++) after('letter', i + 2, { i })
        },
        rules: {
          route: { duration: 20, end({ handoff }) { handoff('open') } },
          open: { start({ state }) { state.opened++ } },
          letter: {},
          edit: { start({ active, state, event, after, cancel, end }) {
            state.edits++
            end(active[0].id)
            after('letter', 1, { i: count })
            const removed = cancel('letter', ({ data }) => {
              const i = data.i
              data.i = -1
              if (i === stop && event.data === 'fault') {
                if (mode === 'throw') throw failure
                if (mode === 'promise') return Promise.resolve(true)
                if (mode === 'rejection') return Promise.reject(failure)
                return invalid
              }
              return i < stop
            })
            assert.equal(removed, stop)
          } }
        }
      })
      world.at(0)
      const before = world.save()
      assert.throws(() => world.record('edit', 'fault', 1),
        mode === 'throw' ? error => error === failure : /Cancellation predicate/)
      assert.deepEqual(world.deeds, [])
      assert.deepEqual(world.save(), before)
      assert.equal(world.next('open', { within: 20 }).start, 20)
      assert.equal(world.record('edit', 'ok', 1).id, 'deed/1')
      assert.deepEqual(world.at(1).state, { edits: 1, opened: 1 })
      const expected = Array.from({ length: count - stop }, (_, i) => stop + i)
      // A new letter at tick 2 follows the original at that tick, if retained.
      expected.splice(stop === 0 ? 1 : 0, 0, count)
      assert.deepEqual(world.events(2, 22).map(e => e.data.i), expected)
      assert.equal(world.at(22).state.opened, 1)
    }))
})

test('nonportable edits at arbitrary depths leave the last good game save reusable', () => {
  const bad = fc.constantFrom('shared', 'cycle', 'sparse', 'bigint', 'map', 'nan', 'minus zero', 'undefined')
  check(fc.property(names, fc.array(fc.oneof(names, fc.nat(2)), { maxLength: 5 }), bad,
    (seed, path, kind) => {
      const shared = {}
      const values = {
        shared: [shared, shared], cycle: {}, sparse: new Array(2), bigint: 2n,
        map: new Map(), nan: NaN, 'minus zero': -0, undefined
      }
      values.cycle.self = values.cycle
      const wrap = leaf => path.reduce((inner, key) =>
        typeof key === 'string' ? { [key]: inner } : [...Array(key).fill(null), inner], leaf)
      const options = { seed, epoch: 0, checkpoints, initial: { last: null },
        rules: { post: { start({ event, state }) { state.last = event.data } } } }
      const w = createWorld(options)
      const first = w.record('post', 'first', 0)
      const before = w.save()
      assert.throws(() => w.record('post', { value: wrap(values[kind]) }, 5), /JSON tree/)
      assert.deepEqual(w.save(), before)
      assert.deepEqual(w.deeds, [first])
      const data = { value: wrap(seed) }
      const second = w.record('post', data, 0)
      assert.equal(second.id, 'deed/2')
      second.data.value = 'mutated'
      const restored = createWorld({ ...options, checkpoint: JSON.parse(JSON.stringify(w.save())) })
      assert.deepEqual(restored.at(0).state.last, data)
    }))
})
