import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createHistory, createWorld, openSeed, openWorld } from '../src/index.js'
import { check, names } from './check.js'

const faults = ['quota', 'abort', 'blocked']

// Fail one operation at an actual storage boundary. For an abort, wait until
// put has succeeded so the test requires transaction rollback, not just a
// failed request. A blocked open can still succeed after the caller gives up.
function storage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  let fault, late
  const put = IDBObjectStore.prototype.put
  const writes = t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    if (fault === 'quota') {
      fault = undefined
      throw new DOMException('Full', 'QuotaExceededError')
    }
    const request = put.apply(this, args)
    if (fault === 'abort') {
      request.addEventListener('success', () => {
        fault = undefined
        this.transaction.abort()
      })
    }
    return request
  })
  return () => {
    writes.mock.resetCalls()
    fault = undefined
    late = undefined
    const db = new IDBFactory()
    globalThis.window = { indexedDB: { open(...args) {
      const request = db.open(...args)
      if (fault === 'blocked') {
        fault = undefined
        late = new Promise(resolve => request.addEventListener('success', resolve))
        queueMicrotask(() => request.onblocked?.())
      }
      return request
    } } }
    return async (mode, operation) => {
      fault = mode
      late = undefined
      const result = await operation()
      await late
      assert.equal(fault, undefined, 'fault was never reached')
      return result
    }
  }
}

test('a temporary seed cannot claim or reset the durable visit during an interruption', async t => {
  const setup = storage(t)
  await check(fc.asyncProperty(names, fc.integer(), fc.boolean(), fc.constantFrom(...faults),
    async (name, epoch, returning, fault) => {
      const fail = setup()
      const key = 'visitor/' + name
      const visit = time => openWorld({
        clock: () => time, checkpoints: { key, revision: '1' }, rules: { sign: {} }
      })
      let original, deed
      if (returning) {
        original = await visit(epoch)
        deed = original.record('sign', 'saved', epoch)
        assert.equal(await original.flush(), true)
      }
      // Existing seeds need only a read, so interrupt the open itself.
      const handle = await fail(returning ? 'blocked' : fault, () => openSeed(key))
      assert.equal(handle.mode, 'memory')
      const temporary = await visit(epoch + 1)
      assert.equal(temporary.seed, handle.seed)
      assert.equal(temporary.epoch, epoch + 1)
      temporary.record('sign', 'local', epoch + 1)
      assert.equal(await temporary.flush(), false)
      assert.equal((await visit(epoch + 2)).epoch, temporary.epoch)

      // Clear only the temporary handle, then retry against the same database.
      assert.equal(await handle.clear(), true)
      const next = await visit(epoch + 3)
      assert.equal(next.persistence, 'indexeddb')
      assert.equal(next.epoch, returning ? epoch : epoch + 3)
      assert.deepEqual(next.deeds, returning ? [deed] : [])
      if (returning) assert.equal(next.seed, original.seed)
      assert.equal(await handle.clear(), false)
      assert.equal((await openSeed(key)).seed, next.seed)
    }))
})

function inspect(world, m, branch) {
  assert.equal(world.epoch, m.epoch)
  assert.equal(world.seed, m.seed)
  assert.deepEqual(world.deeds, branch)
  assert.throws(() => world.at(m.boundary - 1), /migration boundary/)
  for (const time of [m.boundary, m.now]) {
    const sent = branch.filter(d => d.time <= time).map(d => d.data)
    assert.deepEqual(world.at(time).state.sent, [0, ...sent])
  }
}

function append(world, m, branch) {
  // One deed was already folded into the migration boundary.
  const deed = { id: 'deed/' + (branch.length + 2), type: 'send', data: ++m.serial, time: m.now }
  assert.deepEqual(world.record('send', deed.data, deed.time), deed)
  return [...branch, deed]
}

class Visit {
  constructor(kind, delay = 0) { this.kind = kind; this.delay = delay }
  check() { return true }
  toString() { return this.kind + '(' + this.delay + ')' }
  async run(m, tab) {
    const { kind, delay } = this
    const reload = async () => {
      tab.world = await tab.open()
      m.local = m.durable
      m.memory = false
    }
    if (kind === 'reload') await reload()
    else if (kind === 'retry') {
      const recover = () => tab.open({ deeds: tab.world.deeds })
      // A retry can extend the saved prefix, but never replace another
      // writer's contribution, even if the last timestamps are identical.
      if (!m.durable.every((d, i) => m.local[i]?.data === d.data)) {
        await assert.rejects(recover(), /incompatible stored game/)
      } else {
        tab.world = await recover()
        inspect(tab.world, m, m.local)
        assert.equal(await tab.world.flush(), true)
        m.durable = m.local
        m.memory = false
      }
    } else {
      const fault = faults.includes(kind) ? kind : undefined
      if (fault && m.memory) await reload()
      m.now += delay
      if (kind === 'conflict') {
        const rival = await tab.open()
        m.durable = append(rival, m, m.durable)
        assert.equal(await rival.flush(), true)
      }
      m.local = append(tab.world, m, m.local)
      m.memory ||= !!fault || kind === 'conflict'
      assert.equal(await tab.fail(fault, () => tab.world.flush()), !m.memory)
      if (!m.memory) m.durable = m.local
    }
    assert.equal(tab.world.persistence, m.memory ? 'memory' : 'indexeddb')
    inspect(tab.world, m, m.local)
    inspect(await tab.open(), m, m.durable)
  }
}

