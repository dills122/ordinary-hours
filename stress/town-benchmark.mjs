// Run separately from CI. The timed region includes world construction,
// planning, 10 days of replay and the final snapshot. Assertions run outside it.
import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { createWorld as before } from 'ordinary-hours-alpha6'
import { createWorld as after, DAY, HOUR } from '../src/index.js'

const baselineOnly = process.argv.includes('--baseline')
const sizes = (process.env.TOWN_SIZES ?? '50,100,250').split(',').map(Number)
const runs = Number(process.env.TOWN_RUNS ?? 7)
assert.ok(runs >= 3 && runs % 2 === 1 && Number.isInteger(runs))
assert.ok(sizes.every(n => Number.isSafeInteger(n) && n > 0))
const target = 10 * DAY

function town(create, n, mode, modern) {
  const ids = Array.from({ length: n }, (_, i) => 'p' + i)
  const initial = mode === 'bare' ? {} : {
    people: Object.fromEntries(ids.map(id => [id, {
      home: 1, friend: 'p0', trips: 0, shelf: ['cup', 'loaf'], mood: 0.5
    }]))
  }
  if (mode === 'cooldowns') {
    const visit = {
      cooldown: 2 * DAY,
      start({ state, event }) { state.people[event.data.who].trips++ }
    }
    const rules = modern
      ? { visit: { ...visit, cooldown: { every: 2 * DAY, by: ({ data }) => data.who } } }
      : Object.fromEntries(ids.map(id => [id, visit]))
    return create({ seed: 's', epoch: 0, initial, rules, plan({ after }) {
      for (const who of ids) after(modern ? 'visit' : who, 9 * HOUR, { who })
    } })
  }
  const outing = {}
  const generate = mode === 'data+when' || mode === 'full-data+when'
  const narrow = modern && !mode.startsWith('full')
  if (mode === 'guard') outing.when = () => true
  if (mode === 'lookup' || mode === 'full' || generate) {
    outing.when = narrow
      ? ({ read, data }) => read('people', data.who, 'home') === 1
      : ({ state, data }) => state.people[data.who].home === 1
  }
  if (generate) {
    initial.turn = 0
    outing.data = narrow
      ? ({ read }) => ({ who: ids[read('turn') % n] })
      : ({ state }) => ({ who: ids[state.turn % n] })
    outing.start = ({ state, event }) => {
      state.people[event.data.who].trips++
      state.turn++
    }
  }
  return create({ seed: 's', epoch: 0, initial, rules: { outing },
    plan({ random, after }) {
      for (const who of ids) for (let k = 0; k < 3; k++) {
        const time = Math.floor((6 + 5 * k + 4 * random(who + k)) * HOUR)
        after('outing', time, generate ? undefined : { who })
      }
    } })
}

const rows = []
console.log(JSON.stringify({ node: process.version, cpu: cpus()[0].model, runs, days: 10, seed: 's' }))
for (const n of sizes) {
  for (const mode of ['bare', 'guard', 'lookup', 'data+when', 'cooldowns', 'full', 'full-data+when']) {
    // Each full-state control shares a baseline with its narrow counterpart.
    if (mode.startsWith('full') && (baselineOnly || n !== 100)) continue
    const run = modern => town(modern ? after : before, n, mode, modern)
    const left = run(false)
    const expected = left.at(target)
    const log = world => world.events(0, target).map(e => [e.start, e.data.who])
    const starts = log(left)
    assert.equal(starts.length, n * (mode === 'cooldowns' ? 5 : 30))
    if (!baselineOnly) {
      const right = run(true)
      assert.deepEqual(right.at(target), expected)
      assert.deepEqual(log(right), starts)
    }
    const samples = [[], []]
    for (let i = 0; i < runs; i++) {
      for (const modern of baselineOnly ? [false] : [!!(i % 2), !(i % 2)]) {
        const start = performance.now()
        const frame = run(modern).at(target)
        samples[Number(modern)].push(performance.now() - start)
        assert.deepEqual(frame, expected)
      }
    }
    const median = list => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
    const oldMs = median(samples[0]), newMs = median(samples[1])
    const row = { n, mode, oldMs, newMs }
    if (!baselineOnly) row.speedup = oldMs / newMs
    rows.push(row)
    console.log(JSON.stringify(row))
  }
}
const time = mode => rows.find(row => row.n === 100 && row.mode === mode)?.newMs
if (!baselineOnly && sizes.includes(100)) {
  const ratio = time('guard') / time('bare')
  console.log(JSON.stringify({
    guardToBare: ratio, lookupToBare: time('lookup') / time('bare'),
    fullToLookup: time('full') / time('lookup'),
    fullToDataWhen: time('full-data+when') / time('data+when')
  }))
  if (process.argv.includes('--check')) assert.ok(ratio <= 3, '100-resident guard exceeded 3× bare replay')
}
