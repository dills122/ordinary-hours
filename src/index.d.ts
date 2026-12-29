export const SECOND: number
export const MINUTE: number
export const HOUR: number
export const DAY: number

export interface RecurringOptions {
  /** Positive spacing in milliseconds. */
  every: number
  /** Inclusive first offset. Defaults to 0. */
  from?: number
  /** Exclusive upper bound. Defaults to DAY. May extend past midnight. */
  until?: number
  /** Maximum starts per iteration. Defaults to 10,000. */
  limit?: number
}
/** Reusable offsets for a daily plan. Each iteration starts from the first offset. */
export function recurring(options: RecurringOptions): Iterable<number>

/** Rule that ends on the following day. Equal offsets give one full day. */
export function overnight(start: number, end: number, dayLength?: number): { at: number, duration: number }

export interface SeasonalTransitionOptions {
  start: number
  end: number
  /** Time from start to full strength. Defaults to 0. */
  fadeIn?: number
  /** Time to return to zero by end. Defaults to fadeIn. */
  fadeOut?: number
  /** Set for a fixed repeating cycle. Omit for absolute timestamps. */
  period?: number
}
/** Weight in [0, 1]. With period, start and end are offsets and may wrap. All units are integer milliseconds. */
export function seasonalTransition(time: number, options: SeasonalTransitionOptions): number

export type SeedMode = 'persistent' | 'session'
export interface SeedHandle {
  readonly seed: string
  readonly mode: SeedMode | 'memory'
  /** Returns false if the seed has already been removed or replaced. */
  clear(): Promise<boolean>
}
/** Browser only. Remember just the seed. Check mode for a memory fallback. */
export function openSeed(key: string, mode?: SeedMode): Promise<SeedHandle>

export interface WorldEvent<Data = unknown> {
  id: string
  type: string
  start: number
  end: number
  data: Data | null
}
export type ActiveEvent<D = unknown> = WorldEvent<D> & { progress: number }
export interface EventDecision {
  time: number
  type: string
  id: string
  outcome: 'accepted' | 'cooldown' | 'chance' | 'keyedCooldown' | 'when'
}
export interface TimelineTrace<D = unknown> {
  /** Events active at the lower bound, including timed starts at that instant. */
  active: ActiveEvent<D>[]
  entries: EventDecision[]
  truncated: boolean
}
export interface Deed<D = unknown> {
  readonly id: string
  readonly type: string
  readonly time: number
  readonly data: D | null
}
export interface PendingStart<D = unknown> {
  type: string
  time: number
  data?: D | null | undefined
  duration?: number | undefined
}

interface Moment<S, D> {
  time: number
  day: number
  dayProgress: number
  state: S
  active: ActiveEvent<D>[]
}

export interface Choices {
  random(key: string): number
  pick<T>(key: string, items: readonly T[]): T
}
interface Clock {
  phase(period: number): number
  drift(key: string, period: number): number
}
interface Schedule<D> {
  after(type: string, delay: number, data?: D | null, duration?: number): void
}

type Context<S, D> = Moment<S, D> & Clock & Choices
export type PlanContext<S, D = unknown> = Context<S, D> & Schedule<D>
export type EventContext<S, D = unknown> = PlanContext<S, D> & { event: WorldEvent<D> }
export type StartContext<S, D = unknown> = EventContext<S, D> & {
  end(id: string): boolean
  cancel(type: string, matches?: (item: PendingStart<D>) => boolean): number
}
export type EndContext<S, D = unknown> = EventContext<S, D> & {
  /** Queue one successor at the actual finish. Requires positive elapsed time. */
  handoff(type: string, data?: D | null, duration?: number): void
}
export type SignalContext<S, D = unknown> = Moment<Readonly<S>, D> & Clock
type Timing = number | readonly [number, number]

type Field<T, P extends (string | number)[]> =
  P extends [infer K, ...infer Rest extends (string | number)[]]
    ? T extends unknown ? K extends keyof T ? Field<T[K], Rest> : undefined : never
    : T

