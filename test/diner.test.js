import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, createHistory, DAY } from '../src/index.js'
import { compare } from '../tools/compare.mjs'
import { diner, pedestrians } from '../tools/compare-diner.mjs'

const before = { createWorld, createHistory, version: 'before', visible: pedestrians() }
const after = { createWorld, createHistory, version: 'after', visible: pedestrians() }

test('a quiet diner changes cast at midnight and rewinds after the first record expires', () => {
  const fixture = diner()
  const world = createWorld(fixture.world), history = createHistory(fixture.history)
  assert.deepEqual(world.events(0, DAY + 401), [])
  const walk = fixture.times.map(time => {
    const day = world.at(time).day
    return before.visible({ time, record: history.at(day) })[0]
  })
  assert.deepEqual(walk.map(p => [p.who, p.x, p.previousX]), [
    ['Ada', 0, 0], ['Ada', 3, 0], ['Ada', 4, 0], ['Ada', 99, 95],
    ['Bea', 0, 96], ['Bea', 4, 0], ['Ada', 3, 0]
  ])
})

test('visible checks continue after restore and isolate changes to the sampled frame and cast', () => {
  const report = compare(before, { ...after, visible(sample) {
    const people = after.visible(sample)
    sample.record.cast.length = 0
    sample.frame.active.push('edited')
    return people
  } }, diner())
  assert.deepEqual(report.empty, ['logs'])
  assert.equal(report.counts.visible, 7)
  assert.equal(report.counts.restoredVisible, 7)
})

test('a broken history restore changes only the next day’s visible cast', () => {
  const changed = { ...after, createHistory(options) {
    return createHistory({ ...options, hydrate(state) {
      state.queue[0] = 'Pat'
      return state
    } })
  } }
  // Save on day zero. Only the world clock requests tomorrow's cast.
  assert.throws(() => compare(before, changed, { ...diner(), days: [0] }),
    /restore time 86400000 visible\[0\].who expected 'Bea', observed 'Pat'/)
})

test('checking later history days cannot evict evidence of a broken restored frame', () => {
  const { world, history } = diner()
  history.initial = () => ({ who: 'Ada' })
  history.step = state => {
    const cast = [state.who]
    state.who = 'Ada'
    return { cast }
  }
  const changed = { ...after, createHistory(options) {
    return createHistory({ ...options, hydrate: () => ({ who: 'Pat' }) })
  } }
  assert.throws(() => compare(before, changed, { world, history, times: [0, DAY], days: [0, 2] }),
    /restore time 86400000 visible\[0\].who expected 'Ada', observed 'Pat'/)
})

test('a reused drawing buffer cannot overwrite the reference result', () => {
  const cast = []
  const draw = who => () => {
    cast[0] = who
    return cast
  }
  assert.throws(() => compare({ ...before, visible: draw('Ada') }, { ...after, visible: draw('Pat') }, diner()),
    /visible time 0\[0\] expected 'Ada', observed 'Pat'/)
})

test('an absent pedestrian and a one-pixel change fail even when every event log is empty', () => {
  function edited(change) {
    return { ...after, visible(sample) {
      const people = after.visible(sample)
      if (sample.time === 400) change(people)
      return people
    } }
  }
  assert.throws(() => compare(before, edited(people => people.pop()), diner()),
    /before.*after.*Juniper.*visible.*400.*\[1\].*expected.*'Bea'.*observed.*missing/i)
  assert.throws(() => compare(before, edited(people => people[0].x++), diner()),
    /before.*after.*Juniper.*visible.*400.*\[0\].x.*expected 4.*observed 5/i)
})

test('a movement lookup before the story fails through 399 ms, including after a rewind', () => {
  const strict = pedestrians({ strict: true })
  for (const time of [0, 399]) {
    const fixture = { ...diner(), times: [400, DAY, time] }
    for (const shared of [false, true]) {
      const reference = shared ? { ...before, visible: strict } : before
      assert.throws(() => compare(reference, { ...after, visible: strict }, fixture), {
        code: shared ? 'shared-failure' : 'regression',
        message: new RegExp('before.*after.*Juniper.*visible.*time ' + time + '.*Movement before story at ' + (time - 400))
      })
    }
  }
})
