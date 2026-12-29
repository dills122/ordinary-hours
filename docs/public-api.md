# Review a public API change

The [1.x baseline](../api/1.x.md) records the root, `ordinary-hours/helpers`, `ordinary-hours/testing` and both browser filenames. The [compatibility policy](compatibility-policy.md) preserves the RC1 runtime API. The only planned declaration difference before 1.0 is the [world options correction](upgrading.md#typescript-from-rc1). Keep alpha.9 pinned for the separate replay and save comparisons.

## Check a release

Run `npm ci` in the checkout, then `npm run test:api` and `npm run test:package`.

- The first check builds the kit and compares the package export conditions, JavaScript names, value kinds, time constants and TypeScript declarations. It loads both browser modules and runs each classic script in a fresh context. Each script must expose the same object through `OrdinaryHours` and `LivingTimeline`. Each global declaration refers to its own module.
- The second check repeats the comparison after a clean archive install. Strict consumers exercise [callbacks and inferred data](../tools/consumer.mts), the [kit](../tools/consumer-kit.mts) and the [Node comparison tool](../tools/consumer-comparison.mts).
- The [negative tests](../stress/public-api.test.js) remove a JavaScript export and narrow a parameter from `number` to `0` in disposable copies. Both edits must fail the check.

The report includes local types used by public generics and preserves overload order. TypeScript removes ordinary comments and normalizes much of the formatting. A compiler update or equivalent type rewrite can still produce a diff. Review each change, including additions. The check cannot establish behavioral compatibility. Run the [replay and storage suites](../TESTING.md) as well.

## Verify the first stable release

From the prepared 1.0.0 checkout with the RC1 tag available, check the published RC1 package against the tag and compare it with the stable build. Use Node 24 after `npm ci` and pass the path to the archive from the [release rehearsal](../RELEASING.md#rehearse). Stop on the first failure.

```sh
npm run test:api
prior=$(mktemp -d)
npm install --prefix "$prior" --ignore-scripts --no-save --no-package-lock ordinary-hours@1.0.0-rc.1
node --input-type=module - "$prior/node_modules/ordinary-hours" <<'JS'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { apiChanges, declarations, publicApi } from './tools/public-api.mjs'
const rc1 = await publicApi(process.argv[2])
const tagged = execFileSync('git', ['show', 'v1.0.0-rc.1:src/index.d.ts'], { encoding: 'utf8' })
assert.equal(rc1['ordinary-hours types'], declarations(tagged))
assert.deepEqual(apiChanges(rc1, await publicApi('.')), ['ordinary-hours types'])
JS
git diff v1.0.0-rc.1 -- src/index.d.ts api/1.x.md
npm run test:archive -- ./ordinary-hours-1.0.0.tgz
```

The package version, npm channel and bundle version banners can change without affecting the API. Review the declaration diff for the shared provider requirements in `WorldOptions` and `OpenWorldOptions` and the report heading change. Both browser modules must match their own package declarations. Stop for any other change. The stable checkout and archive must both match the 1.x baseline.

## Change the contract deliberately

1. Read the first changed line in the failure. If the difference is accidental, restore the public behavior or declaration. For a compatible addition, add a consumer that exercises it and keep the old calls passing.
2. For a breaking change, document the old and new calls, the replacement version, and effects on saves and rollback in the [changelog](../CHANGELOG.md) and [upgrade guide](upgrading.md). During 1.x, deprecate the old path and offer its replacement before removing it in a new major. Keep the 1.x baseline for that line and point the new major's checker at a new file.
3. For a compatible addition after 1.0, run `npm run build && node tools/public-api.mjs --update`. Review `git diff -- api` alongside the changed consumers and migration notes. The update only writes the report.
4. Run `npm run check` and include the report, fixtures and migration notes in the same review.
