# Review a public API change

The [1.x baseline](../api/1.x.md) records the root, `ordinary-hours/helpers`, `ordinary-hours/testing` and both browser filenames. The [compatibility policy](compatibility-policy.md) freezes the 1.0 API at RC1. Keep alpha.9 pinned for the separate replay and save comparisons.

## Check a release

Run `npm ci` in the checkout, then `npm run test:api` and `npm run test:package`.

- The first check builds the kit and compares the package export conditions, JavaScript names, value kinds, time constants and TypeScript declarations. It loads both browser modules and runs each classic script in a fresh context. Each script must expose the same object through `OrdinaryHours` and `LivingTimeline`. Each global declaration refers to its own module.
- The second check repeats the comparison after a clean archive install. Strict consumers exercise [callbacks and inferred data](../tools/consumer.mts), the [kit](../tools/consumer-kit.mts) and the [Node comparison tool](../tools/consumer-comparison.mts).
- The [negative tests](../stress/public-api.test.js) remove a JavaScript export and narrow a parameter from `number` to `0` in disposable copies. Both edits must fail the check.

The report includes local types used by public generics and preserves overload order. TypeScript removes ordinary comments and normalizes much of the formatting. A compiler update or equivalent type rewrite can still produce a diff. Review each change, including additions. The check cannot establish behavioral compatibility. Run the [replay and storage suites](../TESTING.md) as well.

## Verify the first stable release

From the prepared 1.0.0 checkout, check the published RC1 package and the exact stable archive against the same baseline. Use Node 24 after `npm ci` and pass the path to the archive from the [release rehearsal](../RELEASING.md#rehearse). Stop on the first failure.

```sh
prior=$(mktemp -d)
npm install --prefix "$prior" --ignore-scripts --no-save --no-package-lock ordinary-hours@1.0.0-rc.1
node --input-type=module - "$prior/node_modules/ordinary-hours" <<'JS'
import { checkPublicApi } from './tools/public-api.mjs'
await checkPublicApi(process.argv[2])
JS
npm run test:archive -- ./ordinary-hours-1.0.0.tgz
```

The package version, npm channel and bundle version banners can change without affecting the API. Both checks must pass with the same report. If the public surface differs, stop and review the difference before tagging. Keep the RC1 baseline intact during promotion.

## Change the contract deliberately

1. Read the first changed line in the failure. If the difference is accidental, restore the public behavior or declaration. For a compatible addition, add a consumer that exercises it and keep the old calls passing.
2. For a breaking change, document the old and new calls, the replacement version, and effects on saves and rollback in the [changelog](../CHANGELOG.md) and [upgrade guide](upgrading.md). During 1.x, deprecate the old path and offer its replacement before removing it in a new major. Keep the 1.x baseline for that line and point the new major's checker at a new file.
3. For a compatible addition after 1.0, run `npm run build && node tools/public-api.mjs --update`. Review `git diff -- api` alongside the changed consumers and migration notes. The update only writes the report.
4. Run `npm run check` and include the report, fixtures and migration notes in the same review.
