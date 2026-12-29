# [Little Harbour](https://dills122.github.io/ordinary-hours/)

**[Open the official Ordinary Hours playground](https://dills122.github.io/ordinary-hours/)** in a browser. Click a striped sailing in the timeline to see why it never left. Switch **Fog** to **Clear** at that same moment and press Play.

![A ferry midway across Little Harbour at sunset, with the day's event tracks and rule controls](preview.png)

## Run it

From the repository root, use Node 24 and run the following commands.

```sh
npm ci
npm run demo:harbour
```

Open `dist/little-harbour.html`. You can send that single file to someone else or open it without a network connection. The demo uses the repository's existing build tooling. It needs no server, fonts, assets or runtime dependencies beyond Ordinary Hours.

For live editing, serve the checkout from any local static server and visit `/examples/harbour/`. The module imports the engine directly from source. The demo runs in memory and the day loops at midnight.

## Three experiments

1. **Change the past.** With the default seed `Driftwood`, select the 06:00 departure. Inspect **Decisions** to find the `when` rejection. Clear the fog, then jump to 09:00. The ferry now leaves from the opposite shore because it completed one extra crossing.
2. **Rewind.** At 18:45, inspect the snapshot. The ferry's progress is `0.5`. Jump to any other time and back. The same seed, rules and millisecond produce the same pixels. Reset restores the opening view.
3. **Change one thing.** Vary the flock count. Named draws keep the hull and the fog schedule fixed. Shuffle the seed to change them, or type a previous seed to return.

Use Space to start or pause with the page focused. The left and right arrows step a minute. Hold Shift to step an hour. The skip buttons jump between scheduled departures, including cancelled trips.

## Follow one frame

- [world.js](world.js) defines the whole simulation. `plan` schedules fog before departures, `when` checks for fog, and `end` counts completed crossings. `world.events(0, DAY)` supplies the solid bars. Rejections from `world.trace(0, DAY)` supply the stripes.
- [play.js](play.js) maps the clock to `world.at(time)`. Only a seed or rule change rebuilds the world. The inspector reads the same snapshot as the canvas.
- [paint.js](paint.js) draws a 600 × 184 pixel scene. Event progress places the boat between the docks. Completed crossings determine which way it goes. The sky and waves depend on simulated time.
- [build.mjs](build.mjs) bundles that example into a portable page. Run `npm run test:harbour` with Playwright Chromium installed to check the [simulation](../../test/harbour.test.js) and [offline page](../../stress/harbour.test.js).

## Deployment

The [GitHub Pages workflow](../../.github/workflows/pages.yml) builds and tests relevant pull requests. Changes to the playground or engine on `main` publish the tested HTML and the README panorama. To redeploy, run **Little Harbour · GitHub Pages** from Actions on `main`. This workflow is independent of npm releases.
