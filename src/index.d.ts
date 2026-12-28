export const SECOND: number
export const MINUTE: number
export const HOUR: number
export const DAY: number

export type SeedMode = 'persistent' | 'session'
export interface SeedHandle {
  readonly seed: string
  readonly mode: SeedMode | 'memory'
  /** Returns false if the seed has already been removed or replaced. */
  clear(): Promise<boolean>
}
export function openSeed(key: string, mode?: SeedMode): Promise<SeedHandle>

export interface WorldEvent<Data = unknown> {
  id: string
  type: string
  start: number
  end: number
  data: Data | null
}
export type ActiveEvent<D = unknown> = WorldEvent<D> & { progress: number }

interface Moment<S, D> {
  time: number
  day: number
  dayProgress: number
  state: S
  active: ActiveEvent<D>[]
}

interface Choices {
  random(key: string): number
  pick<T>(key: string, items: readonly T[]): T
}
interface Clock {
  phase(period: number): number
  drift(key: string, period: number): number
}
interface Schedule<D> {
  after(type: string, delay: number, data?: D, duration?: number): void
}

type Context<S, D> = Moment<S, D> & Clock & Choices
type Hook<S, D> = Context<S, D> & Schedule<D> & { event: WorldEvent<D> }
type Timing = number | readonly [number, number]

export interface Rule<S, D = unknown> {
  /** Offset from the beginning of each day. Omit to trigger only through after(). */
  at?: Timing
  duration?: Timing
  chance?: number
  cooldown?: number
  data?(ctx: Context<Readonly<S>, D>): D
  when?(ctx: Context<Readonly<S>, D> & { data: D | null }): boolean
  start?(ctx: Hook<S, D>): void
  end?(ctx: Hook<S, D>): void
}

export interface WorldOptions<S, Signals, D = unknown> {
  seed?: string
  /** First day boundary, in integer milliseconds since the Unix epoch. */
  epoch: number
  dayLength?: number
  maxSteps?: number
  initial?: S | ((choices: Choices) => S)
  rules?: Record<string, Rule<S, D>>
  plan?(ctx: Context<S, D> & Schedule<D>): void
  signals?(ctx: Moment<Readonly<S>, D> & Clock): Signals
}

export type Snapshot<S, Signals, D = unknown> = Moment<S, D> & { signals: Signals }
export interface World<S, Signals, D = unknown> {
  readonly seed: string
  at(time?: number): Snapshot<S, Signals, D>
  /** Event starts in [from, to), ordered by time. */
  events(from: number, to: number): WorldEvent<D>[]
}

export function createWorld<S extends object = {}, Signals extends object = {}, D = unknown>(
  options: WorldOptions<S, Signals, D>
): World<S, Signals, D>
