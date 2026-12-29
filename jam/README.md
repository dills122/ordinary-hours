# Ordinary Hours offline kit

Open `index.html` in a browser. The time and the observatory data should update. No install or network connection is needed. Work on a copy so you can return to the original.

## Make it yours

Edit `world.js`, save and reload the page. The starter plans one satellite pass per hour. Change its duration from `48 * MINUTE` to `20 * MINUTE` and give the changed rules a new checkpoint revision. Replace `draw(frame)` with your own drawing code.

The page loads `ordinary-hours.global.js` before `world.js`. Keep those two files beside `index.html` and include `LICENSE` when sharing. One global script exposes both `OrdinaryHours` and the older `LivingTimeline` name. The matching `.d.ts` files are for editors. Use the module builds without `.global` if you serve an ES module project.

### Try a handoff

In the copy, replace all of `world.js` with this example. It samples one moment and writes the result into the starter panel. The observatory heading stays in place and its clock and seed labels stay empty.

```js
const { createWorld, SECOND } = OrdinaryHours
const clear = true
const harbour = createWorld({
  seed: 'Quay', epoch: 0,
  rules: {
    bell: {
      at: 0, duration: 2 * SECOND,
      end({ handoff }) { handoff('light') }
    },
    light: { when: () => clear, duration: 3 * SECOND }
  }
})
const t = 2 * SECOND
const frame = harbour.at(t)
const decision = harbour.trace(t, t + 1).entries[0]
document.getElementById('data').textContent =
  (frame.active[0]?.type ?? 'dark') + ' · ' + decision.outcome
```

Expect **light · accepted**. The bell ends exactly when the light starts. Set `clear` to `false` and reload for **dark · when**. The trace tells you which check stopped the light.

Times are integer milliseconds. A rule's `at` is a daily offset. `harbour.at(t)` takes an absolute time. A timed activity includes its start and excludes its end. In an end hook use `handoff` for a successor at the same instant, or `after` with a positive delay for a gap.

## Return visits

The observatory uses `openWorld` to keep a visitor seed and recent checkpoints. Change `jam/observatory/v1` to a unique checkpoint key for a new piece. Two folders can share a saved seed in the same browser. Keep the same key, rules, epoch and revision to resume a piece. The handoff example uses a fixed seed and `createWorld`, so it starts fresh on each load.

“Saved in this browser” reports a successful write. Local file storage varies by browser and file location. “Page memory only” means the visit can disappear on reload. For reliable return visits serve the piece from a stable origin and test a reload there. Keep backups of important saves and of your own `world.js`.
