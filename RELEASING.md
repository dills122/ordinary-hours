# Preparing an npm candidate

The package exports ESM and TypeScript declarations from the root. The browser kit also includes a classic script for offline use. Package versions and engine save identities are independent. Keep the world format identifier unchanged for compatible updates.

## Reproduce the candidate

Run in a clean checkout with Node 20.11 or newer. The browser suite needs Chromium.

```sh
npm ci
npx playwright install chromium
npm run check
npm pack
```

The package check builds the browser assets, packs an isolated archive, installs it offline and runs a strict TypeScript example. The last command writes a reusable tarball. Inspect the file list and preview its npm metadata using the exact tarball you intend to distribute.

```sh
npm publish ./living-timeline-0.3.0-alpha.4.tgz --dry-run --tag next --access public
```

The dry run does not upload the tarball or prove permission to publish. Recheck the name and npm account before a public release. For this prerelease, keep the `next` tag and leave `latest` alone. Update the install example to the registry version once it is available. Keep the older GitHub assets accessible to pinned entries.

## Check compatibility

- Test a runtime-only swap against the existing jam starter. Keep the original seed, epoch, day length and rules. The release suite covers upgrade and rollback.
- Use the workflow in [TESTING.md](TESTING.md) for longer runs. Verify any new public helper from source, from a packed consumer and from both browser builds.
- Check the previous release's saved state. Fixtures from alpha.2 and alpha.3 are part of the unit suite. New incompatible simulation rules require a new user-supplied revision.
- For the standalone jam kit, distribute the contents of `dist/` with the license. Keep an existing painting's own `world.js` during an engine upgrade.
