// Keep world creation synchronous and independent of browser storage.
export function freshSeed() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

const namespace = 'living-timeline:v1'
const memory = new Map()

// Opening and clearing both compare and update in one read/write transaction.
// A concurrent first visit must read the seed committed by the winning tab.
function persistent(key, remove) {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(namespace, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('seeds')
    request.onerror = () => reject(request.error)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('Seed storage is blocked'))
    }
    request.onsuccess = () => {
      const db = request.result
      try {
        // The caller already fell back or abandoned a clear. A late open
        // must close without creating or deleting a persistent seed.
        if (blocked) return
        const tx = db.transaction('seeds', 'readwrite')
        const seeds = tx.objectStore('seeds')
        const read = seeds.get(key)
        let result, failure
        tx.onabort = () => reject(failure ?? tx.error ?? new Error('Seed operation aborted'))
        tx.oncomplete = () => resolve(result)
        read.onsuccess = () => {
          try {
            const value = read.result
            if (remove !== undefined) {
              result = value === remove
              if (result) seeds.delete(key)
            } else if (typeof value === 'string' && value.length) {
              result = value
            } else {
              result = freshSeed()
              seeds.put(result, key)
            }
          } catch (error) {
            failure = error
            tx.abort()
          }
        }
      } catch (error) {
        reject(error)
      } finally {
        db.close() // close after the transaction, including on error
      }
    }
  })
}

function session(key, remove) {
  const storage = window.sessionStorage
  const name = namespace + ':' + key
  const seed = storage.getItem(name)
  if (remove !== undefined) {
    if (seed !== remove) return false
    storage.removeItem(name)
    return true
  }
  if (seed) return seed
  const value = freshSeed()
  storage.setItem(name, value)
  if (storage.getItem(name) !== value) throw new Error('Session storage unavailable')
  return value
}

export async function openSeed(key, mode = 'persistent') {
  if (typeof key !== 'string' || !key.trim()) throw new TypeError('A scene key is required')
  if (!['session', 'persistent'].includes(mode)) throw new TypeError('Invalid seed mode')
  if (typeof window === 'undefined') throw new Error('openSeed requires a browser window')

  const name = mode + ':' + key
  const store = mode === 'session' ? session : persistent
  if (!memory.has(name)) {
    try {
      const seed = await store(key)
      return Object.freeze({ seed, mode, clear: async () => store(key, seed) })
    } catch {
      // Storage may be blocked or full. Never present this as a saved visit.
      if (!memory.has(name)) memory.set(name, freshSeed())
    }
  }
  const seed = memory.get(name)
  const clear = async () => memory.get(name) === seed && memory.delete(name)
  return Object.freeze({ seed, mode: 'memory', clear })
}
