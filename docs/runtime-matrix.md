# Browser and Node compatibility

[Ordinary Hours checks](../.github/workflows/checks.yml) runs on each push and pull request with Node 24 and Chromium. Two additional read-only workflows cover environment differences. Run either from **Actions → Run workflow** on the candidate branch before a release. They have no publish step. The offline jam starter stays in the ordinary release checks.

| Workflow | What runs on Linux | When |
| --- | --- | --- |
| [Browser persistence](../.github/workflows/browsers.yml) | Separate Chromium, Firefox and WebKit jobs with the locked Playwright version | Tuesdays at 05:17 UTC, manually and on pull requests changing the workflow, browser suite, README, starter HTML, kit build, guide checks, persistence or replay files, or lockfile |
| [Node package consumers](../.github/workflows/runtimes.yml) | One archive built on Node 24, consumed on **20.11.0**, **22**, **24** and **26** | Tuesdays at 05:37 UTC, manually and on pull requests changing the workflow, manifest, lockfile, README, shipped guides, public entries, declarations, API baseline or package checks |

The weekly jobs use the default branch. Each matrix lets the other jobs finish when one fails. For an exact rerun use the commit, browser name or Node patch version and npm version in the Actions log.

## Reproduce a browser failure

Select the engine from the failing job. On Linux, include `--with-deps` in the install command if system libraries are missing.

```sh
npm ci
npx playwright install webkit
PW_ENGINE=webkit npm run test:browser
```

Substitute `firefox` or `chromium` in both commands as needed. The [suite](../stress/browser.test.js) uses isolated profiles. It interrupts replay, reloads saved worlds and histories, races two tabs and tests blocked storage. To isolate a failure, use the test name from the output.

```sh
PW_ENGINE=webkit node --test --test-name-pattern='two tabs' stress/browser.test.js
```

## Reproduce a Node failure

The npm runtime floor is **20.11.0**. The matrix pins that exact version and samples the newer even-numbered lines. Use Node 24 for development tools, including the browser build. Start with a clean checkout of the commit and an empty directory for the archive.

```sh
work=$(mktemp -d)
npm ci
npm pack --pack-destination "$work"
git checkout-index --all --prefix="$work/source/"
```

Switch this shell to the failing Node version. The source copy has no installed dependencies. The archive check runs from the original checkout so it can use the pinned compiler and older release fixtures.

```sh
node --version
npm --version
(
  cd "$work/source" || exit 1
  npm test
  npm run demo
  node examples/inspect.js garden Flint 2026-01-04T22:00:00Z --trace 48
  node tools/compare-diner.mjs
)
npm run test:archive -- "$work"/ordinary-hours-*.tgz
```

The [archive check](../tools/check-package.mjs) installs into a disposable project offline with engine checks enabled. It upgrades from alpha.4, reinstalls from the lockfile, runs the README starter, checks the kit and exercises `ordinary-hours`, `ordinary-hours/helpers` and `ordinary-hours/testing`. TypeScript checks include strict NodeNext and bundler resolution, negative examples, and consumers without DOM types. A failure under a particular Node version should be reproduced against the same tarball before changing the documented minimum.
