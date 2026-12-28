# Ordinary Hours Implementation Plan

> For agentic workers, use superpowers:executing-plans for this plan. Track tasks with checkboxes.

**Goal** — Rename the package and rehearse the approved Playroom release process locally.

**Architecture** — Preserve the runtime. Generate compatible browser entry points and test one archive before the isolated OIDC job handles it.

**Tech stack** — Node, npm, esbuild, Playwright, GitHub Actions.

**Spec** — [Ordinary Hours release design](../specs/2026-12-28-ordinary-hours-design.md)

## Global constraints

Keep Node 20.11 consumer support, zero runtime dependencies and existing saves. Local changes only.

## Review focus

- Both global names must refer to the same object.
- A pinned starter must survive an upgrade and rollback.
- An unregistered package must allow rehearsal.
- A mismatched tag or existing npm digest must fail.
- Manual runs must never receive a publish credential.

## 1. Package and compatibility

- [x] Exercise both global names, file sets and old starter in `stress/release.test.js`. Run `npm run test:release` to confirm the missing files.
- [x] Update `package.json`, its lockfile, `tools/build.mjs`, `jam/`, `tools/consumer.mts`, `tools/check-package.mjs` and user documentation. Keep old seed and checkpoint keys.
- [x] Verify `npm run test:release` and `npm run test:package` before committing.

## 2. Trusted publishing

- [x] Write `test/release.test.js` for the registry, channel, notes and tag decisions. Verify failure before adding `releasePlan(archive, tag, changelog, registry)` in `tools/release.mjs`.
- [x] Adapt Playroom's checks and release workflows in `.github/workflows/`. Test and distribute the same archive. Document first publication and recovery in `RELEASING.md`.
- [x] Run `actionlint`, `npm run check`, a local package rehearsal and an offline dry run. Inspect permissions and verify the archive and jam kit before committing.
