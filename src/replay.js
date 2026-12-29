import { cursor } from './timeline.js'
import { archive, inspect, migrate, portable, settings, validateDeeds } from './checkpoint.js'
import { integer } from './time.js'

// Pause between bounded batches, including in the middle of a busy timestamp.
// Keep the working cursor private until every step through the target is done.
async function replay(work, target, record, maxSteps, signal, options = {}) {
  const { onProgress, budget = maxSteps, batchSize = 1000 } = options
  for (const value of [budget, batchSize]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError('budget and batchSize must be positive integers')
  }
  let steps = 0
  for (;;) {
    signal?.throwIfAborted()
    const part = work.advance(target, { record, slice: Math.min(budget - steps, batchSize, maxSteps) })
    steps += part.steps
    onProgress?.({ steps, time: part.time, target, done: part.done })
    signal?.throwIfAborted()
    if (part.done) return
    if (steps >= budget) throw new RangeError('Replay exceeded its total step budget')
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

export function playback(config, sample, options, checkpoint, storage, deeds) {
  const { clock, now, maxSteps } = config
  const journal = { deeds: structuredClone(deeds === undefined ? [] : deeds), explicit: deeds !== undefined, locked: false }
  config.journal = journal
  const spec = options === undefined ? null : settings(config, options)
  const cache = spec && archive(spec)
  let live, lastTime, busy = false
  // Compare request order, not timestamps. A deliberate rewind can win.
  let requested = 0, published = 0
  let furthest = config.epoch, readers = 0, writing = false
  let lastSaved, pending = Promise.resolve()

  function enabled() {
    if (!cache) throw new Error('Set checkpoints.key and checkpoints.revision to enable checkpoints')
    return cache
  }

  function checkTime(time, field) {
    if (journal.base && Number.isSafeInteger(time) && time < journal.base.time) {
      throw new RangeError('Cannot read before the migration boundary')
    }
    return clock(time, field)
  }

  function select(time, history = false, isolated = false) {
    const point = cache?.before(time, history)
    const reusable = live && !busy && (history ? cache && lastTime < time : lastTime <= time)
    if (reusable && (!point || lastTime >= point.time)) {
      return isolated || history ? cursor(config, live.capture()) : live
    }
    return cursor(config, cache?.resume(point))
  }

  function store(time, work) {
    const point = cache.save(time, work)
    if (storage) {
      lastSaved = point.time
      pending = pending.then(() => storage.write(spec, point))
    }
    return point
  }

  function save() {
    enabled()
    if (!live || busy || writing) throw new Error('A successful read is required before saving')
    return store(lastTime, live)
  }

  function sampleAt(work, stamp) {
    const { time, day, dayProgress, phase, drift } = stamp
    const snapshot = { time, day, dayProgress, ...work.snapshot(time) }
    const signals = sample ? sample({ ...structuredClone(snapshot), phase, drift }) : {}
    return { ...snapshot, signals }
  }

  function publish(work, stamp, request, signal) {
    signal?.throwIfAborted()
    const snapshot = sampleAt(work, stamp)
    // Sampling can abort a read or synchronously request another frame.
    signal?.throwIfAborted()
    if (request < published) return snapshot
    if (storage && (lastSaved === undefined || stamp.time - lastSaved >= spec.interval)) store(stamp.time, work)
    commit(work, stamp.time)
    published = request
    return snapshot
  }

  function commit(work, time) {
    live = work
    lastTime = time
    furthest = Math.max(furthest, time)
    journal.locked = true
  }

  function at(time = now()) {
    if (writing) throw new Error('World is busy')
    const request = ++requested
    const stamp = checkTime(time)
    // When reads overlap, the last successful frame may still win even if
    // this advance throws. Do not mutate that frame's cursor in place.
    const overlap = readers !== 0
    const work = select(time, false, overlap)
    busy = true
    try {
      work.advance(time)
      if (cache || overlap) return publish(work, stamp, request)
    } catch (error) {
      if (!overlap) live = undefined
      throw error
    } finally { busy = false }
    // In the original synchronous API an advance is complete even if sampling
    // signals throws. Keep that cursor so the next read has the same step cost.
    commit(work, time)
    published = request
    return sampleAt(work, stamp)
  }

  async function atAsync(time = now(), options) {
    if (writing) throw new Error('World is busy')
    const request = ++requested
    const signal = options?.signal
    const stamp = checkTime(time)
    const work = select(time, false, true)
    readers++
    try {
      await replay(work, time, undefined, maxSteps, signal, options)
      return publish(work, stamp, request, signal)
    } finally { readers-- }
  }

  function checkRange(from, to) {
    if (writing) throw new Error('World is busy')
    checkTime(from, 'from')
    clock(to, 'to')
    if (to < from) throw new RangeError('to cannot precede from (' + from + ' milliseconds)')
  }

  function history(from, to) {
    checkRange(from, to)
    const log = []
    const record = event => { if (event.start >= from) log.push(event) }
    return { log, record }
  }
  function events(from, to) {
    const { log, record } = history(from, to)
    readers++
    try {
      if (from < to) select(from, true).advance(to - 1, { record })
    } finally { readers-- }
    return log
  }
  async function eventsAsync(from, to, options) {
    const signal = options?.signal
    const { log, record } = history(from, to)
    readers++
    try {
      if (from < to) await replay(select(from, true), to - 1, record, maxSteps, signal, options)
      else await Promise.resolve() // Give empty ranges the same cancellation boundary.
      signal?.throwIfAborted()
      return log
    } finally { readers-- }
  }

  function trace(from, to, { limit = 100 } = {}) {
    checkRange(from, to)
    integer(limit, 'limit', 1)
    const entries = []
    let truncated = false
    function decide(time, type, id, outcome) {
      if (time < from || time >= to) return
      if (entries.length === limit) truncated = true
      else entries.push({ time, type, id, outcome })
    }
    readers++
    try {
      // Start strictly before the lower bound so ties at from are observable.
      // Share one step budget across both advances. Never publish this cursor.
      const work = select(from, true)
      const { steps } = work.advance(from, { decide })
      const active = structuredClone(work.visible(from))
      if (to > from) work.advance(to - 1, { decide, steps })
      return { active, entries, truncated }
    } finally { readers-- }
  }

  function next(type, { within, where } = {}) {
    if (!config.rules.has(type)) throw new Error('Unknown rule ' + type)
    integer(within, 'within', 0)
    if (where !== undefined) {
      if (typeof where !== 'function') throw new TypeError('where must be a function')
      if (Object.prototype.toString.call(where) === '[object AsyncFunction]') throw new TypeError('where must be synchronous')
    }
    if (!live || busy || writing) throw new Error('A completed read is required before forecasting')
    const target = lastTime + within
    clock(target, 'forecast time')
    if (!within) return null
    function matches(event) {
      if (event.type !== type) return false
      if (where === undefined) return true
      // A skipped event may still be active or waiting for its end hook.
      const result = where(structuredClone(event))
      if (typeof result === 'boolean') return result
      if (typeof result?.then === 'function') Promise.resolve(result).catch(() => {})
      throw new TypeError('where must return a boolean synchronously')
    }
    // All starts at lastTime have run. Branch from that exact cursor even
    // without checkpoints, and never publish or save the speculative branch.
    const future = cursor(config, live.capture())
    readers++
    try {
      return future.advance(target, { matches }).event ?? null
    } finally { readers-- }
  }

  function record(type, data = null, time = now()) {
    if (busy || readers || writing) throw new Error('World is busy')
    checkTime(time)
    if (!config.rules.has(type)) throw new Error('Unknown rule ' + type)
    if (time < furthest || time < journal.deeds.at(-1)?.time) throw new RangeError('Cannot record in the past')
    const sequence = (journal.base?.sequence ?? 0) + journal.deeds.length + 1
    integer(sequence, 'deed sequence', 1)
    const entry = { id: 'deed/' + sequence, type, time, data: structuredClone(data) }
    portable(entry.data)
    // Speculate on a private cursor. A failed hook or exhausted step budget
    // must leave both the committed world and the input log untouched.
    const work = select(time, false, true)
    writing = true
    journal.deeds.push(entry)
    try {
      work.advance(time)
      if (storage) store(time, work)
      cache?.discardAfter(time)
      commit(work, time)
      return structuredClone(entry)
    } catch (error) {
      journal.deeds.pop()
      throw error
    } finally { writing = false }
  }

  function migratePoint(point, options) {
    enabled()
    if (storage || busy || readers || writing || live || journal.locked) {
      throw new Error('Migrate into a fresh createWorld with no deeds or checkpoint')
    }
    writing = true
    try {
      const boundary = migrate(spec, point, options)
      if (!cache.restore(boundary)) throw new Error('Invalid migrated checkpoint')
      commit(select(boundary.time), boundary.time)
      return boundary
    } finally { writing = false }
  }

  const world = {
    get seed() { return config.seed },
    get epoch() { return config.epoch },
    get persistence() { return storage?.mode ?? 'off' },
    get deeds() { return structuredClone(journal.deeds) },
    at, events, atAsync, eventsAsync, trace, next, record, save, migrate: migratePoint,
    inspectCheckpoint: point => inspect(spec, point),
    restore: point => {
      if (writing || busy || readers) return false
      return Boolean(enabled().restore(point))
    },
    async flush() {
      if (storage && live && lastSaved !== lastTime) save()
      await pending
      return storage?.mode === 'indexeddb'
    }
  }
  const game = typeof checkpoint?.identity === 'string' && checkpoint.identity.startsWith('["game/1",')
  function ready() {
    if (checkpoint !== undefined && !enabled().restore(checkpoint) && game) {
      throw new Error('Invalid or incompatible game checkpoint')
    }
    if (!journal.locked && journal.explicit) {
      validateDeeds(config, journal.deeds)
      journal.locked = true
    }
    return world
  }
  if (!storage) return ready()
  return storage.read(spec, game).then(({ points, games }) => {
    // Only a durable point with the full journal counts toward the save
    // interval. A bundled point or a retried action may still need writing.
    for (const point of points) {
      const restored = cache.restore(point)
      if (restored && restored.complete && (lastSaved === undefined || restored.time > lastSaved)) {
        lastSaved = restored.time
      }
    }
    if (games && !journal.locked) throw new Error('Invalid or incompatible stored game checkpoint')
    return ready()
  })
}
