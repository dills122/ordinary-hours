# Open All Night integration trial

**Result** — The engine can take over the calendar and decide what is active on screen. The existing café needs a small adapter in two source files. New pieces can use the engine directly.

Tested against [Open All Night at be295bf](https://github.com/dills122/open-all-night/tree/be295bf6699d6468689f97b36621213d704663b9). The patch is a trial for a separate checkout. The original application and its artwork are not bundled with the engine.

## What changed

- `Town.day` now asks a private timeline to advance through each 05:00 business-day boundary, starting 430 days before opening. The café's story rules still run in `Town.live`. The original receipt archive answers requests for older days. The adapter advances this private calendar only on cache misses, and guards against repeating days.
- `now(t)` uses a second timeline for one visible business day. It schedules person tracks and cups from adjacent plans with individual durations. The renderer receives its original objects in the original order. Rounding ranges outwards and checking the exact source boundaries preserves fractional milliseconds.
- Switching between towns restores the correct opening date and random seed, and invalidates cached plans. The integration tests cover both issues.
- Existing personal links and saved towns keep the café's seed format and selection algorithm. Existing weather, story generation, seating, animation, lighting and sound stay in the host. Changing the random algorithm would rewrite these histories.

The trial led to `after(type, delay, data, duration)` in the public API. A visitor staying for 20 minutes and a visitor staying for an hour can use one rule.

This patch preserves the original alpha.2 comparison fixture. It keeps checkpoints disabled because resuming only the calendar would skip the callbacks that build the café's story. Alpha.3 adds [a bounded history for host simulations](../../README.md#keep-a-bounded-history-for-a-host-simulation) that saves the model alongside recent days. The fixture targets the original commit linked above.

## Comparison

| Check | Observed result |
| --- | --- |
| Café tests | 34 passed on the original, 37 passed after adaptation including 3 new checks |
| Independent histories | All 1,095 daily records matched across three towns, including two personal seeds |
| Complete activity plans | All 27 matched |
| Active people and cups | All 2,700 sampled moments matched, including rewinds and boundary times |
| Chromium WebGL output | All 5 canvas PNGs matched byte-for-byte at 768 × 432 with MSAA off, including both sides of 05:00 UTC |

These comparisons cover specific seeds, dates and one rendering environment. They do not imply identical pixels across GPU implementations. The café still has a global rendering context and an expanding receipt archive. A full conversion of its storytelling model would be a separate project.

## Repeat locally

From a fresh clone of Living Timeline, use Node 20.11+ and npm. The following shell commands create two disposable café checkouts side by side, build the baseline, and install a packed copy of this engine in the second checkout.

```sh
npm ci
npx playwright install chromium
root="$PWD"
lab="$(mktemp -d)"
npm pack --pack-destination "$lab"
git clone https://github.com/dills122/open-all-night.git "$lab/before"
git -C "$lab/before" checkout --detach be295bf6699d6468689f97b36621213d704663b9
git clone --quiet --local "$lab/before" "$lab/after"
(cd "$lab/before" && npm ci && npm run check)
git -C "$lab/after" apply "$root/integrations/open-all-night/cafe.patch"
cp integrations/open-all-night/timeline.test.mjs "$lab/after/tests/"
(cd "$lab/after" && npm install "$lab"/living-timeline-*.tgz && npm run check)
node integrations/open-all-night/compare.mjs "$lab/before" "$lab/after"
node integrations/open-all-night/frames.mjs "$lab/before" "$lab/after"
```

The frame check uses Playwright Chromium and keeps images in memory. The café source is MIT licensed. Its [separate art license](https://github.com/dills122/open-all-night/blob/be295bf6699d6468689f97b36621213d704663b9/ART_LICENSE.md) applies to the original painting’s creative material.
