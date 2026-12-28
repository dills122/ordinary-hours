import test from 'node:test'
import assert from 'node:assert/strict'
import { Town, theTown } from '../src/town.js'
import { FIRST, START, DAY } from '../src/almanac.js'
import { now, plan, forgetPlans } from '../src/plan.js'

test('two personal calendars can advance alternately without changing either history', () => {
  const isolated = (name, seed) => {
    const world = new Town(name, seed)
    return Array.from({ length: 8 }, (_, i) => JSON.stringify(world.day(FIRST + 100 + i)))
  }
  const expected = [isolated('Kittisea', ''), isolated('Codmouth', '1b-123ab')]
  const worlds = [new Town('Kittisea'), new Town('Codmouth', '1b-123ab')]
  for (let day = 0; day < 8; day++) {
    worlds.forEach((world, i) => {
      const actual = JSON.stringify(world.day(FIRST + 100 + day))
      assert.ok(actual === expected[i][day], 'different history on day ' + day)
    })
  }
})

test('switching the seed of a town invalidates the plan and the active timeline', () => {
  const time = (FIRST + 42) * DAY + START
  theTown('Eelby', '0-aaaaa')
  const first = now(time)
  theTown('Eelby', '0-bbbbb')
  const second = now(time)
  assert.ok(first.plan !== second.plan)
  forgetPlans()
  const cold = now(time)
  assert.deepEqual(second.tracks, cold.tracks)
  assert.deepEqual(second.cups, cold.cups)
  assert.deepEqual(second.plan.board, cold.plan.board)
})

test('track and cup membership matches the original half-open intervals, in original order', () => {
  theTown('Kittisea')
  forgetPlans()
  const n = FIRST + 4
  const plans = [plan(n - 1), plan(n), plan(n + 1)]
  const tracks = plans.flatMap(p => p.tracks)
  const cups = plans.slice(0, 2).flatMap(p => p.cups)
  const start = n * DAY + START, stop = start + DAY
  const times = [start, start + 1, stop - 1]
  for (const { a, b } of [...tracks, ...cups]) {
    for (const t of [a, b]) times.push(Math.ceil(t) - 1, t, Math.ceil(t))
  }
  for (const time of [...new Set(times)].filter(t => t >= start && t < stop).sort((a,b) => a-b)) {
    const snapshot = now(time)
    for (const [items, actual] of [[tracks, snapshot.tracks], [cups, snapshot.cups]]) {
      const expected = items.filter(item => item.a <= time && time < item.b)
      assert.equal(actual.length, expected.length, 'count at ' + time)
      assert.ok(actual.every((item, i) => item === expected[i]), 'identity/order at ' + time)
    }
  }
})
