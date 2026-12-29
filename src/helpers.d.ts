export interface WorldTimeOptions {
  /** Shared wall and world origin, in safe integer milliseconds. */
  epoch: number
  /** Positive, finite world milliseconds per wall millisecond. */
  speed: number
}

/** Convert an explicit wall time to epoch + floor((now - epoch) * speed).
 * Throws RangeError for an invalid rate, a time before epoch or an unsafe
 * integer millisecond timestamp or span. No clock is read implicitly. */
export function worldTime(options: WorldTimeOptions, now: number): number
