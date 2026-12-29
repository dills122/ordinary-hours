import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { IDBFactory } from 'fake-indexeddb'
import { openWorld } from '../src/index.js'
import { check, names } from './check.js'

function open({ seed, keep }) {
  return openWorld({
    seed, epoch: 0, checkpoints: { key: 'mail', revision: '1', keep, interval: 10000 },
    initial: { sent: 0, received: [] },
    rules: {
      send: { start({ state, event, after }) {
        state.sent++
        after('receive', event.data.delay, event.data.number)
      } },
      receive: { start({ state, event }) { state.received.push(event.data) } }
    }
  })
}

function observe(world, branch, time) {
  const sent = branch.filter(d => d.time <= time)
  const received = sent.map(d => ({ time: d.time + d.data.delay, number: d.data.number }))
    .filter(d => d.time <= time).sort((a, b) => a.time - b.time).map(d => d.number)
  assert.deepEqual(world.deeds, branch)
  assert.deepEqual(world.at(time).state, { sent: sent.length, received })
}

async function reopen(m, real, i) {
  real.tabs[i] = await open(m)
  m.tabs[i] = m.durable
  observe(real.tabs[i], m.durable, m.now)
}

function append(m, real, i, delay) {
  const data = { number: ++m.serial, delay }
  const deed = { id: 'deed/' + (m.tabs[i].length + 1), type: 'send', time: m.now, data }
  assert.deepEqual(real.tabs[i].record('send', data, m.now), deed)
  m.tabs[i] = [...m.tabs[i], deed]
}

// Both writers see the same prefix, then make distinct choices at the exact
// same instant. Either transaction may win, but only one branch can persist.
async function race(m, real, delay) {
  await Promise.all([reopen(m, real, 0), reopen(m, real, 1)])
  for (const i of [0, 1]) append(m, real, i, delay)
  const stored = await Promise.all(real.tabs.map(tab => tab.flush()))
  assert.equal(stored.filter(Boolean).length, 1)
  m.durable = m.tabs[stored.indexOf(true)]
  for (const i of [0, 1]) {
    assert.equal(real.tabs[i].persistence, stored[i] ? 'indexeddb' : 'memory')
    observe(real.tabs[i], m.tabs[i], m.now)
  }
}

class Action {
  constructor(kind, i, n) { Object.assign(this, { kind, i, n }) }
  check() { return true }
  toString() { return this.kind + '(' + this.i + ', ' + this.n + ')' }
  async run(m, real) {
    const { kind, i, n } = this
    const world = real.tabs[i]
    const delay = n % 5 + 1
    if (kind === 'race') await race(m, real, delay)
    else if (kind === 'reopen') await reopen(m, real, i)
    else {
      // Each append makes a new immutable branch, even in a disconnected tab.
      const current = m.tabs[i] === m.durable
      if (kind === 'send' || kind === 'tie') {
        if (kind === 'send') m.now += delay
        append(m, real, i, delay)
      } else {
        if (kind === 'advance') m.now += delay
        observe(world, m.tabs[i], kind === 'rewind' ? Math.max(0, m.now - n) : m.now)
        world.save()
      }
      assert.equal(await world.flush(), current)
      assert.equal(world.persistence, current ? 'indexeddb' : 'memory')
      if (current) m.durable = m.tabs[i]
      observe(world, m.tabs[i], m.now)
    }
    // A third reader sees only the committed branch, including pending receipts.
    observe(await open(m), m.durable, m.now + 5)
  }
}

test('competing tabs keep exactly one durable input branch across races, rewinds and reloads', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  const action = fc.tuple(fc.constantFrom('race', 'reopen', 'send', 'tie', 'advance', 'rewind'),
    fc.nat(1), fc.nat(12)).map(args => new Action(...args))
  const sequence = fc.commands([action], {
    maxCommands: 12, size: 'medium', replayPath: process.env.FC_REPLAY_PATH
  })
  await check(fc.asyncProperty(names, fc.integer({ min: 1, max: 4 }), sequence, async (seed, keep, commands) => {
    globalThis.window = { indexedDB: new IDBFactory() }
    const model = { seed, keep, durable: [], serial: 0, now: 0, tabs: [] }
    const real = { tabs: [] }
    await new Action('race', 0, 1).run(model, real)
    await fc.asyncModelRun(() => ({ model, real }), commands)
    await new Action('tie', 0, 2).run(model, real)
    await new Action('tie', 1, 2).run(model, real)
  }))
})