export type SelectionContext<S, D = unknown> = Context<Readonly<S>, D> & {
  /** Detached value at an own-property path, or undefined when absent. */
  read(): S
  read<K extends keyof S & (string | number), P extends (string | number)[]>(key: K, ...path: P): Field<S[K], P> | undefined
}

/** An accepted attempt, after payload selection and before its start hook. */
export type DurationContext<S, D = unknown> = SelectionContext<S, D> & { data: D | null }

export interface NextOptions<D = unknown> {
  /** Inclusive forecast horizon in milliseconds after the last sample. */
  within: number
  /** Synchronous test on a detached, accepted event of the requested type. */
  where?: (event: WorldEvent<D>) => boolean
}

export interface KeyedCooldown<D = unknown> {
  /** Positive integer milliseconds between accepted starts with the same key. */
  every: number
  /** Use a stable, nonempty string or safe integer. */
  by(ctx: { type: string, time: number, data: D | null }): string | number
}

export interface Rule<S, D = unknown> {
  /** Offset from the beginning of each day. Omit to trigger through after() or record(). */
  at?: Timing
  /** Milliseconds, an inclusive range, or a synchronous choice at the accepted start.
   * An explicit scheduling override (including zero) takes precedence. */
  duration?: Timing | ((ctx: DurationContext<S, D>) => number)
  chance?: number
  /** Stable key per rule and timestamp, before chance and data generation.
   * Return a nonempty string or safe integer, or undefined for positional IDs.
   * Recorded actions and handoffs have independent IDs and skip this callback. */
  occurrenceKey?(ctx: { type: string, time: number, data: D | null | undefined }): string | number | undefined
  cooldown?: number | KeyedCooldown<D>
  data?(ctx: SelectionContext<S, D>): D
  when?(ctx: SelectionContext<S, D> & { data: D | null }): boolean
  start?(ctx: StartContext<S, D>): void
  end?(ctx: EndContext<S, D>): void
}

interface WorldDefinition<S, Signals, D> {
  seed?: string
  /** Supplies omitted at/atAsync times and the first visit for openWorld. Defaults to Date.now. */
  clock?: () => number
  dayLength?: number
  maxSteps?: number
  checkpoint?: Checkpoint
  deeds?: readonly Deed<D>[]
  initial?: S | ((choices: Choices) => S)
  rules?: Record<string, Rule<S, D>>
  plan?(ctx: PlanContext<S, D>): void
  signals?(ctx: SignalContext<S, D>): Signals
}

// Only require providers whose empty runtime default would be invalid.
// Record checks presence and excludes undefined even without exact optional
// properties. WorldDefinition supplies the contextual types and inference.
type WorldSettings<S, Signals, D> = WorldDefinition<S, Signals, D> & Record<
  ({} extends S ? never : 'initial') | ({} extends Signals ? never : 'signals'), {}
>

export type WorldOptions<S, Signals, D = unknown> = WorldSettings<S, Signals, D> & {
  /** First day boundary in integer milliseconds on this world's clock. */
  epoch: number
  checkpoints?: CheckpointOptions
}

export interface CheckpointOptions {
  key: string
  revision: string
  /** Number of recent samples retained. Default 8. */
  keep?: number
  /** Simulated milliseconds between automatic saves. Default one world day. */
  interval?: number
}
export interface Checkpoint {
  readonly time: number
  readonly identity: string
  readonly data: string
  readonly checksum: number
}
export type CheckpointStatus =
  | { ok: true }
  | { ok: false, reason: 'disabled' | 'invalid' | 'checksum' | 'format' | 'key' |
      'revision' | 'seed' | 'epoch' | 'dayLength' | 'definition' | 'deeds' | 'boundary' }

export interface ReplayOptions {
  /** Hard cap on total work across all batches. Defaults to maxSteps. */
  budget?: number
  batchSize?: number
  /** The original signal is checked through publication, including after the final progress report. */
  signal?: { throwIfAborted(): void }
  onProgress?(progress: { time: number, target: number, steps: number, done: boolean }): void
}

