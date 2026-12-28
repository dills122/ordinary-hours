import { cursor } from './timeline.js'
import { archive, inspect, settings } from './checkpoint.js'
import { integer } from './time.js'

// Pause between bounded batches, including in the middle of a busy timestamp.
// Keep the working cursor private until every step through the target is done.
async function replay(work, target, record, maxSteps, options = {}) {
  const { signal, onProgress, budget = maxSteps, batchSize = 1000 } = options
  for (const value of [budget, batchSize]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new RangeError('budget and batchSize must be positive integers')
  }
  let steps = 0
  for (;;) {
    signal?.throwIfAborted()
    const part = work.advance(target, record, Math.min(budget - steps, batchSize, maxSteps))
    steps += part.steps
    onProgress?.({ steps, time: part.time, target, done: part.done })
    signal?.throwIfAborted()
    if (part.done) return
    if (steps >= budget) throw new RangeError('Replay exceeded its total step budget')
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

export function playback(config, sample, options, checkpoint, storage) {
  const { clock, now, maxSteps } = config
  const spec = options === undefined ? null : settings(config, options)
  const cache = spec && archive(spec)
  let live, lastTime, busy = false
  let lastSaved, pending = Promise.resolve()

  function enabled() {
    if (!cache) throw new Error('Set checkpoints.key and checkpoints.revision to enable checkpoints')
    return cache
  }

  function select(time, history = false, isolated = false) {
    const point = cache?.before(time, history)
    const reusable = live && !busy && (history ? cache && lastTime < time : lastTime <= time)
    if (reusable && (!point || lastTime >= point.time)) {
      return isolated || history ? cursor(config, live.capture()) : live
    }
    return cursor(config, point ? cache.resume(point) : undefined)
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
    if (!live || busy) throw new Error('A successful read is required before saving')
    return store(lastTime, live)
  }

  function sampleAt(work, stamp) {
    const { time, day, dayProgress, phase, drift } = stamp
    const snapshot = { time, day, dayProgress, ...work.snapshot(time) }
    const signals = sample ? sample({ ...structuredClone(snapshot), phase, drift }) : {}
    return { ...snapshot, signals }
  }

  function publish(work, stamp) {
    const snapshot = sampleAt(work, stamp)
    if (storage && (lastSaved === undefined || stamp.time - lastSaved >= spec.interval)) store(stamp.time, work)
    live = work
    lastTime = snapshot.time
    return snapshot
  }

  function at(time = now()) {
    const stamp = clock(time)
    const work = select(time)
    busy = true
    try {
      work.advance(time)
      if (cache) return publish(work, stamp)
    } catch (error) {
      live = undefined
      throw error
    } finally { busy = false }
    // In the original synchronous API an advance is complete even if sampling
    // signals throws. Keep that cursor so the next read has the same step cost.
    live = work
    lastTime = time
    return sampleAt(work, stamp)
  }

  async function atAsync(time = now(), options) {
    const stamp = clock(time)
    const work = select(time, false, true)
    await replay(work, time, undefined, maxSteps, options)
    return publish(work, stamp)
  }

  function history(from, to) {
    clock(from)
    if (!Number.isSafeInteger(to) || to < from) throw new RangeError('to must be an integer of at least ' + from)
    clock(to)
    const log = []
    const record = event => { if (event.start >= from) log.push(event) }
    return { log, record }
  }
  function events(from, to) {
    const { log, record } = history(from, to)
    if (from < to) select(from, true).advance(to - 1, record)
    return log
  }
  async function eventsAsync(from, to, options) {
    const { log, record } = history(from, to)
    if (from < to) await replay(select(from, true), to - 1, record, maxSteps, options)
    return log
  }

  function next(type, { within } = {}) {
    if (!config.rules.has(type)) throw new Error('Unknown rule ' + type)
    integer(within, 'within', 0)
    if (!live || busy) throw new Error('A completed read is required before forecasting')
    const target = lastTime + within
    clock(target)
    if (!within) return null
    // All starts at lastTime have run. Branch from that exact cursor even
    // without checkpoints, and never publish or save the speculative branch.
    const future = cursor(config, live.capture())
    return future.advance(target, undefined, undefined, type).event ?? null
  }

  const world = {
    get seed() { return config.seed },
    get epoch() { return config.epoch },
    get persistence() { return storage?.mode ?? 'off' },
    at, events, atAsync, eventsAsync, next, save,
    inspectCheckpoint: point => inspect(spec, point),
    restore: point => enabled().restore(point),
    async flush() {
      if (storage && live && lastSaved !== lastTime) save()
      await pending
      return storage?.mode === 'indexeddb'
    }
  }
  function ready() {
    if (checkpoint !== undefined) enabled().restore(checkpoint)
    return world
  }
  if (!storage) return ready()
  return storage.read(spec).then(points => {
    for (const point of points) cache.restore(point)
    // Only persisted records count toward the save interval. A bundled
    // checkpoint may still need to be saved on this visitor's first read.
    lastSaved = cache.before(Infinity)?.time
    return ready()
  })
}
