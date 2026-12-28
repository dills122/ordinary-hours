import { transaction } from './storage.js'

const integer = Number.isSafeInteger

function sync(value) {
  if (typeof value?.then === 'function') {
    Promise.resolve(value).catch(() => {})
    throw new TypeError('History callbacks must be synchronous')
  }
  return value
}

function model(value) {
  if (!sync(value) || typeof value !== 'object') throw new TypeError('History state must be an object')
  return value
}

// A day-indexed companion for hosts whose story state lives outside createWorld.
// A rewind never replaces the current model or runs its callbacks a second time.
export function createHistory({
  key, seed, revision, start = 0, keep = 32, maxSteps = 250_000, initial, step, hydrate
}) {
  for (const value of [key, seed, revision]) {
    if (typeof value !== 'string' || !value.trim()) throw new TypeError('History needs a key, seed and revision')
  }
  if (!integer(start) || !integer(keep) || keep < 1 || !integer(maxSteps) || maxSteps < 1) {
    throw new RangeError('History needs an integer start and positive integer keep and maxSteps')
  }
  if (typeof step !== 'function' || typeof initial !== 'function' ||
      (hydrate !== undefined && typeof hydrate !== 'function')) throw new TypeError('Invalid history callback')

  const identity = JSON.stringify(['history-v1', key, revision, seed, start])
  const id = ['history', identity]
  const fresh = () => ({ state: model(initial()), day: null, rows: new Map() })
  let live = fresh(), past, busy = false

  function at(day) {
    if (!integer(day) || day < start) throw new RangeError('Day outside history')
    if (busy) throw new Error('Cannot read history during a step')
    if (live.rows.has(day)) return live.rows.get(day)
    let cursor = live
    if (live.day !== null && day < live.day) {
      if (past?.rows.has(day)) return past.rows.get(day)
      if (!past || day < past.day) past = fresh()
      cursor = past
    }
    const first = cursor.day === null ? start : cursor.day + 1
    if (day - first >= maxSteps) throw new RangeError('History exceeded maxSteps')
    busy = true
    try {
      for (let n = first; n <= day; n++) {
        const record = sync(step(cursor.state, n))
        cursor.rows.set(n, record)
        if (cursor.rows.size > keep) cursor.rows.delete(n - keep)
        cursor.day = n
      }
      return cursor.rows.get(day)
    } catch (error) {
      // A failed step may have mutated the model. Never save that cursor.
      if (cursor === live) live = fresh()
      else past = undefined
      throw error
    } finally { busy = false }
  }

  function save() {
    if (busy || live.day === null) throw new Error('A completed history read is required')
    // One clone preserves links between the model and its recent records.
    return structuredClone({ identity, day: live.day, first: live.rows.keys().next().value,
      state: live.state, records: [...live.rows.values()] })
  }

  function valid(p) {
    return p?.identity === identity && integer(p.day) && integer(p.first) && p.first >= start &&
      Array.isArray(p.records) && p.records.length > 0 && p.day - p.first === p.records.length - 1 &&
      p.state !== null && typeof p.state === 'object'
  }

  function restore(point) {
    if (busy || live.day !== null) return false
    try {
      if (!valid(point)) return false
      const { state, day, records } = structuredClone(point)
      const rows = new Map()
      for (let i = Math.max(0, records.length - keep); i < records.length; i++) {
        rows.set(day - (records.length - 1 - i), records[i])
      }
      const restored = hydrate ? model(hydrate(state, day, records)) : state
      live = { state: restored, day, rows }
      return true
    } catch { return false }
  }

  return {
    at, save, restore,
    get state() { return live.state },
    get day() { return live.day },
    get size() { return live.rows.size },
    async load(through = Infinity) {
      try {
        const point = await transaction(id)
        return point?.day <= through && restore(point)
      } catch { return false }
    },
    async flush() {
      if (busy || live.day === null) return false
      try {
        const point = save()
        const result = await transaction(id, old => valid(old) && old.day > point.day ? old : point)
        return result === point
      } catch { return false }
    }
  }
}
