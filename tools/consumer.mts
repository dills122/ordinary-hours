import { createWorld, DAY, HOUR, recurring, overnight, seasonalTransition,
  type PlanContext, type EventContext, type EndContext, type SignalContext, type RecurringOptions,
  type SeasonalTransitionOptions, type Timeline, type CheckpointStatus,
  type KeyedCooldown, type SelectionContext, type TimelineTrace } from 'ordinary-hours'

type State = { count: number }
type Data = { shift: number }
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
    if (!end('absent')) state.count++
  } } }
})
const deed = extra.record('watch', { shift: 7 }, 1)
const next = createWorld<State, {}, Data>({ seed: 's', epoch: 0, checkpoints: { ...saved, revision: '2' } })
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
if (false) {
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
  // @ts-expect-error durations must be numeric
  recurring({ every: 'hourly' })
}
