# Contributing to Ordinary Hours

For help with a painting, start with [troubleshooting](docs/troubleshooting.md). To propose a change, [search the issues](https://github.com/dills122/ordinary-hours/issues) and share a concrete use case. A small example showing what you want to paint is especially helpful for API ideas.

## Report a bug

[Open a bug report](https://github.com/dills122/ordinary-hours/issues/new?template=bug_report.md) with the smallest example that reproduces the problem. A script that prints the wrong frame is enough.

- Give the exact engine version, how you loaded it, your OS and the Node or browser version. For type errors, add the TypeScript version and compiler options. For browser saves, include the storage mode and whether you used multiple tabs.
- Include the rules, a **synthetic seed**, epoch, day length and any save revision. List the inputs and reads in order, with integer millisecond timestamps. Include rewinds, reloads or overlapping requests when they matter.
- Show the first difference between the expected and actual result, or the error and the line that triggered it. Mention the last working version if known.

For example, a report about an event ending too late could include this `repro.mjs` and the output of `node repro.mjs`.

```js
import { createWorld } from 'ordinary-hours'

const world = createWorld({
  seed: 'Platform', epoch: 0,
  rules: { train: { at: 1000, duration: 500 } }
})
for (const t of [1499, 1500, 1499]) {
  console.log(t, world.at(t).active.map(event => event.type))
}
```

The train is present, absent, then present again. If the problem needs a save, show how to generate a small test save. Keep real visitor data, browser exports, credentials and private project files out of public issues.

## Submit a change

1. Start a branch from `main`. Use Node 24 for development. From a source checkout, `npm test`, `npm run demo` and `node tools/compare-diner.mjs` work without installing dependencies.
2. For a fix, add a focused regression test and run it before and after the change. For a generated failure, record the test command, `FC_SEED` and any `FC_PATH` or `FC_REPLAY_PATH` from the failure. The [test guide](TESTING.md) explains how to replay it.
3. Keep the runtime dependency-free. Check the [1.x compatibility policy](docs/compatibility-policy.md) and [API review steps](docs/public-api.md) before changing public behavior, types or saves. Update the affected examples and documentation.
4. Run the full checks from the repository root.

```sh
npm ci
npx playwright install chromium
npm run check
```

Open a pull request with the use case, any linked issue, the behavior before and after, and the checks you ran. Call out any untested paths or effects on existing paintings and saves.
