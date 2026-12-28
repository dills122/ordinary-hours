import assert from 'node:assert/strict'
import test from 'node:test'
import fc from 'fast-check'
import { IDBFactory } from 'fake-indexeddb'
import { openSeed } from '../src/index.js'
import { check, names } from './check.js'

// A tiny storage adapter lets the generator run thousands of tab lifecycles.
// The browser suite separately exercises the native APIs, locks and disk.
function storage() {
  const values = new Map()
  return {
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, value) },
    removeItem(key) { values.delete(key) },
    clear() { values.clear() }
  }
}

test('generated scene, reset, tab and storage operations match the seed lifecycle model', async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'window', before)
    else delete globalThis.window
  })
  const command = fc.record({
    op: fc.constantFrom('visit', 'visit', 'clear', 'clearOld', 'clearStore', 'newTab'),
    mode: fc.constantFrom('session', 'persistent'),
    index: fc.nat(2)
  })
  await check(fc.asyncProperty(names, fc.array(command, { minLength: 12, maxLength: 40 }),
    async (prefix, commands) => {
      globalThis.window = { indexedDB: new IDBFactory(), sessionStorage: storage() }
      const expected = { session: new Map(), persistent: new Map() }
      const history = [], issued = new Set()
      for (const { op, mode, index } of commands) {
        const key = prefix + '/' + index
        const store = expected[mode]
        if (op === 'newTab') {
          window.sessionStorage = storage()
          expected.session.clear()
          // A closed tab cannot use its old handles.
          history.splice(0, history.length, ...history.filter(h => h.handle.mode !== 'session'))
        } else if (op === 'clearStore') {
          if (mode === 'session') window.sessionStorage.clear()
          else window.indexedDB = new IDBFactory()
          store.clear()
        } else if (op === 'clearOld' && history.length) {
          const { handle, scene } = history[index % history.length]
          const area = expected[handle.mode]
          const live = area.get(scene) === handle.seed
          assert.equal(await handle.clear(), live)
          if (live) area.delete(scene)
        } else {
          const handle = await openSeed(key, mode)
          assert.equal(handle.mode, mode)
          if (store.has(key)) {
            assert.equal(handle.seed, store.get(key))
          } else {
            assert.ok(!issued.has(handle.seed))
            issued.add(handle.seed)
            store.set(key, handle.seed)
          }
          history.push({ handle, scene: key })
          if (op === 'clear') {
            assert.equal(await handle.clear(), true)
            store.delete(key)
          }
        }
      }
      for (const mode of ['session', 'persistent']) {
        for (const [key, seed] of expected[mode]) assert.equal((await openSeed(key, mode)).seed, seed)
      }
    }))
})
