import { inspect, isDeepStrictEqual } from 'node:util'

function run(read, capture) {
  try {
    const value = read()
    if (typeof value?.then === 'function') {
      Promise.resolve(value).catch(() => {})
      throw new TypeError('Comparison samples must be synchronous')
    }
    return { value: capture ? capture(value) : value }
  } catch (error) {
    return { error }
  }
}

function failure(result) {
  if (!Object.hasOwn(result, 'error')) return
  const { error } = result
  if (error instanceof Error) return { name: error.name, message: error.message }
  return { thrown: error }
}

function describe(error) {
  if (!error) return 'returned'
  if (Object.hasOwn(error, 'thrown')) return 'threw ' + inspect(error.thrown, { customInspect: false })
  return 'threw ' + error.name + ': ' + error.message
}

export function attempt(at, read) {
  const result = run(read)
  const error = failure(result)
  if (error) throw new Error(at + ' ' + describe(error), { cause: result.error })
  return result.value
}

// Run both before diagnosing either. Matching crashes are still failures.
export function pair(at, baseline, candidate, capture) {
  const left = run(baseline, capture), right = run(candidate, capture)
  const before = failure(left), after = failure(right)
  if (!before && !after) return [left.value, right.value]

  let code
  if (!before) code = 'regression'
  else if (!after) code = 'baseline-only'
  else code = isDeepStrictEqual(before, after) ? 'shared-failure' : 'different-failures'
  const message = at + ' ' + code + ' (baseline ' + describe(before) + ', candidate ' + describe(after) + ')'
  const error = new Error(message, { cause: { baseline: left.error, candidate: right.error } })
  error.code = code
  throw error
}
