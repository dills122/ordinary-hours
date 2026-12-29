# Upgrade a painting without losing its history

## From alpha to 1.0

Upgrade a copy of the active edition. Leave the original jam entry, its engine and its download pinned. A runtime swap alone needs no new save revision.

Check which version the painting actually loads. For npm, run `npm ls --depth=0` in the host and check its lockfile. For a loose browser script, read the banner in the file the browser loads.

| Starting point | What to check |
| --- | --- |
| Living Timeline kit | Keep the old filenames and global. After backing up, go straight to [the offline steps](#3-refresh-offline-copies). |
| Ordinary Hours alpha.4 | A plain npm install during the RC1 trial can still give you alpha.4. Pin the exact target below. Test a copy of your save before adding features. Alpha.4 cannot read the extended game checkpoints used for recorded actions and migrations. |
| Later alphas | Check first visits and overlapping reads. A rejected `openWorld` leaves the first visit unset. The newest successful request owns the live sample even if an older read finishes later. Cancelling before publication rejects that read. |
| RC1 | Once 1.0.0 is published, repeat this checklist with the stable pin. Review the [TypeScript changes](#typescript-from-rc1) and [changelog](../CHANGELOG.md) first. |

See the [1.x compatibility policy](compatibility-policy.md) for the exact replay and save guarantees.

## TypeScript from RC1

RC1 accepted `createWorld<{ count: number }>({ epoch: 0 })` even though the first frame had no count. For 1.0, supply the value with `createWorld({ epoch: 0, initial: { count: 0 } })`. Likewise, supply a `signals` callback if the frame promises signal fields. These checks apply to both factories, reusable options and typed comparison worlds. Empty worlds and types with only optional fields still work without providers.

If the field can really be absent, mark it optional and handle that case at the read. This keeps the existing runtime definition intact. Adding state to a painting can change playback. Test old saves first and follow the revision guidance below if you change the definition.

`WorldOptions` is now a type alias. If you used declaration merging or extended it with unresolved type parameters, compose your own fields with an intersection such as `type Scene<S, T> = WorldOptions<S, T> & { title: string }`. See the [shared definition recipe](cookbook.md#type-a-reusable-world-definition) for the RC1 guard.

## 1. Keep a rollback copy

- [ ] Archive the working edition, including its manifest, lockfile, browser files, license, `index.html` and custom `world.js`.
- [ ] Save the host state, player inputs, world checkpoint and daily history together. Use JSON for a portable world checkpoint and `structuredClone` or IndexedDB for history, which may contain Maps or shared references. Test on copies in a separate browser profile so trial writes cannot replace the originals.
- [ ] Record the origin, storage keys, seeds, epoch, day length and revisions. Keep them and the rules unchanged for a runtime swap. Give changed rules a new revision and [migrate trusted saves](../README.md#upgrade-an-existing-save) separately.

## 2. Pin one distribution

For the RC1 trial, run these commands in the copy. `latest` is the default npm channel and `next` carries previews. Either tag can move.

```sh
npm view ordinary-hours dist-tags --json
npm install --save-exact ordinary-hours@1.0.0-rc.1
npm ls --depth=0 ordinary-hours
```

If the project still imports `'living-timeline'`, install the alias **instead**. Keep the existing imports.

```sh
npm install --save-exact living-timeline@npm:ordinary-hours@1.0.0-rc.1
npm ls --depth=0 living-timeline
```

**After 1.0.0 is published**, use `npm install --save-exact ordinary-hours@1.0.0` or substitute `1.0.0` for `1.0.0-rc.1` in the alias command. Confirm the exact version in `npm ls` and review the manifest and lockfile together. If your host ships only a bundle built from npm, skip to [the delivery checks](#4-check-each-delivery-path).

## 3. Refresh offline copies

**Using a ZIP** — Unpack the [RC1 jam kit](https://github.com/dills122/ordinary-hours/releases/download/v1.0.0-rc.1/ordinary-hours-jam-kit-v1.0.0-rc.1.zip) in a separate folder. Copy only the engine scripts and matching declarations your painting uses into the trial edition. Include the engine license alongside your own. Keep your original `index.html` and `world.js`.

**Using npm** — The commands below assume a disposable copy of the kit in `./preview`. Set `pkg=node_modules/living-timeline` for the npm alias. Adjust the list to match the files your scene ships.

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

After the final build, compare the shipped files byte for byte with the chosen distribution. For npm, run this in the same shell. Point `kit` at the unpacked deliverable if the build moves it. A successful check prints nothing.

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
- [ ] For a saved world, inspect a trusted copy with `world.inspectCheckpoint(point)` in the new runtime. If `ok` is false, keep the original and [check the reason](../README.md#check-a-saved-world). Otherwise confirm `world.restore(point)` returns `true`. Reload the painting and verify the visitor's seed and progress. If storage falls back to memory, follow the [recovery guide](storage-recovery.md).

## 5. Decide whether to switch

Use the [comparison guide](compatibility.md) with the actual old and new runtimes and host code. Check [visible people and positions](https://github.com/dills122/ordinary-hours/issues/10) at opening, a transition, midnight, a rewind and after restore. Review [sample counts and empty or unsupported checks](https://github.com/dills122/ordinary-hours/issues/11) even when the run succeeds. Investigate [failures on either or both versions](https://github.com/dills122/ordinary-hours/issues/12) before shipping.

If the checks pass, commit the manifest, lockfile and any shipped copies together. Keep the rollback copy.

If a check fails, stop trial writes. Restore the archived application, manifests, lockfile and offline assets together. Run `npm ci` for the original npm edition. Reopen the original saves with the original runtime and repeat the same samples. Keep any newer progress separate until you have verified a migration.

## Reproduce the historical alpha.7 example

To repeat the original alpha.7 check on a separate copy, pick the command that matches the project's import name. Verify `0.3.0-alpha.7` with `npm ls --depth=0`.

```sh
npm install --save-exact ordinary-hours@0.3.0-alpha.7
```

```sh
npm install --save-exact living-timeline@npm:ordinary-hours@0.3.0-alpha.7
```
