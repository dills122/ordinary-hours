import { createWorld, createHistory, openWorld, DAY, HOUR, recurring, overnight, seasonalTransition,
  type PlanContext, type EventContext, type EndContext, type SignalContext, type RecurringOptions,
  type SeasonalTransitionOptions, type Timeline, type CheckpointStatus,
  type KeyedCooldown, type SelectionContext, type TimelineTrace, type DurationContext,
  type NextOptions, type WorldEvent } from 'ordinary-hours'
import { worldTime, type WorldTimeOptions } from 'ordinary-hours/helpers'

const rate: WorldTimeOptions = { epoch: 0, speed: 24 }
const instant = worldTime(rate, 60_000)
if (instant !== 1_440_000) throw new Error('Fixed-rate clock')

type State = { count: number }
type Data = { shift: number }
// A value typed as any can pass an assignment in either direction. Check the
// actual inferred types of author callbacks as well as their runtime results.
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false
type Expect<T extends true> = T
const times: RecurringOptions = { every: 3 * HOUR, from: 22 * HOUR, until: DAY + 5 * HOUR }
const winter: SeasonalTransitionOptions = { start: 337 * DAY, end: 7 * DAY, period: 365 * DAY, fadeIn: DAY }
function plan({ day, after }: PlanContext<State, Data>) {
  for (const at of recurring(times)) after('watch', at, { shift: day })
  // @ts-expect-error the scheduled payload must match Data
  if (false) after('watch', 0, { other: 'missing shift' })
}
function start({ state, event }: EventContext<State, Data>) {
  if (event.data) state.count++
}
function signals({ time }: SignalContext<State, Data>) {
  return { lights: seasonalTransition(time, winter) }
}
const world: Timeline<State, { lights: number }, Data> = createWorld({
  seed: 'North', epoch: 0, clock: () => DAY + HOUR, initial: { count: 0 }, plan, signals,
  rules: { closed: overnight(21 * HOUR, 7 * HOUR), watch: { start, duration: HOUR } }
})
const frame = await world.atAsync()
const forecast = world.next('watch', { within: DAY })
const status: CheckpointStatus = world.inspectCheckpoint(null)
if (forecast?.data?.shift !== 0 || status.ok || status.reason !== 'disabled') throw new Error('Game API')
if (frame.state.count !== 2 || frame.signals.lights !== 1 ||
    frame.active[1]?.data?.shift !== 0 || frame.active[0]?.type !== 'closed') {
  throw new Error('Wrong overnight frame')
}
const saved = { key: 'harbour', revision: '1' }
function relieve({ event, handoff }: EndContext<State, Data>) {
  handoff('rest', event.data, 2)
  // @ts-expect-error handoff payloads must match Data
  if (false) handoff('rest', { other: 1 })
}
const shift = createWorld<State, {}, Data>({ seed: 'port', epoch: 0, initial: { count: 0 },
  rules: {
    watch: { at: 0, duration: 1, data: () => ({ shift: 7 }), end: relieve },
    rest: { end({ handoff, event }) { handoff('report', event.data) } },
    report: { start(ctx) {
      // @ts-expect-error only an end hook can request a handoff
      if (false) ctx.handoff('watch')
    } }
  }
})
if (shift.at(1).active[0]?.data?.shift !== 7 || shift.events(3, 4)[0]?.type !== 'report') {
  throw new Error('Shift handoff')
}
const extra = createWorld<State, {}, Data>({ seed: 's', epoch: 0, checkpoints: saved, initial: { count: 0 },
  rules: { watch: { start({ cancel, end, state }) {
    cancel('watch', item => item.data?.shift === 12)
    // @ts-expect-error a handoff can explicitly pass null
    if (false) cancel('watch', item => item.data !== undefined && item.data.shift === 12)
    if (!end('absent')) state.count++
  } } }
})
const deed = extra.record('watch', { shift: 7 }, 1)
const next = createWorld<State, {}, Data>({ seed: 's', epoch: 0, initial: { count: 0 },
  checkpoints: { ...saved, revision: '2' } })
next.migrate<State>(extra.save(), { from: '1', migrateState: old => ({ count: old.count }) })
if (deed.data?.shift !== 7 || next.at(1).state.count !== 1) throw new Error('Game saves')
type Town = { people: Record<string, { home: boolean }> }
type Guest = { who: string }
const visits: KeyedCooldown<Guest> = { every: DAY, by: ({ data }) => data?.who ?? 'guest' }
function eligible({ read, data }: SelectionContext<Town, Guest> & { data: Guest | null }) {
  const home: boolean | undefined = read('people', data?.who ?? '', 'home')
  return home === true
}
const town = createWorld<Town, {}, Guest>({ seed: 'town', epoch: 0,
  initial: { people: { May: { home: true } } },
  plan({ after }) { after('visit', 1, { who: 'May' }) },
  rules: { visit: { occurrenceKey: ({ data }) => data?.who, cooldown: visits, when: eligible } }
})
town.record('visit', { who: 'May' }, 0)
if (town.events(0, 1).length !== 1) throw new Error('Keyed visit')
const trace: TimelineTrace<Guest> = town.trace(0, 2, { limit: 2 })
if (trace.truncated || trace.entries[1]?.outcome !== 'keyedCooldown') throw new Error('Timeline trace')

