import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { IDBFactory } from 'fake-indexeddb'
import { createWorld, openWorld, DAY, HOUR } from '../src/index.js'
import { transaction } from '../src/storage.js'
import { depot, nearbyDispatches } from '../examples/dense.js'

const check = process.argv.includes('--check')
const runs = check ? 1 : 5
const timings = [], retention = []
let steps = 0
const bytes = value => Buffer.byteLength(JSON.stringify(value))

// Measure one operation at a time. Setup, reference comparisons and storage
// accounting run outside the timed region. Never fail on a wall-clock time.
async function measure(fixture, phase, expectedSteps, { setup, run, verify }) {
  const samples = []
  for (let n = check ? 0 : -1; n < runs; n++) {
    const input = setup?.()
    steps = 0
    const start = performance.now()
    const result = await run(input)
    const elapsed = performance.now() - start
    assert.equal(steps, expectedSteps, fixture + ' ' + phase)
    verify?.(result, input)
    if (n >= 0) samples.push(elapsed)
  }
  samples.sort((a, b) => a - b)
  const row = { fixture, phase, steps: expectedSteps }
  if (!check) row.medianMs = +samples[(runs - 1) / 2].toFixed(3)
  timings.push(row)
}

async function town(days, keys) {
  globalThis.window = { indexedDB: new IDBFactory() }
  const fixture = days + 'd/' + keys + ' keys'
  const target = days * DAY - 1
  const deeds = Array.from({ length: days * 4 }, (_, i) => ({
    id: 'deed/' + (i + 1), type: 'stamp', data: i + 1, time: i * 6 * HOUR
  }))
  // Each complete day costs one plan, two attempts (including a refusal),
  // one finish and four recorded stamps. Count each exactly once.
  const options = {
    seed: 'Wharf', epoch: 0, initial: { visits: 0, stamps: 0 },
    checkpoints: { key: 'wharf', revision: '1', keep: 3 },
    plan({ day, after }) {
      steps++
      after('visit', HOUR, day % keys)
      after('visit', 2 * HOUR, day % keys)
    },
    rules: {
      visit: {
        duration: HOUR, cooldown: { every: DAY, by({ data }) { steps++; return data } },
        start({ state }) { state.visits++ },
        end() { steps++ }
      },
      stamp: { start({ state, event }) { steps++; state.stamps += event.data } }
    }
  }
  // Age out the first save. These four end-of-day samples share one journal.
  const writer = await openWorld({ ...options, deeds })
  for (let n = 3; n > 0; n--) writer.at(target - n * DAY)
  const expected = writer.at(target)
  const latest = writer.save()
  assert.equal(await writer.flush(), true)
  assert.deepEqual(expected.state, { visits: days, stamps: deeds.length * (deeds.length + 1) / 2 })
  const points = await transaction(['points', latest.identity])
  assert.deepEqual(points[0], latest)
  assert.deepEqual(points.map(p => p.time), [target, target - DAY, target - 2 * DAY])
  let retainedKeys = 0
  for (const point of points) {
    const row = JSON.parse(point.data)
    assert.deepEqual(row.deeds, deeds)
    const visitors = new Map(row.lastStart).get('visit').keys
    retainedKeys += visitors.length
    assert.equal(visitors.length, Math.min(keys, (point.time + 1) / DAY))
  }

  for (const daily of [false, true]) {
    await measure(fixture, daily ? 'daily' : 'cold', days * 8, {
      run() {
        const world = createWorld({ ...options, deeds })
        if (daily) for (let i = 1; i < days; i++) world.at(i * DAY - 1)
        return world.at(target)
      },
      verify: frame => assert.deepEqual(frame, expected)
    })
  }
  for (const [name, offset, cost] of [['retained rewind', 0, 6], ['evicted rewind', 3, (days - 4) * 8 + 6]]) {
    const time = target - offset * DAY - DAY / 2
    const reference = createWorld({ ...options, deeds }).at(time)
    await measure(fixture, name, cost, {
      setup: () => writer.at(target),
      run: () => writer.at(time),
      verify: frame => assert.deepEqual(frame, reference)
    })
  }
  await measure(fixture, 'reload', 0, {
    async run() {
      const reader = await openWorld(options)
      return { reader, frame: reader.at(target) }
    },
    verify({ reader, frame }) {
      assert.equal(reader.persistence, 'indexeddb')
      assert.deepEqual(frame, expected)
      assert.deepEqual(reader.deeds, deeds)
    }
  })
  let migratedBytes
  await measure(fixture, 'migration', 0, {
    setup: () => createWorld({ ...options, checkpoints: { ...options.checkpoints, revision: '2' } }),
    run: next => next.migrate(points[1], { from: '1' }),
    verify(boundary, next) {
      migratedBytes = bytes(boundary)
      assert.deepEqual(next.deeds, deeds.slice(-4))
      assert.deepEqual(next.at(target), expected)
      assert.equal(steps, 8)
    }
  })

  const journalBytes = bytes(deeds), retainedBytes = bytes(points)
  // Fixture-specific regression budgets, independent of timing and GC.
  assert.ok(retainedBytes < 2 * points.length * journalBytes)
  assert.ok(migratedBytes < journalBytes / 4)
  retention.push({ fixture, deeds: deeds.length, journalBytes, points: points.length, retainedKeys,
    retainedBytes, latestBytes: bytes(points[0]), migratedBytes })
}

async function dense() {
  const days = 5 * 365, target = days * DAY - 1
  const fixture = depot.seed + ' ' + days + 'd'
  const { dispatch } = depot.rules
  const read = epoch => createWorld({
    ...depot, epoch,
    plan(ctx) { steps++; depot.plan(ctx) },
    rules: { dispatch: { ...dispatch,
      start(ctx) { steps++; dispatch.start(ctx) },
      end() { steps++ }
    } }
  }).at(target)
  await measure(fixture, 'cold (refused)', 250000, {
    run: () => assert.throws(() => read(0), /maxSteps/)
  })
  await measure(fixture, 'independent day', 720, {
    run: () => read((days - 1) * DAY),
    verify: frame => assert.deepEqual(frame.active, nearbyDispatches().active(target))
  })
}

const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
try {
  await town(365, 365)
  await town(1825, 1825)
  await town(1825, 64)
  await dense()
} finally {
  if (previous) Object.defineProperty(globalThis, 'window', previous)
  else delete globalThis.window
}

console.log({ node: process.version, cpu: cpus()[0].model, platform: process.platform, arch: process.arch,
  seed: 'Wharf', runs, warmups: check ? 0 : 1, storage: 'fake-indexeddb', bytes: 'UTF-8 JSON' })
console.table(timings)
console.table(retention)
