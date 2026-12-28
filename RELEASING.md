# Releasing Ordinary Hours

The release process follows [Playroom](https://github.com/dills122/playroom/blob/main/RELEASING.md). The npm package is `ordinary-hours`. Its source repository stays `dills122/living-timeline` so earlier GitHub assets and jam entries remain available. Protect writes to the main branch, release tags and workflows.

## Rehearse

Update the version in both package files and add an exact version heading with notes to [CHANGELOG.md](CHANGELOG.md). Review the install examples and [compatibility checks](TESTING.md). Use Node 24 and npm 11.21.3 for release preparation. The library still supports Node 20.11 and later.

```sh
npm ci
npx playwright install chromium
npm run check
npm pack
npm run test:archive -- ./ordinary-hours-0.3.0-alpha.6.tgz
npm publish ./ordinary-hours-0.3.0-alpha.6.tgz --dry-run --ignore-scripts --tag next --access public
```

After the workflow is on the tip of `main`, select **Run workflow** in **Release Ordinary Hours**. A manual run checks the package, release notes and registry, installs the exact tarball in an isolated TypeScript project, builds the offline kit from it, and checks all digests. For a new version it also runs [npm's dry run](https://docs.npmjs.com/cli/v11/commands/npm-publish/). Manual runs have read-only permissions and cannot upload to npm or create a GitHub release.

## Register the package once

Ordinary Hours was registered with alpha.4. For subsequent releases, use the tag workflow in [Publish a version](#publish-a-version). The following instructions document the initial setup.

Recheck npm ownership and availability immediately before release. A missing registry entry permits rehearsals. It does not reserve the name. The first actual upload needs an authorized npm maintainer with 2FA. Use the **exact tarball from the successful main rehearsal** so the tag build can verify it.

1. Download the rehearsal artifact, extract it into an empty directory and run `sha256sum --check SHA256SUMS`. Verify the intended version, account with `npm whoami`, and public registry. Keep the main commit unchanged.
2. **Only when ready to go public**, follow [npm's first publication instructions](https://docs.npmjs.com/creating-and-publishing-unscoped-public-packages/). For alpha.4, the initial maintainer command was `npm publish ./ordinary-hours-0.3.0-alpha.4.tgz --ignore-scripts --access public --tag next --registry=https://registry.npmjs.org/`. Complete the interactive approval. Never add an npm token to GitHub.
3. Verify the registry integrity against the rehearsal output. Push the matching version tag from that same main commit as described below. An identical version skips the npm upload and completes the GitHub release. The first manual upload cannot validate OIDC.
4. Before the **next new version**, register the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) with GitHub owner `dills122`, repository `living-timeline`, workflow filename `release.yml`, no environment, direct publish enabled. Allowing dist-tag management separately is unnecessary. Use npm settings or the [npm trust CLI](https://docs.npmjs.com/cli/v11/commands/npm-trust/).

```sh
npm trust github ordinary-hours --repo dills122/living-timeline --file release.yml --allow-publish
```

A new connection must complete its first successful trusted publish within two days. Register it close to that tag. A rehearsal or a skipped upload cannot activate trust. After confirming OIDC, require 2FA and disallow token publishing in npm settings.

## Publish a version

Pushing the matching version tag authorizes publication. For example, after checks pass on the intended commit of `main`, substitute the release version below.

```sh
git switch main
git pull --ff-only origin main
git tag -a v0.3.0-alpha.6 -m "Ordinary Hours v0.3.0-alpha.6"
git push origin refs/tags/v0.3.0-alpha.6
```

[release.yml](.github/workflows/release.yml) requires a matching tag and the tip of main. Prereleases use `next` and a GitHub prerelease. Stable versions use `latest`. Only the npm upload job gets `id-token: write`. It verifies the archive and publishes without checking out the repository or installing dependencies. A read-only job confirms the SHA-512 integrity from npm. Only then does a separate GitHub job attach the same archive, browser builds, declarations, jam ZIP and checksums with the changelog entry.

Check `npm view ordinary-hours@0.3.0-alpha.6 version dist.integrity dist.attestations` with the intended version. If npm has not propagated yet, wait and rerun failed jobs. A digest mismatch is a hard stop. Investigate before assigning a fresh version. Never replace a published version or move an existing tag.

## Jam compatibility

Keep the previous filename aliases, seed namespace and checkpoint database. Keep an existing painting's own `world.js`, seed, epoch, day length and rules for a runtime-only swap. Use a new revision for incompatible simulation rules and preserve historical rules where the painting requires continuity.
