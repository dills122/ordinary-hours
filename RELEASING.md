# Releasing Ordinary Hours

The npm package is `ordinary-hours`. Its source is [dills122/ordinary-hours](https://github.com/dills122/ordinary-hours). Older downloads and jam entries keep their Living Timeline filenames. Protect writes to the main branch, release tags and workflows.

## Choose the npm channel

Use `npm view ordinary-hours dist-tags --json` before and after a release. Keep `publishConfig.tag` in `package.json` on `next` for every prerelease, including release candidates. The workflow verifies the channel against the version in both the checkout and the installed archive.

Leave `latest` on the original alpha.4 until an explicit stable release decision. In the first stable release commit, set `publishConfig.tag` to `latest` and remove the prerelease suffix from the package version. Rehearse on `main` before tagging. The planner permits a final version over its own prerelease or a higher major, minor or patch version. For example, both `0.3.0` and `1.0.0` can follow `0.3.0-alpha.4`. Publishing the stable version moves `latest` and leaves `next` alone. Retrying an identical published archive skips the upload and leaves both npm tags alone.

For each new version, update the exact npm pin and jam ZIP link in the README. Keep earlier examples that demonstrate compatibility pinned to their named releases.

## Before the first stable tag

Track the decision in [#59](https://github.com/dills122/ordinary-hours/issues/59). Review the week of RC1 results, including skipped checks, saved return visits and the New Year transition. Investigate unexplained differences. If the runtime needs a fix, qualify a new candidate before promotion.

1. Set the package and lockfile versions to `1.0.0` and select `latest`. Finalize the unreleased notes under `## 1.0.0`. Update the [install guide](README.md#install-ordinary-hours) and [upgrade paths](docs/upgrading.md#from-alpha-to-10), including the alias and offline ZIP. Remove trial-only directions. Keep RC1 and earlier examples available.
2. Run the [full checks](TESTING.md) and a fresh deep run. For example, `DEEP_ROTATION=2001 FC_RUNS=5000 npm run test:deep` exercises more than a million cases at the current property count. Record the actual seeds and results. Compare the [API to RC1](docs/public-api.md#verify-the-first-stable-release). Review shipped code and declaration differences separately, including both browser aliases.
3. Run the [browser and Node matrices](docs/runtime-matrix.md) and manually dispatch [Painting compatibility](.github/workflows/paintings.yml) on the final commit. Its automatic tag trigger covers RCs only. Inspect upgrade and rollback coverage for all 29 paintings.
4. Rehearse on the same commit of `main` and inspect the archive as described below. Record the decision before pushing the stable tag. After publication, also test a plain `npm install ordinary-hours` in an empty project and confirm `next` has not moved.

## Rehearse

Update the version in both package files and add an exact version heading with notes to [CHANGELOG.md](CHANGELOG.md). Review the install examples and [compatibility checks](TESTING.md). Use Node 24 and npm 11.21.3 for release preparation. The library still supports Node 20.11 and later.

```sh
npm ci
npx playwright install chromium
npm run check
archive=$(npm pack --silent)
channel=$(node -p 'require("./package.json").publishConfig.tag')
npm run test:archive -- "./$archive"
npm publish "./$archive" --dry-run --ignore-scripts --tag "$channel" --access public
```

After the release commit reaches the tip of `main`, run **Release Ordinary Hours** on `main`. Confirm `verify`, `prepare` and `rehearse` all passed. A run with skipped checks does not count. The workflow checks the package, release notes and registry, installs the exact tarball in an isolated TypeScript project, builds the offline kit from it, and checks all digests. For a new version it also runs [npm's dry run](https://docs.npmjs.com/cli/v11/commands/npm-publish/). Manual runs have read-only permissions and cannot upload to npm or create a GitHub release.

## Check the trusted publisher before tagging

After a repository rename, check the package's [trusted publisher](https://docs.npmjs.com/trusted-publishers/) in npm settings or run `npm trust list ordinary-hours` while signed in as a maintainer. Confirm GitHub owner `dills122`, repository `ordinary-hours`, workflow `release.yml`, no environment and direct publish access. The package's `repository.url` must match this GitHub repository. A dry run does not exercise the publisher authorization.

If the entry points to the former repository, replace it in npm settings before pushing a tag. For a package with no publisher, use npm settings or the [npm trust CLI](https://docs.npmjs.com/cli/v11/commands/npm-trust/).

```sh
npm trust github ordinary-hours --repo dills122/ordinary-hours --file release.yml --allow-publish
```

Create a new connection close to the tag. It [expires after two days](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry) unless a trusted publish succeeds. A rehearsal or a skipped upload cannot activate it.

## Register the package once

Ordinary Hours was registered with alpha.4. For subsequent releases, use the tag workflow in [Publish a version](#publish-a-version). The following instructions document the initial setup.

Recheck npm ownership and availability immediately before release. A missing registry entry permits rehearsals. It does not reserve the name. The first actual upload needs an authorized npm maintainer with 2FA. Use the **exact tarball from the successful main rehearsal** so the tag build can verify it.

1. Download the rehearsal artifact, extract it into an empty directory and run `sha256sum --check SHA256SUMS`. Verify the intended version, account with `npm whoami`, and public registry. Keep the main commit unchanged.
2. **Only when ready to go public**, follow [npm's first publication instructions](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/). For alpha.4, the initial maintainer command was `npm publish ./ordinary-hours-0.3.0-alpha.4.tgz --ignore-scripts --access public --tag next --registry=https://registry.npmjs.org/`. Complete the interactive approval. Never add an npm token to GitHub.
3. Verify the registry integrity against the rehearsal output. Push the matching version tag from that same main commit as described below. An identical version skips the npm upload and completes the GitHub release. The first manual upload cannot validate OIDC.
4. Before the next new version, [check the trusted publisher](#check-the-trusted-publisher-before-tagging). After confirming OIDC, require 2FA and disallow token publishing in npm settings.

## Publish a version

Pushing the matching version tag authorizes publication. After approval, set `REHEARSED_SHA` to the full commit ID from the successful main rehearsal. Stop if the branch has moved or the tag already exists.

```sh
(
  set -eu
  git switch main
  git pull --ff-only origin main
  test "$(git rev-parse HEAD)" = "$REHEARSED_SHA"
  tag="v$(node -p 'require("./package.json").version')"
  git tag -a "$tag" -m "Ordinary Hours $tag"
  git push origin "refs/tags/$tag"
)
```

[release.yml](.github/workflows/release.yml) requires a matching tag and the tip of main. Prereleases use `next` and a GitHub prerelease. Stable versions use `latest`. Only the npm upload job gets `id-token: write`. It verifies the archive and publishes without checking out the repository or installing dependencies. A read-only job confirms the SHA-512 integrity from npm. Only then does a separate GitHub job attach the same archive, browser builds, declarations, jam ZIP and checksums with the changelog entry.

Check `npm view ordinary-hours@1.0.0-rc.1 version dist.integrity dist.attestations` with the intended version. Confirm the intended channel points to that version and the other tag is unchanged. In a fresh project, run the README's pinned install and first painting. Download the linked kit and verify it against `SHA256SUMS`.

If npm has not propagated yet, wait and rerun failed jobs. A digest mismatch is a hard stop. Investigate before assigning a fresh version. Never replace a published version or move an existing tag.

## Jam compatibility

Keep the previous filename aliases, seed namespace and checkpoint database. Keep an existing painting's own `world.js`, seed, epoch, day length and rules for a runtime-only swap. Use a new revision for incompatible simulation rules and preserve historical rules where the painting requires continuity.
