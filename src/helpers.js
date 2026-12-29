import { timestamp } from './time.js'

// Recompute from the fixed origin so fractional frames never accumulate drift.
export function worldTime({ epoch, speed }, now) {
  timestamp(epoch, 'epoch')
  timestamp(now, 'now')
  if (!Number.isFinite(speed) || speed <= 0) throw new RangeError('speed must be finite and positive')
  if (now < epoch) throw new RangeError('now cannot be before the epoch')
  const elapsed = timestamp(now - epoch, 'time since epoch')
  const ticks = timestamp(Math.floor(elapsed * speed), 'scaled time since epoch')
  return timestamp(epoch + ticks, 'world time')
}
