# Upgrade a painting without losing its history

Rehearse in a copy of the painting. The example pins `0.3.0-alpha.7` so you can repeat it even when registry tags move.

## 1. Keep a rollback copy

- [ ] Archive the working edition, including its manifest, lockfile, browser files, license, `index.html` and custom `world.js`. Leave published jam editions pinned.
- [ ] Save the host state, player inputs, world checkpoint and daily history together. Use JSON for a portable world checkpoint and `structuredClone` or IndexedDB for history, which may contain Maps or shared references. Test on copies in a separate browser profile so trial writes cannot replace the originals.
- [ ] Record the origin, storage keys, seeds, epoch, day length and revisions. Keep them and the rules unchanged for a runtime swap. Give changed rules a new revision and [migrate trusted saves](../README.md#upgrade-an-existing-save) separately.

## 2. Pin one distribution

In the existing npm consumer, compare `latest` (the default install) with `next` (an explicit prerelease channel). Check which versions the tags point to before choosing one. Either tag can move or be absent.

```sh
npm view ordinary-hours dist-tags --json
npm install --save-exact ordinary-hours@0.3.0-alpha.7
npm ls --depth=0 ordinary-hours
```

For a project that still imports `'living-timeline'`, use the alias below **instead**. Keep the existing import statements.

```sh
npm install --save-exact living-timeline@npm:ordinary-hours@0.3.0-alpha.7
npm ls --depth=0 living-timeline
```

Confirm the installed version is `0.3.0-alpha.7`. Review and commit `package.json` and `package-lock.json` together. If you only ship loose files, you can install the exact pin in a scratch npm project to obtain the matching distribution.

## 3. Refresh offline copies

Use the installed package for every copy. The example assumes a disposable copy of the existing kit in `./preview`. Set `pkg=node_modules/living-timeline` for the npm alias. Adjust the list to match the files your scene ships.

```sh
pkg=node_modules/ordinary-hours
kit=./preview
(
  set -eu
  test -f "$kit/world.js"
  for file in "$pkg"/dist/ordinary-hours*.js "$pkg"/dist/ordinary-hours*.d.ts \
              "$pkg"/dist/living-timeline*.js "$pkg"/dist/living-timeline*.d.ts
  do
    cp "$file" "$kit/"
  done
  cp "$pkg/LICENSE" "$kit/LICENSE.ordinary-hours"
)
```

Keep your own HTML, scene code and project license. Served ES modules can keep `./living-timeline.js` or use `./ordinary-hours.js`. For a directly opened `index.html`, load **one** local classic script before `world.js`. Either `.global.js` file exposes both `OrdinaryHours` and `LivingTimeline`.

After the final build, compare the shipped files byte for byte in the same shell. Point `kit` at the unpacked deliverable if the build moves it. A successful check prints nothing.

```sh
(
  set -eu
  for file in "$pkg"/dist/ordinary-hours*.js "$pkg"/dist/ordinary-hours*.d.ts \
              "$pkg"/dist/living-timeline*.js "$pkg"/dist/living-timeline*.d.ts
  do
    cmp "$file" "$kit/${file##*/}"
  done
  cmp "$pkg/LICENSE" "$kit/LICENSE.ordinary-hours"
)
```

## 4. Check each delivery path

- [ ] Run `git grep -IlE 'living-timeline|ordinary-hours|LivingTimeline|OrdinaryHours'` in the host. Check scene manifests, HTML, import maps, asset hashes, cache lists and build or copy scripts. Rebuild any generated files. Confirm each shipped path and version.
- [ ] From a clean checkout of the existing consumer, run `npm ci`, its tests and its production build. Check every CI job that installs, imports, bundles or copies the runtime. Run `npm ci` in each fresh job that needs dependencies, or supply its verified build artifacts.
- [ ] Disconnect the network and open the copied `index.html` directly in a fresh profile. Check the first frame, clock and console for missing assets. Test a return visit separately on the original served origin with copied saves. Storage on `file:` URLs varies.
- [ ] In the engine source checkout, `npm run demo`, `npm test` and `node tools/compare-diner.mjs` work without installation. For the [full suite](../TESTING.md), run `npm ci`, `npx playwright install chromium` and `npm run check`. The pinned comparison `node tools/compare-farwell.mjs` also needs the installed development dependencies.

## 5. Decide whether to switch

Use the [comparison guide](compatibility.md) with the actual old and new runtimes and host code. Check [visible people and positions](https://github.com/dills122/ordinary-hours/issues/10) at opening, a transition, midnight, a rewind and after restore. Review [sample counts and empty or unsupported checks](https://github.com/dills122/ordinary-hours/issues/11) even when the run succeeds. Investigate [failures on either or both versions](https://github.com/dills122/ordinary-hours/issues/12) before shipping.

If a check fails, stop trial writes. Restore the archived application, manifests, lockfile and offline assets together. Run `npm ci` for the original npm edition. Reopen the original saves with the original runtime and repeat the same samples. Keep any newer progress separate until you have verified a migration.
