import { accept, remember } from './checkpoint.js'

// Keep the existing seed database and its schema untouched. Each operation
// closes its connection. Read, merge and write in one transaction across tabs.
export function transaction(key, update) {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open('living-timeline:checkpoints:v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('worlds')
    request.onerror = () => reject(request.error)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Checkpoint storage is blocked'))
    }
    request.onsuccess = () => {
      const db = request.result
      try {
        if (blocked) return
        const tx = db.transaction('worlds', update ? 'readwrite' : 'readonly')
        const store = tx.objectStore('worlds')
        const read = store.get(key)
        let result, failure
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('Storage operation aborted'))
        tx.oncomplete = () => resolve(result)
        read.onsuccess = () => {
          try {
            result = update ? update(read.result) : read.result
            if (update) store.put(result, key)
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
      } catch (error) {
        reject(error)
      } finally { db.close() }
    }
  })
}

const firstVisits = new Map()

export function persistence(key, seed, available) {
  let mode = available ? 'indexeddb' : 'memory'
  async function attempt(id, update) {
    if (mode === 'indexeddb') {
      try { return await transaction(id, update) }
      catch { mode = 'memory' }
    }
  }
  const id = JSON.stringify([key, seed])
  return {
    get mode() { return mode },
    async firstVisit(backstory) {
      const now = Date.now() - backstory
      const time = await attempt(['first', key, seed], stored => Number.isSafeInteger(stored) ? stored : now)
      if (time !== undefined) return time
      if (!firstVisits.has(id)) firstVisits.set(id, now)
      return firstVisits.get(id)
    },
    async read(spec) {
      const rows = await attempt(['points', spec.identity])
      return Array.isArray(rows) ? rows : []
    },
    async write(spec, point) {
      await attempt(['points', spec.identity], rows => {
        const points = []
        if (Array.isArray(rows)) {
          for (const row of rows) {
            const valid = accept(spec, row)
            if (valid) remember(points, valid, spec.keep)
          }
        }
        remember(points, point, spec.keep)
        return points
      })
    }
  }
}