// An untyped field must fail even if TypeScript could assign it to a narrower type.
type UntypedKeys<T> = { [K in keyof T]-?: 0 extends (1 & T[K]) ? K : never }[keyof T]
type ExpectNone<T extends never> = T
type RuntimeChecks = ExpectNone<UntypedKeys<typeof import('ordinary-hours')> |
  UntypedKeys<DurationContext<Town, Guest>> | UntypedKeys<WorldEvent<Guest>> | UntypedKeys<typeof town>>

const cafe = createWorld({
  seed: 'cafe', epoch: 0, initial: ({ pick }) => ({ queue: pick('line', [1, 2]) }),
  rules: {
    seat: {
      at: 1,
      data({ pick }): Guest { return { who: pick('guest', ['Ada', 'Bea']) } },
      duration({ read, data }) {
        const count = read('queue')
        type Payload = Expect<Equal<typeof data, Guest | null>>
        type Queue = Expect<Equal<typeof count, number | undefined>>
        return (count ?? 0) + (data?.who === 'Bea' ? 2 : 1)
      },
      start({ state }) {
        type Queue = Expect<Equal<typeof state.queue, number>>
        state.queue++
      },
      end({ after, event }) {
        type Payload = Expect<Equal<typeof event.data, Guest | null>>
        after('leave', 1, event.data)
      }
    },
    leave: {}
  },
  signals: ({ state }) => ({ waiting: state.queue > 0 })
})
const waiting: boolean = cafe.at(0).signals.waiting
const seat = cafe.next('seat', { within: 1, where: e => e.data?.who === 'Bea' })
const who: string | undefined = seat?.data?.who
type Forecast = Expect<Equal<typeof seat, WorldEvent<Guest> | null>>
type Recorded = Expect<Equal<ReturnType<typeof cafe.record>['data'], Guest | null>>
type InferredSignals = Expect<Equal<ReturnType<typeof cafe.at>['signals'], { waiting: boolean }>>
if (!waiting || (seat && who !== 'Bea')) throw new Error('Filtered forecast')
const history = createHistory({ key: 'plates', seed: 'cafe', revision: '1',
  initial: () => ({ count: 0 }), step: (state, day) => ({ served: ++state.count, day }) })
const served: number = history.at(0).served
if (served !== 1) throw new Error('History inference')

async function browser() {
  const options: NextOptions<Guest> = { within: DAY, where: e => e.data?.who === 'May' }
  const w = await openWorld<Town, {}, Guest>({ epoch: 0, checkpoints: saved,
    initial: { people: {} }, rules: { visit: {
      duration: ({ data, read }) => read('people', data?.who ?? '', 'home') ? HOUR : 0
    } }
  })
  await w.atAsync(0)
  const event: WorldEvent<Guest> | null = w.next('visit', options)
  return event
}

if (false) {
  // @ts-expect-error unknown payloads need a type or narrowing
  createWorld({ epoch: 0 }).at(0).active[0]?.data?.who
  // @ts-expect-error the inferred guest has no surname
  seat?.data?.surname
  // @ts-expect-error history rows retain their field types
  const bad: string = history.at(0).served
  // @ts-expect-error an inferred signal is boolean
  const lights: number = cafe.at(0).signals.waiting
  // @ts-expect-error selectors must return milliseconds
  createWorld({ epoch: 0, rules: { visit: { duration: () => 'two minutes' } } })
  // @ts-expect-error duration selection is synchronous
  createWorld({ epoch: 0, rules: { visit: { duration: async () => 10 } } })
  // @ts-expect-error only known state keys can be read
  createWorld({ epoch: 0, initial: { size: 1 }, rules: { visit: { duration: ({ read }) => read('typo') ?? 0 } } })
  // @ts-expect-error filters must return booleans
  cafe.next('seat', { within: 2, where: event => event.start })
  // @ts-expect-error async predicates are rejected
  cafe.next('seat', { within: 2, where: async () => true })
  // @ts-expect-error a filtered event has a typed guest payload
  cafe.next('seat', { within: 2, where: e => e.data?.surname === 'May' })
  // @ts-expect-error forecast events do not have a progress field
  cafe.next('seat', { within: 2, where: e => e.progress > 0 })
  // @ts-expect-error occurrence keys must be strings or numbers when provided
  createWorld({ epoch: 0, rules: { visit: { occurrenceKey: () => false } } })
  // @ts-expect-error cooldown keys cannot be objects
  visits.by = () => ({ id: 1 })
  // @ts-expect-error deed payloads must match the world
  world.record('watch', { wrong: 12 })
  // @ts-expect-error migration transforms must be synchronous
  next.migrate<State>(extra.save(), { from: '1', migrateState: async state => state })
  // @ts-expect-error forecast horizons use integer milliseconds
  world.next('watch', { within: 'tomorrow' })
  // @ts-expect-error clock callbacks must be synchronous
  createWorld({ epoch: 0, clock: async () => 3 })
  // @ts-expect-error speed is a number
  worldTime({ epoch: 0, speed: '24' }, 60_000)
  // @ts-expect-error the host must supply its own wall time
  worldTime(rate)
  // @ts-expect-error a clock returns milliseconds
  const label: string = instant
  // @ts-expect-error durations must be numeric
  recurring({ every: 'hourly' })
}
