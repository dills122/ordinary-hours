import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR } from '../src/index.js'

const checkpoints = { key: 'lights', revision: '1', keep: 1 }
const copy = value => JSON.parse(JSON.stringify(value))
const options = {
  seed: 'harbour', epoch: 0, checkpoints,
  initial: { lamp: null, reply: null, arrivals: 0 },
  rules: {
    fit: { start({ state, time, event, after, cancel }) {
      state.lamp = event.data
      cancel('answer')
      const wait = 7 * HOUR - time % DAY
      after('answer', wait > 0 ? wait : wait + DAY, event.data)
    } },
    answer: { start({ state, event }) { state.reply = event.data; state.arrivals++ } }
  }
}

test('a 10 pm action survives a 9 pm checkpoint on an already planned day', () => {
  const w = createWorld({ ...options, plan() {} })
  const a = w.record('fit', 'moon', 20 * HOUR)
  w.at(21 * HOUR)
  const saved = copy(w.save())
  const b = w.record('fit', 'swallow', 22 * HOUR)
  assert.notEqual(a.id, b.id)
  const again = createWorld({ ...options, plan() {}, deeds: copy([a, b]) })
  assert.equal(again.restore(saved), true)
  const morning = DAY + 7 * HOUR
  assert.deepEqual(again.at(21 * HOUR).state, { lamp: 'moon', reply: null, arrivals: 0 })
  assert.equal(again.next('answer', { within: DAY }).data, 'swallow')
  assert.deepEqual(again.at(morning), w.at(morning))
  assert.deepEqual(w.at(morning).state, { lamp: 'swallow', reply: 'swallow', arrivals: 1 })
  assert.deepEqual(again.events(0, morning + 1).map(e => e.type), ['fit', 'fit', 'answer'])
  w.record('fit', 'fir', morning)
  assert.equal(w.at(morning).state.reply, 'swallow')
  assert.equal(w.at(morning + DAY).state.reply, 'fir')
})

test('equal times order scheduled starts before deeds and consume only an unsaved suffix', async () => {
  const config = { ...options, initial: { list: [] }, rules: {
    act: { at: 1, start({ state, event }) { state.list.push(event.id) } }
  } }
  const w = createWorld(config)
  w.at(1)
  const first = w.record('act', { n: 1 }, 1)
  const cp = w.save()
  const second = w.record('act', null, 1)
  const r = createWorld({ ...config, deeds: w.deeds, checkpoint: cp })
  const ids = ['1/0/act', first.id, second.id]
  assert.deepEqual((await r.atAsync(1, { batchSize: 1 })).state.list, ids)
  assert.deepEqual(r.save(), w.save())
  assert.deepEqual((await r.eventsAsync(0, 2)).map(e => e.id), ids)
  assert.deepEqual(createWorld({ ...config, checkpoint: copy(w.save()) }).at(1), w.at(1))
  const changed = copy(w.deeds)
  changed[0].data.n = 5
  assert.deepEqual(createWorld({ ...config, deeds: changed }).inspectCheckpoint(cp), { ok: false, reason: 'deeds' })
})

test('inputs are detached, ordered and portable and failed actions leave no changes', () => {
  const w = createWorld({ ...options, clock: () => 10, rules: { ...options.rules,
    bad: { start({ state, after }) { state.lamp = 'wrong'; after('fit', 1); throw Error('oops') } }
  } })
  const input = { hue: 1 }
  const deed = w.record('fit', input)
  const cp = w.save()
  input.hue = deed.data.hue = w.deeds[0].data.hue = 3
  assert.equal(w.at(10).state.lamp.hue, 1)
  assert.throws(() => w.record('bad', null, 15), /oops/)
  assert.throws(() => w.record('fit', new Date(), 12), /JSON/)
  assert.throws(() => w.record('unknown', null, 12), /rule/)
  assert.throws(() => w.record('fit', 'x', 9), /past/)
  assert.throws(() => w.record('fit', 'x', 11.1), RangeError)
  assert.deepEqual(w.save(), cp)
  w.at(20); w.at(1)
  assert.throws(() => w.record('fit', 'late', 19), /past/)
  assert.equal(w.deeds.length, 1)
  const [d] = w.deeds
  for (const deeds of [[d, d], [{ ...d, time: -1 }], [{ ...d, type: 'missing' }], [null]]) {
    assert.throws(() => createWorld({ ...options, deeds }))
  }
})

test('a deed can finish an active event and cancel only selected pending starts', () => {
  const w = createWorld({ ...options, initial: { ends: [] },
    plan({ after }) { after('sleep', 0, null, 15); after('call', 7, 'May'); after('call', 8, 'Len') },
    rules: {
      sleep: { end({ state, time, event, after }) {
        state.ends.push([time, event.end]); after('call', 2, 'Otto')
      } },
      call: {},
      wake: { start({ active, end, cancel }) {
        assert.equal(end(active[0].id), true)
        assert.equal(end(active[0].id), false)
        assert.equal(cancel('call', ({ data }) => data === 'May'), 1)
      } }
    }
  })
  w.record('wake', null, 3)
  assert.deepEqual(w.at(3).active, [])
  assert.deepEqual(w.at(20).state.ends, [[3, 3]])
  assert.deepEqual(w.events(4, 16).map(e => e.data), ['Otto', 'Len'])
})

test('deeds count toward the step budget and cannot race an async replay', async () => {
  const w = createWorld(options)
  for (let i = 0; i < 8; i++) w.record('fit', i, i)
  const cold = createWorld({ ...options, deeds: w.deeds, maxSteps: 2 })
  assert.throws(() => cold.at(8), /maxSteps/)
  const read = cold.atAsync(9, { batchSize: 1, budget: 15 })
  assert.throws(() => cold.record('fit', 3, 9), /busy/)
  assert.deepEqual(await read, w.at(9))
})

test('a save at an earlier frame retains future inputs and refuses a broken game save', () => {
  const w = createWorld(options)
  w.record('fit', 1, 10)
  w.record('fit', 2, 20)
  w.at(5)
  const cp = copy(w.save())
  const restored = createWorld({ ...options, checkpoint: cp })
  assert.deepEqual(restored.deeds, w.deeds)
  assert.deepEqual(restored.at(20), w.at(20))
  assert.throws(() => createWorld({ ...options, checkpoint: { ...cp, checksum: -1 } }), /checkpoint/)
  assert.throws(() => createWorld({ ...options, checkpoint: cp, deeds: [] }), /checkpoint/)
})
