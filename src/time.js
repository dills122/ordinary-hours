export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

// Validate before arithmetic. Even constructing an error must not coerce a host object.
export function timestamp(value, field) {
  if (Number.isSafeInteger(value)) return value
  if (!Number.isFinite(value)) throw new RangeError(field + ' must be finite. Supply integer milliseconds.')
  if (!Number.isInteger(value)) {
    throw new RangeError(field + ' must use integer milliseconds. Convert fractional times before calling the engine.')
  }
  throw new RangeError(field + ' must be a safe integer in milliseconds (' +
    Number.MIN_SAFE_INTEGER + ' to ' + Number.MAX_SAFE_INTEGER + ').')
}

export function integer(value, label, min = Number.MIN_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(label + ' must be an integer of at least ' + min)
  }
  return value
}

// Reusable offsets for plan(). A plan runs within one replay step, so the
// engine's step budget alone cannot stop a mistaken millisecond cadence.
export function recurring({ every, from = 0, until = DAY, limit = 10_000 }) {
  integer(every, 'every', 1)
  integer(from, 'from', 0)
  integer(until, 'until', from)
  integer(limit, 'limit', 1)
  if (until - from > every * limit) throw new RangeError('Recurring schedule exceeds limit')
  return {
    *[Symbol.iterator]() {
      for (let at = from; at < until; at += every) yield at
    }
  }
}

// A rule fragment. The engine already queues the finish across day boundaries.
export function overnight(start, end, dayLength = DAY) {
  integer(dayLength, 'dayLength', 1)
  integer(start, 'start', 0)
  integer(end, 'end', 0)
  if (start >= dayLength || end > start) {
    throw new RangeError('Expected 0 <= end <= start < dayLength for an overnight event')
  }
  return { at: start, duration: dayLength - start + end }
}

function ease(elapsed, span) {
  if (elapsed >= span) return 1
  const t = elapsed / span
  return t * t * (3 - 2 * t)
}

// Absolute timestamps support civil dates of varying lengths. A period instead
// describes a fixed repeating clock and permits a window across its boundary.
export function seasonalTransition(time, { start, end, fadeIn = 0, fadeOut = fadeIn, period }) {
  integer(time, 'time')
  integer(start, 'start')
  integer(end, 'end')
  integer(fadeIn, 'fadeIn', 0)
  integer(fadeOut, 'fadeOut', 0)
  let span = end - start
  let elapsed = time - start
  if (period !== undefined) {
    integer(period, 'period', 1)
    if (start < 0 || start >= period || end < 0 || end > period) {
      throw new RangeError('Seasonal offsets must be within the period')
    }
    if (span < 0) span += period
    let position = time % period
    if (position < 0) position += period
    elapsed = position - start
    if (elapsed < 0) elapsed += period
  }
  integer(span, 'seasonal window length', 1)
  if (fadeIn + fadeOut > span) throw new RangeError('Seasonal fades must fit inside the window')
  if (elapsed < 0 || elapsed >= span) return 0
  return ease(elapsed, fadeIn) * ease(span - elapsed, fadeOut)
}