export type Snapshot<S, Signals, D = unknown> = Moment<S, D> & { signals: Signals }
export interface World<S, Signals, D = unknown> {
  readonly seed: string
  /** Sample an absolute time in integer milliseconds. Defaults to the world's clock. */
  at(time?: number): Snapshot<S, Signals, D>
  /** Event starts in [from, to), ordered by time. */
  events(from: number, to: number): WorldEvent<D>[]
}

export interface Timeline<S, Signals, D = unknown> extends World<S, Signals, D> {
  readonly epoch: number
  readonly persistence: 'off' | 'memory' | 'indexeddb'
  readonly deeds: readonly Deed<D>[]
  /** Append an input and advance through time. Defaults to the world's clock. */
  record(type: string, data?: D | null, time?: number): Deed<D>
  /** Adopt an older revision once on a fresh, checkpoint-enabled createWorld. */
  migrate<Old = unknown>(point: Checkpoint, options: { from: string, migrateState?: (state: Old) => S }): Checkpoint
  /** Returns this frame even if a newer successful at or atAsync owns the live sample. */
  atAsync(time?: number, options?: ReplayOptions): Promise<Snapshot<S, Signals, D>>
  /** Starts in [from, to). Cancellable even for an empty range. Leaves the live sample alone. */
  eventsAsync(from: number, to: number, options?: ReplayOptions): Promise<WorldEvent<D>[]>
  /** Inspect a private replay. Up to limit decisions in [from, to), default 100. */
  trace(from: number, to: number, options?: { limit?: number }): TimelineTrace<D>
  /** First accepted start in (last sampled time, last sampled time + within], or null. */
  next(type: string, options: NextOptions<D>): WorldEvent<D> | null
  save(): Checkpoint
  /** Validate without installing a checkpoint or changing the cursor. */
  inspectCheckpoint(checkpoint: unknown): CheckpointStatus
  restore(checkpoint: unknown): boolean
  /** Request a save of the live frame and wait for queued writes. A failed world stays in memory. */
  flush(): Promise<boolean>
}

/** Start a timeline at an explicit epoch in Node or a browser. */
export function createWorld<S extends object = {}, Signals extends object = {}, D = unknown>(
  options: WorldOptions<S, Signals, D>
): Timeline<S, Signals, D>

export type OpenWorldOptions<S, Signals, D = unknown> =
  WorldSettings<S, Signals, D> &
  { checkpoints: CheckpointOptions } &
  ({ epoch: number, backstory?: never } | { epoch?: never, backstory?: number })

/** Browser only. Resume from checkpoints. Omit epoch for a personal first visit. */
export function openWorld<S extends object = {}, Signals extends object = {}, D = unknown>(
  options: OpenWorldOptions<S, Signals, D>
): Promise<Timeline<S, Signals, D>>

/** Structured-clone data, not a JSON world checkpoint. */
export interface HistoryCheckpoint<S, R> {
  readonly identity: string
  readonly day: number
  readonly first: number
  readonly state: S
  readonly records: R[]
}
export interface HistoryOptions<S extends object, R> {
  key: string
  seed: string
  revision: string
  start?: number
  keep?: number
  maxSteps?: number
  initial(): S
  step(state: S, day: number): R
  /** Validate saved data and reinstate any prototype lost during cloning. */
  hydrate?(state: S, day: number, records: R[]): S
}
export interface DayHistory<S, R> {
  readonly state: Readonly<S>
  readonly day: number | null
  readonly size: number
  /** Read a day by integer day index. Treat the shared record as read-only. */
  at(day: number): Readonly<R>
  save(): HistoryCheckpoint<S, R>
  restore(point: unknown): boolean
  load(through?: number): Promise<boolean>
  /** False if storage failed or a newer day already won. A later call can retry. */
  flush(): Promise<boolean>
}
export function createHistory<S extends object, R>(options: HistoryOptions<S, R>): DayHistory<S, R>
