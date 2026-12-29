import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorld, DAY, HOUR, MINUTE } from '../src/index.js'
import { rollingVisits, joinStarts, detroitDepartures } from '../examples/calendar.js'

test('overlapping views preserve visits, simultaneous starts and instants at New Year', () => {
  const seam = Date.UTC(2027, 0, 1)
  const width = 3 * MINUTE
  const config = {
    seed: 'Library',
    plan({ time, after }) {
      if (time === seam - 2 * width) after('visit', 0, 'overnight', 9 * MINUTE)
      if (time === seam - width) after('visit', 0, 'leaving', width)
      if (time === seam) {
        after('visit', 0, 'arriving', MINUTE)
        after('visit', 0, 'bell', 0)
        after('visit', MINUTE, 'reader', MINUTE)
      }
    }
  }
  const make = () => rollingVisits({ ...config, longest: 9 * MINUTE })
  const street = make()
  const continuous = createWorld({ ...config, epoch: seam - 2 * width, dayLength: width, rules: { visit: {} } })
  const left = street.at(seam - 2 * MINUTE)
  const right = street.at(seam)
  assert.deepEqual(left.active, continuous.at(left.from).active)
  assert.deepEqual(right.active, continuous.at(seam).active)
  assert.deepEqual(right.active.map(e => [e.data, e.progress]), [['overnight', 2 / 3], ['arriving', 0]])
  const log = joinStarts(left, right)
  assert.deepEqual(log.map(e => e.data), ['arriving', 'bell', 'reader'])
  assert.deepEqual(log, continuous.events(left.from, right.to))
  assert.deepEqual(make().at(seam), right)
  assert.deepEqual(street.at(left.from), left)
  street.at(seam + DAY)
  assert.deepEqual(street.at(seam), right)
})

test('seeded plans regenerate the same visits after eviction', () => {
  const street = rollingVisits({
    seed: 'Library', longest: MINUTE,
    plan({ time, random, after }) { after('visit', 0, random('reader/' + time), MINUTE) }
  })
  const first = street.at(0)
  assert.notEqual(street.at(DAY).starts[0].data, first.starts[0].data)
  assert.deepEqual(street.at(0), first)
})

test('rolling plans reject missed starts and visits beyond their declared overlap', () => {
  const view = (delay, duration) => rollingVisits({
    seed: 'Library', longest: MINUTE,
    plan({ after }) { after('visit', delay, null, duration) }
  })
  assert.throws(() => view(3 * MINUTE, 0).at(0), /own three-minute interval/)
  assert.throws(() => view(0, MINUTE + 1).at(0), /declared length/)
})

test('Detroit skips missing departures and keeps both repeated times in any host zone', t => {
  const old = process.env.TZ
  t.after(() => {
    if (old === undefined) delete process.env.TZ
    else process.env.TZ = old
  })
  for (const zone of ['UTC', 'Pacific/Auckland']) {
    process.env.TZ = zone
    const normal = Date.parse('2026-01-01T00:00:00-05:00')
    const spring = Date.parse('2026-03-08T00:00:00-05:00')
    const autumn = Date.parse('2026-11-01T00:00:00-04:00')
    const times = trips => trips.map(e => [e.data, new Date(e.start).toISOString().slice(11, 16)])
    assert.deepEqual(times(detroitDepartures('park', normal, normal + DAY)), [['01:30', '06:30'], ['02:30', '07:30']])
    assert.deepEqual(times(detroitDepartures('park', spring, spring + 23 * HOUR)), [['01:30', '06:30']])
    const trips = detroitDepartures('park', autumn, autumn + 25 * HOUR)
    assert.deepEqual(times(trips), [['01:30', '05:30'], ['01:30', '06:30'], ['02:30', '07:30']])
    assert.notEqual(trips[0].id, trips[1].id)
    assert.throws(() => detroitDepartures('park', spring, spring + DAY), RangeError)
    assert.throws(() => detroitDepartures('park', autumn, autumn + DAY), RangeError)
  }
})
