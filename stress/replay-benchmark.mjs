// Standalone Node benchmark. Every read is synchronous, including the scrubs.
import assert from 'node:assert/strict'
import { cpus } from 'node:os'
import { IDBFactory } from 'fake-indexeddb'
import { createWorld, openWorld, DAY } from '../src/index.js'
import { transaction } from '../src/storage.js'
import { depot } from '../examples/dense.js'
import { calendarChecks } from './replay-calendar.mjs'

const runs = Number(process.env.REPLAY_RUNS ?? 5)
assert.ok(Number.isSafeInteger(runs) && runs >= 3 && runs % 2 === 1, 'Use an odd REPLAY_RUNS of at least 3')
const keep = 3
const daily = Array.from({ length: 12 }, (_, i) => (i + 1) * DAY - 1)
const target = daily.at(-1)
const near = target - DAY / 2, old = near - 6 * DAY
const scrub = [['near', near], ['near return', target], ['old', old], ['old return', target]]

// No attempts are rejected in this fixture. Count exactly one plan, start
// or finish per replay step. Only the original start hook affects the scene.
function counted(work) {
  const { dispatch } = depot.rules
  return {
    ...depot, checkpoints: { ...depot.checkpoints, keep, interval: DAY },
    plan(ctx) { work.steps++; depot.plan(ctx) },
    rules: { dispatch: {
      ...dispatch,
      start(ctx) { work.steps++; work.starts++; dispatch.start(ctx) },
      end() { work.steps++ }
    } }
  }
}

// Build the reference snapshots and portable points outside all timings.
const reference = createWorld(depot)
const frames = new Map([...daily, near, old].sort((a, b) => a - b).map(t => [t, reference.at(t)]))
const writer = createWorld(counted({ steps: 0, starts: 0 }))
const points = new Map(daily.map(t => {
  assert.deepEqual(writer.at(t), frames.get(t))
  return [t, writer.save()]
}))
const recent = points.get(daily.at(-2))
const bytes = list => list.reduce((sum, point) => sum + Buffer.byteLength(JSON.stringify(point)), 0)

async function measure(policy, times) {
  const automatic = policy === 'openWorld'
  if (automatic) globalThis.window = { indexedDB: new IDBFactory() }
  const work = { steps: 0, starts: 0 }
  const options = counted(work)
  if (policy === 'plain') delete options.checkpoints
  if (policy === 'restore') options.checkpoint = recent

  const start = performance.now()
  const world = automatic ? await openWorld(options) : createWorld(options)
  const results = times.map(t => {
    const frame = world.at(t)
    if (policy === 'manual') world.save()
    return frame
  })
  const persisted = automatic && await world.flush()
  const forward = { ms: performance.now() - start, reads: times.length, ...work }
  results.forEach((frame, i) => assert.deepEqual(frame, frames.get(times[i])))
  assert.equal(forward.starts, policy === 'restore' ? 360 : daily.length * 360)
  assert.equal(forward.steps, policy === 'restore' ? 721 : daily.length * 721 - 1)
  if (automatic) assert.ok(persisted, 'Expected fake-indexeddb writes')

  // One point per sampled day, never one per crossed day. Estimate copying
  // from the reference point sizes and verify the actual automatic retention.
  const saved = automatic || policy === 'manual' ? times.map(t => points.get(t)) : []
  const retained = policy === 'restore' ? [recent] : saved.slice(-keep).reverse()
  const costs = {
    forwardFrameBytes: bytes(results), captures: saved.length, savedBytes: bytes(saved),
    kept: retained.length, keptBytes: bytes(retained)
  }
  const phases = [{ phase: 'forward', ...forward }]
  if (policy !== 'restore') {
    for (const [phase, time] of scrub) {
      work.steps = work.starts = 0
      const begin = performance.now()
      const frame = world.at(time)
      phases.push({ phase, ms: performance.now() - begin, reads: 1, ...work })
      assert.deepEqual(frame, frames.get(time))
    }
  }
  if (automatic) {
    // Flush only back at the saved target. Flushing on a rewind would force a save.
    assert.ok(await world.flush())
    assert.deepEqual(await transaction(['points', recent.identity]), retained)
  }
  return { phases, costs }
}

function yearCheck() {
  const end = 365 * DAY - 1
  assert.throws(() => createWorld(depot).at(end), /maxSteps/)
  const incremental = createWorld(depot)
  for (let day = 1; day < 365; day++) incremental.at(day * DAY - 1)
  const resumed = createWorld({ ...depot, checkpoint: incremental.save(), maxSteps: 721 })
  const frame = resumed.at(end)
  assert.deepEqual(frame, incremental.at(end))
  assert.equal(frame.state.sent, 365 * 360)
  return { coldStepsRequired: 365 * 721 - 1, rejectedAtDefault: true, recoveryBudget: 721, sent: frame.state.sent }
}

const paths = [['restore', 'day 11', [target]]]
for (const policy of ['plain', 'manual', 'openWorld']) {
  paths.push([policy, 'jump', [target]], [policy, 'daily', daily])
}
const timings = [], copying = []
async function benchmark(policy, path, times) {
  const warmup = await measure(policy, times)
  const samples = []
  for (let i = 0; i < runs; i++) samples.push(await measure(policy, times))
  copying.push({ policy, path, ...warmup.costs })
  warmup.phases.forEach(({ phase, reads, starts, steps }, index) => {
    const ms = samples.map(sample => {
      const row = sample.phases[index]
      assert.deepEqual([row.starts, row.steps], [starts, steps])
      return row.ms
    }).sort((a, b) => a - b)
    timings.push({ policy, path, phase, reads, starts, steps, medianMs: +ms[Math.floor(runs / 2)].toFixed(4) })
  })
}
const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
try {
  for (const path of paths) await benchmark(...path)
} finally {
  if (previous) Object.defineProperty(globalThis, 'window', previous)
  else delete globalThis.window
}
console.log({
  node: process.version, cpu: cpus()[0].model, platform: process.platform, arch: process.arch,
  warmups: 1, runs, seed: depot.seed, epoch: depot.epoch, target, near, old, keep,
  storage: 'fresh fake-indexeddb per openWorld sample, including first open and final writes'
})
console.log('Calendar controls', calendarChecks())
console.log('Annual dispatch control', yearCheck())
console.table(timings)
console.table(copying)
