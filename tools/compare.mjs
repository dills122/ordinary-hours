import { inspect, isDeepStrictEqual } from 'node:util'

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
        const missing = Object.hasOwn(expected, key) ? 'present, observed missing' : 'missing, observed present'
        throw new Error(at + field + ' expected ' + missing)
      }
      check(expected[key], observed[key], at + field, seen)
    }
  }
  throw new Error(at + ' expected ' + inspect(expected) + ', observed ' + inspect(observed))
}

// Each runtime supplies a version label, createWorld and optionally createHistory.
// Save the reference on the first sample and keep it running as the control.
export function compare(reference, candidate, { world, times, history, days }) {
  if (!reference.version || !candidate.version) throw new Error('Label both runtime versions')
  const passed = [], unsupported = []
  const versions = reference.version + ' → ' + candidate.version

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
    const before = reference[make](options), after = candidate[make](options)
    const supportsRestore = (!timeline || options.checkpoints) && before.save && after.restore
    const restored = supportsRestore ? candidate[make](options) : null
    for (const [index, date] of dates.entries()) {
      const expected = before.at(date)
      check(expected, after.at(date), prefix + label + ' ' + unit + date)
      if (!restored) continue
      const at = prefix + resume + ' ' + unit + date
      if (index === 0) {
        const point = before.save()
        if (!restored.restore(structuredClone(point))) {
          const reason = restored.inspectCheckpoint?.(point)?.reason ?? 'refused'
          throw new Error(at + ' failed (' + reason + ')')
        }
      }
      check(expected, restored.at(date), at)
    }
    passed.push(label)
    if (restored) passed.push(resume)
    else unsupported.push(resume)
    if (timeline) {
      const edges = [...new Set(dates)].sort((a, b) => a - b)
      if (edges.length < 2 || !before.events || !after.events) {
        unsupported.push('logs')
        return
      }
      for (let i = 1; i < edges.length; i++) {
        const from = edges[i - 1], to = edges[i]
        check(before.events(from, to), after.events(from, to), prefix + 'logs [' + from + ', ' + to + ')')
      }
      passed.push('logs')
    }
  }

  if (!world && !history) throw new Error('Supply a world or a history')
  if (world) sample('world', world, times)
  if (history) sample('history', history, days)
  return { passed, unsupported }
}
