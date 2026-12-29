import assert from 'node:assert/strict'
import { createWorld, DAY, MINUTE } from '../src/index.js'
import { depot } from '../examples/dense.js'
import { detroitDepartures, joinStarts, rollingVisits } from '../examples/calendar.js'

// Untimed controls. A business day, a sliding view and a local date each own
// starts differently. Check the boundaries before comparing replay costs.
export function calendarChecks() {
  const epoch = Date.UTC(2026, 0, 1, 5)
  const boundary = epoch + DAY
  const business = createWorld({ ...depot, epoch })
  const before = business.at(boundary - 1)
  const after = business.at(boundary)
  assert.deepEqual([before.day, after.day], [0, 1])
  assert.deepEqual([before.state.sent, after.state.sent], [360, 361])

  const views = rollingVisits({ seed: depot.seed, longest: 2 * MINUTE,
    plan({ after }) {
      for (const offset of [0, 2 * MINUTE]) after('visit', offset, null, 2 * MINUTE)
    }
  })
  const left = views.at(boundary - MINUTE), right = views.at(boundary)
  const starts = joinStarts(left, right)
  assert.deepEqual(starts.map(e => e.start - boundary), [-MINUTE, 0, 2 * MINUTE])
  assert.deepEqual(right.active.map(e => e.start - boundary), [-MINUTE, 0])

  const spring = detroitDepartures(depot.seed, Date.UTC(2026, 2, 8, 5), Date.UTC(2026, 2, 9, 4))
  const autumn = detroitDepartures(depot.seed, Date.UTC(2026, 10, 1, 4), Date.UTC(2026, 10, 2, 5))
  assert.deepEqual(spring.map(e => e.data), ['01:30'])
  assert.deepEqual(autumn.map(e => e.data), ['01:30', '01:30', '02:30'])
  return {
    sentAt05UTC: after.state.sent, distinctStarts: starts.length,
    activeAtBoundary: right.active.length, departuresIn23h: spring.length, departuresIn25h: autumn.length
  }
}
