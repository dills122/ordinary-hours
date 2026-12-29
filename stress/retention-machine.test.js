import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { createWorld, DAY } from '../src/index.js'
import { check, names } from './check.js'

function gate({ seed, keep, revision, wait, unique }, extra) {
  return createWorld({
    seed, epoch: 0, initial: { entries: 0 },
    checkpoints: { key: 'gate', revision: String(revision), keep },
    rules: { scan: {
      cooldown: { every: wait, by: ({ time, data }) => unique ? time : data },
      start({ state }) { state.entries++ }
    } },
    ...extra
  })
}

const deed = (i, data, time) => ({ id: 'deed/' + (i + 1), type: 'scan', data, time })

test('years of visits retain one timestamp per key even after the journal is folded', () => {
  check(fc.property(fc.integer({ min: 55, max: 100 }), fc.integer({ min: 1, max: 6 }), (count, residents) => {
    const deeds = Array.from({ length: count }, (_, i) => deed(i, i % residents, i * 14 * DAY))
    function measure(unique) {
      const options = { seed: 'Library', keep: 1, revision: 1, wait: DAY, unique }
      const live = gate(options, { deeds })
      const time = deeds.at(-1).time
      assert.equal(live.at(time).state.entries, count)
      const point = live.save()
      assert.deepEqual(JSON.parse(point.data).deeds, deeds)
      const next = gate({ ...options, revision: 2 })
      const migrated = next.migrate(point, { from: '1' })
      const row = JSON.parse(migrated.data)
      assert.deepEqual(row.deeds, [])
      assert.equal(row.base.sequence, count)
      assert.equal(row.lastStart[0][1].keys.length, unique ? count : residents)
      assert.deepEqual(JSON.parse(row.base.data).lastStart, row.lastStart)
      assert.equal(next.at(time).state.entries, count)
      return Buffer.byteLength(migrated.data)
    }
    assert.ok(measure(false) < measure(true))
  }))
})

// No automatic schedule. Every attempted scan costs exactly one step,
// including refusals. Calculate eligibility from the original input list
// even after the engine has folded most of it into a migration boundary.
function expected(m, count) {
  const keys = new Map()
  let entries = 0, latest
  for (let i = 0; i < count; i++) {
    const { time, data } = m.inputs[i]
    if (keys.has(data) && time - keys.get(data) < m.waits[i]) continue
    keys.set(data, time)
    latest = time
    entries++
  }
  return { entries, starts: entries ? [['scan', { latest, keys: [...keys] }]] : [] }
}

class Step {
  constructor(kind, n, key) { Object.assign(this, { kind, n, key }) }
  check() { return true }
  toString() { return this.kind + '(' + this.n + ', ' + JSON.stringify(this.key) + ')' }
  async run(m, real) {
    const { kind, n, key } = this
    let time = m.time, from = m.count
    if (kind === 'scan') {
      time = m.high + n % 4
      const input = deed(m.inputs.length, key, time)
      assert.deepEqual(real.world.record('scan', key, time), input)
      m.inputs.push(input)
      m.waits.push(m.wait)
      from = m.inputs.length
    } else if (kind === 'migrate') {
      const old = String(m.revision++)
      m.wait = 1 + n % 6
      m.waits.fill(m.wait, m.count)
      m.floor = time
      m.folded = m.count
      real.world = gate(m)
      real.world.migrate(real.point, { from: old })
      m.cache.clear()
    } else if (kind === 'reload') {
      real.world = gate(m, { checkpoint: JSON.parse(JSON.stringify(real.point)) })
      m.cache.clear()
    } else {
      time = m.floor + n
      // The newest keep distinct times compete with the live cursor. The
      // migration baseline remains available even when all slots are newer.
      from = m.folded
      for (const [at, count] of m.cache) if (at <= time) from = Math.max(from, count)
      if (m.time <= time) from = Math.max(from, m.count)
    }
    const count = m.inputs.filter(input => input.time <= time).length
    let work
    const frame = await real.world.atAsync(time, { onProgress({ steps }) { work = steps } })
    assert.equal(work, count - from)
    const { entries, starts } = expected(m, count)
    assert.equal(frame.state.entries, entries)
    real.point = real.world.save()
    const row = JSON.parse(real.point.data)
    assert.deepEqual(row.lastStart, starts)
    assert.deepEqual(row.deeds ?? [], m.inputs.slice(m.folded))
    if (m.revision > 1) {
      assert.equal(row.base.sequence, m.folded)
      assert.equal(row.base.time, m.floor)
      assert.deepEqual(JSON.parse(row.base.data).lastStart, expected(m, m.folded).starts)
    }
    m.time = time
    m.high = Math.max(m.high, time)
    m.count = count
    m.cache.set(time, count)
    if (m.cache.size > m.keep) m.cache.delete(Math.min(...m.cache.keys()))
  }
}

test('eviction, reload and migration bound replay work while preserving keyed scan history', async () => {
  const step = fc.tuple(fc.constantFrom('scan', 'scan', 'seek', 'migrate', 'reload'),
    fc.nat(20), fc.constantFrom(0, '0', '__proto__', 'Ada')).map(args => new Step(...args))
  const moves = fc.commands([step], { maxCommands: 15, size: 'medium', replayPath: process.env.FC_REPLAY_PATH })
  await check(fc.asyncProperty(names, fc.integer({ min: 1, max: 4 }), moves, async (seed, keep, commands) => {
    const model = { seed, keep, revision: 1, wait: 2, time: 0, high: 0, floor: 0, folded: 0,
      count: 0, inputs: [], waits: [], cache: new Map() }
    const real = { world: gate(model) }
    const run = (kind, n = 0, key = 0) => new Step(kind, n, key).run(model, real)
    // Numeric and string keys are distinct. A formerly eligible future
    // attempt becomes ineligible under the new four-tick wait.
    await run('scan')
    await run('scan', 0, '0')
    await run('scan', 2)
    await run('seek')
    await run('migrate', 3)
    await run('seek', 2)
    await fc.asyncModelRun(() => ({ model, real }), commands)
    await run('seek', model.high - model.floor)
    await run('migrate')
    // A same-tick deed appended *after* migration must still run on a
    // rewind once the original boundary save has been evicted.
    await run('scan', 0, 'late')
    for (let i = 0; i < keep; i++) await run('scan', 1)
    await run('seek')
    await run('seek', 1)
    await run('reload')
    await run('seek', keep)
  }))
})
