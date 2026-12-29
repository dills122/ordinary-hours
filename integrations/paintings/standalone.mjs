import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// Each host keeps a small cache of independent plans. Ask for the original
// starts within each plan's scope, including clipped starts at a boundary.
function windows(from, to, read) {
  const starts = []
  while (from < to) {
    const { end, events } = read(from)
    if (!(end > from)) throw new RangeError('Host window did not advance')
    starts.push(...events(from, Math.min(to, end)))
    from = end
  }
  return starts
}

async function library(file, runtime) {
  const { default: streets } = await import(file('world.js'))
  const seed = '1274'
  const chunk = 180_000
  const shift = 400 * DAY
  const boundary = 16 * HOUR + 48 * 60_000

  function open() {
    const plans = new Map()
    let daily
    // The host accepts the runtime as an argument. Keep references to its
    // own history and worlds so the probes use its exact authored schedules.
    const street = streets({
      createHistory(options) {
        daily = runtime.createHistory(options)
        return daily
      },
      createWorld(options) {
        const timeline = runtime.createWorld(options)
        plans.set(options.epoch, timeline)
        return timeline
      }
    }, seed)
    return {
      daily,
      at: time => street.at(time / 1000),
      events: (from, to) => windows(from, to, time => {
        const start = Math.floor(time / chunk) * chunk
        if (!plans.has(start + shift)) street.at(start / 1000)
        const timeline = plans.get(start + shift)
        return { end: start + chunk, events: (a, b) => timeline.events(a + shift, b + shift) }
      })
    }
  }

  return {
    world: { seed, epoch: 0 }, createWorld: open,
    times: [boundary - 1, boundary, boundary + 120_000, boundary + chunk, boundary - 1],
    history: { seed }, createHistory: () => open().daily, days: [0, 1, 15, 1, 16],
    visible: ({ frame, record }) => ({
      actors: frame.active, shops: frame.shops, weather: frame.weather, window: record.window
    }),
    clock: 'Scene ms from day zero, converted to seconds. Three-minute windows offset by 400 days.',
    notes: 'Transient worlds. Logs retain clipped starts and engine timestamps. Daily history supports restores.'
  }
}

async function park(file) {
  const { createPark, dayOf } = await import(file('code/park.js'))
  const { cast } = await import(file('code/walkers.js'))
  const seed = 'Farwell'
  const spring = Date.parse('2026-03-08T07:00:00Z')
  const fall = Date.parse('2026-11-01T06:00:00Z')
  return {
    world: { seed, epoch: Date.UTC(2026, 0, 1) },
    times: [spring - 1, spring, spring + 9 * HOUR, fall - 1, fall, fall + 11 * HOUR, spring],
    createWorld() {
      const town = createPark(seed)
      return {
        at(time) {
          const frame = town.sample(time)
          // Compare an actual admission decision for every route in addition
          // to the sampled day's dispatch table, weather and light.
          const admits = (type, length) =>
            Array.from({ length }, (_, id) => town.admits(type, id, frame.seconds))
          return { ...frame, walkers: admits('walk', cast.length), cars: admits('drive', frame.day.flows[0].drive.length) }
        },
        events: (from, to) => windows(from, to, time => {
          const day = town.plan(dayOf(time))
          return { end: day.end, events: (a, b) => day.program.filter(e => a <= e.start && e.start < b) }
        })
      }
    },
    visible: ({ frame: { title, sky, flight, walkers, cars } }) => ({ title, sky, flight, walkers, cars }),
    clock: 'Unix ms across the 23-hour and 25-hour Detroit days, including both clock changes.',
    notes: 'Transient daily plans. Logs cover program starts. Sampled frames include dispatch tables.'
  }
}

async function cafe(file) {
  const { FIRST, START, dayOf } = await import(file('src/almanac.js'))
  const { HOME, Town } = await import(file('src/town.js'))
  // Read event logs from the same private business-day factory as now().
  // Only expose the binding in a sibling module in this disposable copy.
  const source = await readFile(file('src/plan.js'), 'utf8')
  const probe = file('src/plan-probe.mjs')
  if (!source.includes('function makeWindow(n) {')) throw new Error('Missing business-day factory')
  await writeFile(probe, source + '\nexport { makeWindow }\n', { flag: 'wx' })
  const { now, makeWindow } = await import(probe)

  const epoch = FIRST * DAY + START
  return {
    world: { seed: HOME, epoch },
    times: [epoch, epoch + 7 * HOUR, epoch + DAY - 1, epoch + DAY, epoch + 8 * HOUR, epoch],
    createWorld: () => ({
      at: time => ({ ...now(time), day: dayOf(time) }),
      events: (from, to) => windows(from, to, time => {
        const day = dayOf(time)
        return { end: (day + 1) * DAY + START, events: makeWindow(day).world.events }
      })
    }),
    history: { seed: HOME }, days: [FIRST, FIRST + 1, FIRST + 35, FIRST, FIRST + 36],
    createHistory() {
      const town = new Town(HOME)
      return { at: day => town.day(day), save: () => town.save(), restore: point => town.restore(point) }
    },
    visible: ({ frame, record }) => ({ tracks: frame.tracks, cups: frame.cups, board: record.board }),
    clock: 'Unix ms at and around the 05:00 UTC business-day boundary in Kittisea.',
    notes: 'Transient worlds. Logs use the private makeWindow binding. Town history supports restores.'
  }
}

export async function standalone({ repo, root, runtime }) {
  const file = path => pathToFileURL(join(root, path))
  if (repo === 'library-street') return library(file, runtime)
  if (repo === 'capitol-park') return park(file)
  if (repo === 'open-all-night') return cafe(file)
  throw new Error('Unknown standalone painting ' + repo)
}
