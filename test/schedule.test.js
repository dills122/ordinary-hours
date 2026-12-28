import test from 'node:test'
import assert from 'node:assert/strict'
import { createHistory, createWorld, DAY, HOUR, recurring, overnight, seasonalTransition } from '../src/index.js'

test('recurring offsets are reusable, take no random draws and exclude the upper bound', () => {
  const slots = recurring({ every: 6 * HOUR })
  assert.deepEqual([...slots], [0, 6 * HOUR, 12 * HOUR, 18 * HOUR])
  assert.equal([...slots].length, 4)
  assert.deepEqual([...recurring({ from: 5, until: 5, every: 3 })], [])
  assert.deepEqual([...recurring({ from: 2, until: 10, every: 3 })], [2, 5, 8])
  const max = Number.MAX_SAFE_INTEGER
  assert.deepEqual([...recurring({ from: max - 3, until: max, every: 2 })], [max - 3, max - 1])
  assert.throws(() => recurring({ every: 1 }), /limit/)
  assert.throws(() => recurring({ from: 1, until: 8, every: 3, limit: 2 }), /limit/)
  assert.deepEqual([...recurring({ from: 1, until: 7, every: 3, limit: 2 })], [1, 4])
})

test('one shift keeps its identity across midnight and ends before the next start', () => {
  assert.deepEqual(overnight(22 * HOUR, 6 * HOUR), { at: 22 * HOUR, duration: 8 * HOUR })
  const dayLength = 12
  const slots = recurring({ from: 9, until: 15, every: 2 })
  const w = createWorld({
    epoch: -3, dayLength, seed: 'transit', initial: { finished: 0 },
    plan({ day, after }) {
      if (day % 2 === 0) for (const offset of slots) after('bus', offset, day)
    },
    rules: {
      duty: { ...overnight(9, 3, dayLength), end({ state }) { state.finished++ } },
      bus: { duration: 1 },
      allDay: overnight(0, 0, dayLength)
    }
  })
  const duty = t => w.at(t).active.find(e => e.type === 'duty')
  assert.equal(duty(-3), undefined)
  assert.equal(duty(6).id, duty(9).id)
  assert.equal(duty(9).progress, .5)
  assert.equal(duty(12), undefined)
  assert.equal(w.at(12).state.finished, 1)
  assert.equal(w.at(9).active.filter(e => e.type === 'allDay').length, 1)
  assert.deepEqual(w.events(-3, 36).filter(e => e.type === 'bus').map(e => [e.start, e.data]),
    [[6,0],[8,0],[10,0],[30,2],[32,2],[34,2]])
})

test('published alpha.3 saves preserve an overnight shift, pending work and host records', () => {
  // Captured using the released alpha.3 tarball, whose world format is alpha.2.
  const checkpoint = {
    time: 24,
    identity: '[1,"0.3.0-alpha.2","market","1","store",0,24,{},true,[["closed",21,10,0,1,false,false,false,false],["round",null,0,0,1,false,false,false,false]]]',
    data: '{"state":{},"active":["21/0/closed"],"lastStart":[["closed",21]],"queue":[{"type":"round","time":25,"data":{"day":0}},{"time":31,"finish":{"id":"21/0/closed","type":"closed","start":21,"end":31,"data":null}},{"type":"closed","time":45},{"type":"round","time":49,"data":{"day":1}}],"nextDay":48}',
    checksum: 0.8404929728712887
  }
  const w = createWorld({
    epoch: 0, seed: 'store', dayLength: 24, checkpoints: { key: 'market', revision: '1' },
    rules: { closed: overnight(21, 7, 24), round: {} },
    plan({ after, day }) { after('round', 25, { day }) }
  })
  assert.equal(w.restore(checkpoint), true)
  assert.equal(w.at(24).active[0].progress, .3)
  assert.deepEqual(w.save(), checkpoint)
  assert.deepEqual(w.events(25, 26).map(e => e.data), [{ day: 0 }])
  assert.equal(w.at(31).active.length, 0)

  const history = createHistory({
    key: 'market', revision: '1', seed: 'store', keep: 2,
    initial: () => ({ sum: 0 }), step(s, day) { s.sum += day; return s.sum }
  })
  const saved = {
    identity: '["history-v1","market","1","store",0]', day: 8, first: 7,
    state: { sum: 36 }, records: [28, 36]
  }
  assert.equal(history.restore(saved), true)
  assert.deepEqual(history.save(), saved)
  assert.equal(history.at(9), 45)
})

test('seasonal weights support smooth asymmetric fades, hard edges and real calendar dates', () => {
  const start = Date.UTC(2027, 11, 22), end = Date.UTC(2028, 2, 1)
  const winter = t => seasonalTransition(t, { start, end, fadeIn: 4 * DAY, fadeOut: 2 * DAY })
  assert.deepEqual([-1, 0, 1, 2, 3, 4].map(d => winter(start + d * DAY)), [0, 0, .15625, .5, .84375, 1])
  assert.equal(winter(Date.UTC(2028, 1, 29)), .5)
  assert.equal(winter(end), 0)
  assert.equal(seasonalTransition(-1, { start: -1, end: 0, fadeIn: 0 }), 1)
  assert.equal(seasonalTransition(0, { start: -1, end: 0, fadeIn: 0 }), 0)
})

test('cyclic transitions wrap without a seam, including before the origin', () => {
  const window = { period: 12, start: 9, end: 2, fadeIn: 2 }
  const weight = t => seasonalTransition(t, window)
  for (const base of [-12, 0, 12]) {
    assert.deepEqual([-4,-3,-2,-1,0,1,2].map(t => weight(base+t)), [0,0,.5,1,1,.5,0])
  }
  assert.equal(seasonalTransition(0, { start: 0, end: 12, fadeIn: 0, period: 12 }), 1)
  const period = Number.MAX_SAFE_INTEGER
  assert.equal(seasonalTransition(-1, { period, start: period-2, end: 2, fadeIn: 2 }), .5)
})

test('invalid inputs fail before scheduling or producing non-finite weights', () => {
  const window = { start: 10, end: 20, fadeIn: 2 }
  for (const value of [NaN, -Infinity, Infinity, 0.5, '12', null, 2 ** 53]) {
    assert.throws(() => recurring({ every: value }), RangeError)
    assert.throws(() => overnight(12, value), RangeError)
    assert.throws(() => seasonalTransition(value, window), RangeError)
    for (const key of ['start','end','fadeIn','fadeOut','period']) {
      assert.throws(() => seasonalTransition(13, { ...window, [key]: value }), RangeError)
    }
  }
  for (const options of [{ every: 0 }, { every: 1, from: -1 }, { every: 2, from: 9, until: 7 },
    { every: DAY, limit: 0 }]) assert.throws(() => recurring(options), RangeError)
  for (const args of [[0,1], [2,3,4], [3,-1], [DAY,0], [0,0,0]]) {
    assert.throws(() => overnight(...args), RangeError)
  }
  for (const invalid of [{ start: 20 }, { start: 21 }, { period: 19 }, { period: 0 },
    { start: -1, period: 20 }, { fadeIn: -1 }, { fadeIn: 6 }, { fadeOut: 9 },
    { start: Number.MIN_SAFE_INTEGER, end: 1 }]) {
    assert.throws(() => seasonalTransition(15, { ...window, ...invalid }), RangeError)
  }
})