test('retries recover a tied deed after interruption without replacing a competing migrated branch', async t => {
  const setup = storage(t)
  const command = fc.tuple(fc.constantFrom('write', 'retry', 'reload', 'conflict', ...faults), fc.nat(3))
    .map(args => new Visit(...args))
  const commands = fc.commands([command], { maxCommands: 8, size: 'medium', replayPath: process.env.FC_REPLAY_PATH })
  await check(fc.asyncProperty(names, fc.integer(), fc.integer({ min: 1, max: 3 }), fc.constantFrom(...faults),
    commands, async (seed, epoch, keep, fault, sequence) => {
      const fail = setup()
      const checkpoints = { key: 'mail', revision: '2', keep, interval: 1000 }
      const options = {
        seed, checkpoints, initial: { sent: [] },
        rules: { send: { start({ state, event }) { state.sent.push(event.data) } } }
      }
      const old = createWorld({ ...options, epoch, checkpoints: { ...checkpoints, revision: '1' } })
      const boundary = epoch + 3
      old.record('send', 0, boundary)
      const checkpoint = createWorld({ ...options, epoch }).migrate(old.save(), { from: '1' })
      const world = await openWorld({ ...options, checkpoint, clock: () => epoch })
      // A second tab migrates to a different state at the same boundary.
      // Its next deed will be identical. Only the folded state differs.
      const other = createWorld({ ...options, epoch }).migrate(old.save(), {
        from: '1', migrateState: () => ({ sent: [-1] })
      })
      const fork = await openWorld({ ...options, checkpoint: other, clock: () => epoch + 1 })
      const m = { seed, epoch, boundary, now: boundary, serial: 0, memory: false }
      const tab = { fail, world, open: extra => openWorld({ ...options, clock: () => m.now + 50, ...extra }) }
      m.local = m.durable = append(world, m, [])
      assert.equal(await world.flush(), true)
      assert.deepEqual(fork.record('send', 1, boundary), m.local[0])
      assert.equal(await fork.flush(), false)
      assert.deepEqual(fork.at(boundary).state.sent, [-1, 1])

      const run = kind => new Visit(kind).run(m, tab)
      await run(fault)
      await run('retry')
      await fc.asyncModelRun(() => ({ model: m, real: tab }), sequence)
      await run('reload')
      await run('conflict')
      await run('retry')
      await run('reload')
      await run('write')
    }))
})

// Independent ledger for host records. A failed history flush can retry on
// the same instance. Unlike a world, it does not enter a sticky memory mode.
function verify(history, day, keep) {
  assert.equal(history.day, day)
  assert.equal(history.size, Math.min(day + 1, keep))
  assert.equal(history.at(day), history.state.latest)
  const { records, first } = history.save()
  assert.equal(first, Math.max(0, day + 1 - keep))
  assert.deepEqual(records, Array.from({ length: day - first + 1 }, (_, i) => {
    const n = first + i
    return { day: n, sum: (n + 1) * (n + 2) / 2 }
  }))
}

class Day {
  constructor(kind, count = 1) { this.kind = kind; this.count = count }
  check() { return true }
  toString() { return this.kind + '(' + this.count + ')' }
  async run(m, tab) {
    const { kind, count } = this
    if (kind === 'compete') {
      const rival = tab.open()
      assert.equal(await rival.load(), true)
      m.durable = Math.max(m.local, m.durable) + count
      rival.at(m.durable)
      assert.equal(await rival.flush(), true)
    } else if (kind === 'reload') {
      tab.history = tab.open()
      assert.equal(await tab.history.load(m.durable - 1), false)
      assert.equal(tab.history.day, null)
      assert.equal(await tab.history.load(), true)
      m.local = m.durable
    } else if (kind === 'rewind') {
      tab.history.at(Math.max(0, m.local - count))
    } else if (kind !== 'retry') {
      m.local += count
      tab.history.at(m.local)
    }
    const fault = faults.includes(kind) ? kind : undefined
    const committed = !fault && m.local >= m.durable
    assert.equal(await tab.fail(fault, () => tab.history.flush()), committed)
    if (committed) m.durable = m.local
    verify(tab.history, m.local, m.keep)
    const reader = tab.open()
    assert.equal(await reader.load(), true)
    verify(reader, m.durable, m.keep)
  }
}

test('a history retries interrupted writes and ignores stale tabs through eviction and reload', async t => {
  const setup = storage(t)
  const command = fc.tuple(fc.constantFrom('advance', 'retry', 'reload', 'compete', 'rewind', ...faults),
    fc.integer({ min: 1, max: 6 })).map(args => new Day(...args))
  const commands = fc.commands([command], { maxCommands: 10, size: 'medium', replayPath: process.env.FC_REPLAY_PATH })
  await check(fc.asyncProperty(names, fc.integer({ min: 1, max: 5 }), commands, async (name, keep, sequence) => {
    const fail = setup()
    const open = () => createHistory({
      key: 'book', seed: 'book/' + name, revision: '1', keep,
      initial: () => ({ sum: 0 }),
      step(state, day) {
        state.sum += day + 1
        state.latest = { day, sum: state.sum }
        return state.latest
      }
    })
    const tab = { fail, open, history: open() }
    const m = { local: 0, durable: 0, keep }
    tab.history.at(0)
    assert.equal(await tab.history.flush(), true)
    const run = kind => new Day(kind).run(m, tab)
    for (const kind of faults) await run(kind)
    await run('retry')
    await fc.asyncModelRun(() => ({ model: m, real: tab }), sequence)
    await run('compete')
    await run('reload')
    await run('advance')
  }))
})
