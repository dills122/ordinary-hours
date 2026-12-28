import { createWorld, DAY, HOUR, recurring, overnight, seasonalTransition,
  type PlanContext, type EventContext, type SignalContext, type RecurringOptions,
  type SeasonalTransitionOptions, type Timeline, type CheckpointStatus } from 'ordinary-hours'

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
if (false) {
  // @ts-expect-error forecast horizons use integer milliseconds
  world.next('watch', { within: 'tomorrow' })
  // @ts-expect-error clock callbacks must be synchronous
  createWorld({ epoch: 0, clock: async () => 3 })
  // @ts-expect-error durations must be numeric
  recurring({ every: 'hourly' })
}
