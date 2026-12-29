import type { HistoryOptions, Snapshot, WorldOptions } from '../src/index.js'

export type ComparisonCheck = 'frames' | 'world restore' | 'records' | 'history restore' | 'logs' | 'visible'

export interface ComparisonReport {
  passed: ComparisonCheck[]
  unsupported: ComparisonCheck[]
  empty: ('logs' | 'visible')[]
  counts: {
    frames: number
    records: number
    intervals: number
    events: number
    visible: number
    saves: number
    restores: number
    restoredFrames: number
    restoredRecords: number
    restoredVisible: number
  }
}

interface Projection<Input> {
  /** Return synchronous, structured-cloneable host output. */
  visible?(sample: Input): unknown
}

/** Factories only need the common API across releases. The sample options below
 * supply the full state and event types. Missing capabilities appear in unsupported. */
export interface ComparisonRuntime<Input> extends Projection<Input> {
  version: string
  createWorld?(options: { seed: string, epoch: number }): { at(time: number): Snapshot<object, object> }
  createHistory?(options: HistoryOptions<object, unknown>): { at(day: number): unknown }
}

type WorldSample<S, Signals, D> = { time: number, day: number, frame: Snapshot<S, Signals, D> }
type HistorySample<R> = { day: number, record: R }
interface WorldProbe<S, Signals, D> {
  world: WorldOptions<S, Signals, D> & { seed: string }
  times: readonly number[]
}
interface HistoryProbe<H extends object, R> {
  history: HistoryOptions<H, R>
  days: readonly number[]
}

/** Compare fresh worlds and saves synchronously. Throws on the first mismatch or failed read. */
export function compare<S extends object, Signals extends object, D, H extends object, R>(
  reference: ComparisonRuntime<WorldSample<S, Signals, D> & HistorySample<R>>,
  candidate: ComparisonRuntime<WorldSample<S, Signals, D> & HistorySample<R>>,
  samples: WorldProbe<S, Signals, D> & HistoryProbe<H, R> & Projection<WorldSample<S, Signals, D> & HistorySample<R>>
): ComparisonReport
export function compare<S extends object, Signals extends object, D>(
  reference: ComparisonRuntime<WorldSample<S, Signals, D>>,
  candidate: ComparisonRuntime<WorldSample<S, Signals, D>>,
  samples: WorldProbe<S, Signals, D> & Projection<WorldSample<S, Signals, D>> & { history?: never }
): ComparisonReport
export function compare<H extends object, R>(
  reference: ComparisonRuntime<HistorySample<R>>,
  candidate: ComparisonRuntime<HistorySample<R>>,
  samples: HistoryProbe<H, R> & Projection<HistorySample<R>> & { world?: never }
): ComparisonReport
