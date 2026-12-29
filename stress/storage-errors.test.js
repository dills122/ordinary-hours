import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { openSeed } from '../src/index.js'

function setup(t) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
  globalThis.window = { indexedDB: new IDBFactory() }
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'window', before)
    else delete globalThis.window
  })
}

test('a blocked seed operation settles before a late connection can read or clear a seed', async t => {
  setup(t)
  const saved = await openSeed('before')
  const real = window.indexedDB
  const calls = []
  let request
  window.indexedDB = {
    open() {
      request = { result: {
        transaction() { calls.push('read'); throw new Error('unexpected transaction') },
        close() { calls.push('close') }
      } }
      queueMicrotask(() => request.onblocked?.())
      return request
    }
  }
  // A blocked request may remain pending indefinitely. Bound the test with
  // a task boundary rather than a performance threshold.
  const settled = result => Promise.race([result, new Promise((_, reject) =>
    setImmediate(() => reject(new Error('Waiting for a late connection'))))])
  const fallback = await settled(openSeed('blocked'))
  assert.equal(fallback.mode, 'memory')
  request.onsuccess()
  await assert.rejects(settled(saved.clear()), /blocked/)
  request.onsuccess()
  assert.deepEqual(calls, ['close', 'close'])
  window.indexedDB = real
  assert.equal((await openSeed('before')).seed, saved.seed)
  assert.equal(await fallback.clear(), true)
  assert.equal((await openSeed('blocked')).mode, 'persistent')
})

test('a rejected save is a memory seed, including simultaneous callers and stale resets', async t => {
  setup(t)
  t.mock.method(IDBObjectStore.prototype, 'put', () => { throw new Error('quota') })
  const [a, b] = await Promise.all([openSeed('full'), openSeed('full')])
  assert.equal(a.mode, 'memory')
  assert.equal(a.seed, b.seed)
  assert.equal((await openSeed('full')).seed, a.seed)
  assert.equal(await a.clear(), true)
  const next = await openSeed('full')
  assert.notEqual(next.seed, a.seed)
  assert.equal(await b.clear(), false)
  assert.equal((await openSeed('full')).seed, next.seed)
  await next.clear()
})

test('an unexpected database schema cannot erase existing data', async t => {
  setup(t)
  const read = () => new Promise((resolve, reject) => {
    const req = window.indexedDB.open('living-timeline:v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('other').put('safe', 'key')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const get = db.transaction('other').objectStore('other').get('key')
      get.onsuccess = () => resolve(get.result)
      get.onerror = () => reject(get.error)
      db.close()
    }
  })
  assert.equal(await read(), 'safe')
  const handle = await openSeed('schema')
  assert.equal(handle.mode, 'memory')
  assert.equal(await read(), 'safe')
  await handle.clear()
})

test('silent session storage failures cannot give a false promise of continuity', async t => {
  setup(t)
  window.sessionStorage = { getItem() { return null }, setItem() {} }
  const value = await openSeed('no-op', 'session')
  assert.equal(value.mode, 'memory')
  assert.equal((await openSeed('no-op', 'session')).seed, value.seed)
  assert.equal(await value.clear(), true)
})
