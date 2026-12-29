# Compare 29 living paintings

Use Node 24, Git, npm and tar from the engine checkout. Run `npm ci` first. The [sample report](report.md) shows a pass against the six hosts' pinned alpha.7 runtime. The candidate is the working tree, identified by its package version and a fingerprint of the JavaScript sources. It can differ from the published package with that version.

```sh
npm run --silent test:paintings > paintings.json
node integrations/paintings/summary.mjs paintings.json > paintings.md
```

The runner fetches only code and JSON at the [pinned commits](sources.mjs) into a temporary directory. It runs the hosts' JavaScript and installs the café's locked dependencies there with lifecycle scripts disabled. It removes the scratch directories on exit. The painting repositories and this package's production dependencies are unchanged.

To investigate one scene or run from local Git objects, select a repository or the exact ID from the report. Each directory under `--sources` must match the repository name and contain its pinned commit. The runner ignores local edits. The café can still require an npm download.

```sh
npm run --silent test:paintings -- --only people-watching/diner > diner.json
npm run --silent test:paintings -- --sources ../painting-sources --only open-all-night > cafe.json
```

The [Actions workflow](../../.github/workflows/paintings.yml) runs on release-candidate tags such as `v1.0.0-rc.1`, on pull requests changing the probes and on manual dispatch. It writes the coverage table to the job summary and keeps the JSON artifact for 30 days. For a pre-tag check, choose **Painting compatibility → Run workflow** on the candidate branch. Publication is a separate workflow.

## Read the result

Each direction uses fresh copies of the host modules. The upgrade restores an alpha.7 save in the checkout. Rollback reverses the roles. [`ordinary-hours/testing`](../../docs/compatibility.md) compares ordered starts, frames, visible data, rewinds, records and supported continuations. The JSON records the commit, seed, epoch, exact sample times, history days where applicable, clock policy and counts for each side. The report covers fixed samples. It does not promise identical pixels, sound or all future dates.

- **Matched** requires nonempty visible data. A difference, missing visible output, unavailable source or thrown error causes a nonzero exit. See the JSON error and rerun that painting individually. A `shared-failure` means both sides failed the same way. On rollback, the checkout is the reference, so a checkout-only exception is `baseline-only`.
- **Empty** records a probe that ran without samples of that type. The six People Watching scenes have empty event logs. The [adapters](galleries.mjs) check real cast IDs, positions and edges, plus daily stories and both save formats. Gallery probes also check the fixed-rate helper against host clocks. The first gallery uses its pinned upgrade edition. Test-only checkpoints are labeled in JSON.
- **Unsupported** marks a capability the host does not expose. [Library Street, Capitol Park and Open All Night](standalone.mjs) create temporary plans. Library Street and Open All Night separately restore daily histories. Library Street includes starts clipped to its three-minute windows. The café exposes its private window factory in a disposable module to inspect logs. Capitol Park compares program starts and samples dispatch tables and admission decisions across both Detroit clock changes.

When updating a pin, review the host adapter and clock assumptions together. Compare the new run with the [saved coverage](report.md) and investigate any drop in coverage before replacing the report.
