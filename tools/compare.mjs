import { inspect, isDeepStrictEqual } from 'node:util'
import { attempt, pair } from './outcomes.mjs'

// Keep native comparison for Maps, typed arrays and cycles. Narrow a mismatch
// to one field when possible, without flattening data through JSON.
function check(expected, observed, at, seen = new Set()) {
  if (isDeepStrictEqual(expected, observed)) return
  if (expected && observed && typeof expected === 'object' && typeof observed === 'object' &&
      !seen.has(expected)) {
    seen.add(expected)
    for (const key of new Set([...Object.keys(expected), ...Object.keys(observed)])) {
      const field = Array.isArray(expected) ? '[' + key + ']' : '.' + key
      if (!Object.hasOwn(observed, key) || !Object.hasOwn(expected, key)) {
        const show = object => Object.hasOwn(object, key) ? inspect(object[key]) : '<missing>'
        throw new Error(at + field + ' expected ' + show(expected) + ', observed ' + show(observed))
      }
      check(expected[key], observed[key], at + field, seen)
    }
  }
  throw new Error(at + ' expected ' + inspect(expected) + ', observed ' + inspect(observed))
}

function populated(value) {
  if (value == null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  if (value instanceof Map || value instanceof Set) return value.size > 0
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value.byteLength > 0
  if (Object.getPrototypeOf(value) === Object.prototype) return Object.keys(value).length > 0
  return true
}

function logs(before, after, dates, prefix, report) {
  const edges = [...new Set(dates)].sort((a, b) => a - b)
  if (edges.length < 2 || !before.events || !after.events) {
    report.unsupported.push('logs')
    return
  }
  for (let i = 1; i < edges.length; i++) {
    const from = edges[i - 1], to = edges[i]
    const at = prefix + 'logs [' + from + ', ' + to + ')'
    const [a, b] = pair(at, () => before.events(from, to), () => after.events(from, to))
    check(a, b, at)
    report.counts.intervals++
    report.counts.events += a.length
  }
  if (report.counts.events) report.passed.push('logs')
  else report.empty.push('logs')
}

function restore(at, before, create, counts) {
  const point = attempt(at + ' save', () => before.save())
  const restored = attempt(at + ' setup', create)
  if (!attempt(at, () => restored.restore(structuredClone(point)))) {
    const reason = restored.inspectCheckpoint?.(point)?.reason ?? 'refused'
    throw new Error(at + ' failed (' + reason + ')')
  }
  counts.saves++
  counts.restores++
  return restored
}

// Keep the reference playing uninterrupted. A third, fresh instance checks
// the candidate's ability to continue from the first reference save.
export function compare(reference, candidate, { world, times, history, days, visible }) {
  if (!reference.version || !candidate.version) throw new Error('Label both runtime versions')
  if (!world && !history) throw new Error('Supply a world or a history')
  const left = reference.visible ?? visible, right = candidate.visible ?? visible
  const project = left !== undefined || right !== undefined
  if (project && (typeof left !== 'function' || typeof right !== 'function')) {
    throw new TypeError('Supply a visible function for both versions')
  }
  const passed = [], unsupported = [], empty = []
  const counts = {
    frames: 0, records: 0, intervals: 0, events: 0, visible: 0,
    saves: 0, restores: 0, restoredFrames: 0, restoredRecords: 0, restoredVisible: 0
  }
  const report = { passed, unsupported, empty, counts }
  const versions = reference.version + ' → ' + candidate.version
  let hasOutput = false

  function sample(kind, options, dates) {
    const timeline = kind === 'world'
    const make = timeline ? 'createWorld' : 'createHistory'
    const label = timeline ? 'frames' : 'records'
    const unit = timeline ? 'time ' : 'day '
    const resume = kind + ' restore'
    const prefix = versions + ' seed ' + options.seed + ' '
    if (!options.seed || !Array.isArray(dates) || !dates.length || !dates.every(Number.isSafeInteger)) {
      throw new Error('Supply a seed and integer samples for ' + kind)
    }
    if (!reference[make] || !candidate[make]) {
      unsupported.push(label, resume)
      if (timeline) unsupported.push('logs')
      return
    }
    const [before, after] = pair(prefix + make, () => reference[make](options), () => candidate[make](options))
    const supportsRestore = (!timeline || options.checkpoints) && before.save && after.restore
    const combined = timeline && project && history
    const show = project && (timeline || !world) &&
      (!combined || (reference.createHistory && candidate.createHistory))
    let restored, hostBefore, hostAfter, hostRestored
    // Explicit history probes may evict the very records needed for playback.
    // Drive separate histories from the frame clock, including the first save.
    if (show && combined) {
      [hostBefore, hostAfter] = pair(prefix + 'visible createHistory',
        () => reference.createHistory(history), () => candidate.createHistory(history))
    }
    function view(select, value, date, host) {
      const input = timeline
        ? { time: date, frame: value, day: value.day, record: host?.at(value.day) }
        : { day: date, record: value }
      // A history record may share data with the live host model.
      return select(structuredClone(input))
    }
    for (const [index, date] of dates.entries()) {
      const sampleAt = prefix + label + ' ' + unit + date
      const [expected, observed] = pair(sampleAt, () => before.at(date), () => after.at(date))
      let output
      if (show) {
        const at = prefix + 'visible ' + unit + date
        // A host may reuse the same scratch buffer on the next draw.
        const [a, b] = pair(at, () => view(left, expected, date, hostBefore),
          () => view(right, observed, date, hostAfter), structuredClone)
        check(a, b, at)
        output = a
        hasOutput ||= populated(a)
        counts.visible++
      }
      check(expected, observed, sampleAt)
      counts[label]++
      if (!supportsRestore) continue
      const at = prefix + resume + ' ' + unit + date
      if (index === 0) {
        restored = restore(at, before, () => candidate[make](options), counts)
        if (hostBefore?.save && hostAfter.restore) {
          hostRestored = restore(at + ' visible history', hostBefore, () => candidate.createHistory(history), counts)
        }
      }
      const [, resumed] = pair(at, () => expected, () => restored.at(date))
      check(expected, resumed, at)
      counts[timeline ? 'restoredFrames' : 'restoredRecords']++
      if (show && (!combined || hostRestored)) {
        const [, result] = pair(at + ' visible', () => output, () => view(right, resumed, date, hostRestored), structuredClone)
        check(output, result, at + ' visible')
        counts.restoredVisible++
      }
    }
    passed.push(label)
    if (restored) passed.push(resume)
    else unsupported.push(resume)
    if (timeline) logs(before, after, dates, prefix, report)
  }

  if (world) sample('world', world, times)
  if (history) sample('history', history, days)
  if (project) {
    if (!counts.visible) unsupported.push('visible')
    else if (!hasOutput) empty.push('visible')
    else passed.push('visible')
  }
  return report
}
