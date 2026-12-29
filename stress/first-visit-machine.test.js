import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { IDBFactory } from 'fake-indexeddb'
import { openWorld } from '../src/index.js'
import { check, names } from './check.js'

const failures = {
  rule: [{ rules: { visit: { duration: -1 } } }, /visit\.duration/],
  limit: [{ maxSteps: 0 }, /maxSteps/],
  initial: [{ initial: () => { throw new Error('broken painting') } }, /broken painting/],
  state: [{ initial: { invalid: Infinity } }, /JSON/],
  deed: [{ deeds: [null] }, /deed|game checkpoint/],
  checkpoint: [{ checkpoint: { identity: '["game/1",0]' } }, /game checkpoint/]
}

test('only a successful implicit open starts a visit across retries, racing tabs and reloads', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else delete globalThis.window
  })
  const scenario = fc.record({
    seed: names, durable: fc.boolean(), now: fc.integer(), dayLength: fc.integer({ min: 1, max: 50 }),
    backstory: fc.nat(30), delay: fc.integer({ min: 1, max: 30 }),
    failures: fc.array(fc.constantFrom(...Object.keys(failures)), { minLength: 1, maxLength: 4 })
  })
  // A fresh key also isolates the memory fallback during shrinking.
  let serial = 0
  await check(fc.asyncProperty(scenario, async input => {
    const { seed, durable, now, dayLength, backstory, delay } = input
    globalThis.window = durable ? { indexedDB: new IDBFactory() } : {}
    const checkpoints = { key: 'first-' + ++serial, revision: '1' }
    function open(time, options) {
      return openWorld({
        seed, checkpoints, dayLength, clock: () => time, rules: { visit: {} }, ...options
      })
    }
    async function reject(kind, time) {
      const [options, error] = failures[kind]
      await assert.rejects(open(time, options), error)
    }

    // No implicit origin yet. Every rejected candidate predates both valid ones.
    const earlier = now - backstory - delay - 1
    for (const kind of input.failures) await reject(kind, earlier)
    assert.equal((await open(now, { epoch: earlier - 1 })).epoch, earlier - 1)

    // Only the two valid tabs can win, even if a late rejection races them.
    const [, first, second] = await Promise.all([
      reject('deed', earlier), open(now, { backstory }), open(now, { backstory: backstory + delay })
    ])
    const origin = first.epoch
    assert.ok(origin === now - backstory || origin === now - backstory - delay,
      'Unsuccessful visit established epoch ' + origin)
    assert.equal(second.epoch, origin)
    const deed = first.record('visit', seed, now)
    assert.equal(await first.flush(), durable)

    // A failed reopen cannot reset an established origin or erase a saved action.
    const later = now + dayLength
    await reject(input.failures.at(-1), later)
    const reopened = await open(later)
    assert.equal(reopened.epoch, origin)
    assert.deepEqual(reopened.deeds, durable ? [deed] : [])
    assert.equal(reopened.at().day, Math.floor((later - origin) / dayLength))
    assert.equal(await reopened.flush(), durable)

    // The action predates this tab's clock. Its validity depends on the original epoch.
    const imported = await open(later, { deeds: [deed] })
    assert.equal(imported.epoch, origin)
    assert.deepEqual(imported.deeds, [deed])
  }))
})
