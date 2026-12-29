import { accept, remember, sameBranch } from './checkpoint.js'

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
    async firstVisit(start, open) {
      const row = ['first', key, seed]
      const stored = await attempt(row)
      if (Number.isSafeInteger(stored)) return open(stored)
      if (mode === 'memory' && firstVisits.has(id)) return open(firstVisits.get(id))

      // Validate the entire open, including saved games, before claiming a
      // start time. Recheck inside the write transaction in case a tab won.
      const world = await open(start)
      let epoch = await attempt(row, prior => Number.isSafeInteger(prior) ? prior : start)
      if (epoch === undefined) {
        if (!firstVisits.has(id)) firstVisits.set(id, start)
        epoch = firstVisits.get(id)
      }
      return epoch === start ? world : open(epoch)
    },
    async read(spec, game) {
      // Older releases may rewrite their own cache. Keep game saves separate.
      const games = await attempt(['points', spec.gameIdentity])
      if (Array.isArray(games) && games.length) return { games: true, points: games }
      if (game) return { points: [] }
      const rows = await attempt(['points', spec.identity])
      return { points: Array.isArray(rows) ? rows : [] }
    },
    async write(spec, point) {
      await attempt(['points', point.identity], rows => {
        const points = []
        if (Array.isArray(rows)) {
          for (const row of rows) {
            const valid = accept(spec, row)
            if (valid && valid.identity === point.identity &&
                (point.identity === spec.identity || sameBranch(valid, point))) {
              remember(points, valid, spec.keep)
            }
          }
        }
        remember(points, point, spec.keep)
        return points
      })
    }
  }
}
