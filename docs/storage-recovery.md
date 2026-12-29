# Recover a visitor's progress

After a player action, wait for `await world.flush()` before showing a saved indicator. A successful `record` changes the local story immediately. The write can still fail, even after IndexedDB accepts an individual request. A completed flush reports the outcome of the queued work on that handle. Another tab can still make a later change.

| Observation | What to do |
| --- | --- |
| `world.persistence === 'off'` | A `createWorld` has no automatic storage. With checkpoints enabled, save a point alongside the rest of your game. |
| `world.persistence === 'memory'` or a browser world's `flush()` returns false | Keep the current world open. Tell the visitor that changes may be lost on reload. Preserve a copy of the checkpoint and inputs before offering a reload or retry. This handle stays in memory even if storage becomes available. |
| `openSeed` returns a handle in memory mode | The fallback seed is local to this loaded module. It can differ from a returning visitor's stored seed. Do not combine their histories. |
| A persistent seed's `clear()` rejects | Leave the saved visit in place. Retry only if the visitor still wants to reset it. A blocked request that eventually opens cannot clear the seed after rejection. |
| `history.flush()` returns false | Check that a day has completed. Retry on the same history after a storage failure. If another tab has advanced further, load its newer day into a fresh history. |

## Retry a known visit

For a game with one writer, keep the original definition, seed, epoch, key, day length and revision. Pause input while recovering. Use a fresh `openWorld` and supply the complete action list. A visitor returning without storage access may be seeing a different world. Verify the identity before trying to continue it.

This example assumes a known, previously saved visit, a failed browser write and no change to the game definition. The retry at an already saved timestamp requires the fix after alpha.9.

```js
import { openWorld } from 'ordinary-hours'

async function retry(definition, failed) {
  // Keep this copy if the attempt fails or another tab made a different choice.
  const point = failed.save()
  const deeds = failed.deeds
  const reopened = await openWorld({ ...definition, checkpoint: point, deeds })
  if (reopened.persistence !== 'indexeddb' ||
      reopened.seed !== failed.seed || reopened.epoch !== failed.epoch) return null

  reopened.at(point.time)
  return await reopened.flush() ? reopened : null
}
```

Keep the original handle and a separate backup until the retry succeeds. A read of the old timestamp can still have new inputs to write. If the recovered log extends the stored prefix, the new save carries the whole log, including future actions after a rewind. Passing the checkpoint alongside the log preserves the migration boundary and lets the engine reject a different saved baseline. The action list alone cannot reconstruct the folded state.

A conflicting game can reject the open or make the subsequent write fall back to memory. Handle both a rejected promise and a `null` result. The engine checks the stored actions again in the write transaction. Avoid merging actions by timestamp or automatically overwriting the other tab. Keep the local copy for the visitor and reopen without the extra actions to inspect the saved story.

## Recover a temporary seed or daily history

Preserve any unsaved progress before switching visits. To retry persistent seed selection in the same module, clear **only a handle whose mode is `memory`**, then call `openSeed` with the original key. This drops the temporary seed and lets the browser find the stored one. Calling `clear()` on a persistent handle requests deletion of that saved seed.

Daily histories have a separate policy. Load into a fresh `createHistory` before calling `at`. A false `load(throughDay)` can mean there was no accessible compatible save or that the saved day is later than the requested cutoff. A successful flush from another tab protects its newer day from an older writer. Back up histories using structured cloning to preserve Maps and shared records.

See the [failure and recovery tests](../TESTING.md#exercise-failures-and-recovery) and [long-running storage measurements](long-running-worlds.md).
