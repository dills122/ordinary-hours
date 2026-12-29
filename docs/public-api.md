# Review a public API change

[The 1.x candidate baseline](../api/1.x.md) records the proposed [compatibility policy](compatibility-policy.md) after alpha.9. It includes the new helpers entry point. Keep using the published alpha.9 package for the separate replay and save comparisons.

## Check a candidate

Run `npm ci` in the checkout, then `npm run test:api` and `npm run test:package`.

- The first check builds the kit and compares the package export conditions, JavaScript names, value kinds, time constants and TypeScript declarations. It loads both browser modules and runs each classic script in a fresh context. Each script must expose the same object through `OrdinaryHours` and `LivingTimeline`. Each global declaration refers to its own module.
- The second check repeats the comparison after a clean archive install. Strict consumers exercise [callbacks and inferred data](../tools/consumer.mts), the [kit](../tools/consumer-kit.mts) and the [Node comparison tool](../tools/consumer-comparison.mts).
- The [negative tests](../stress/public-api.test.js) remove a JavaScript export and narrow a parameter from `number` to `0` in disposable copies. Both edits must fail the check.

The report includes local types used by public generics and preserves overload order. TypeScript removes ordinary comments and normalizes much of the formatting. A compiler update or equivalent type rewrite can still produce a diff. Review each change, including additions. The check cannot establish behavioral compatibility. Run the [replay and storage suites](../TESTING.md) as well.

## Change the contract deliberately

1. Read the first changed line in the failure. If the difference is accidental, restore the public behavior or declaration. For a compatible addition, add a consumer that exercises it and keep the old calls passing.
2. For a breaking change, document the old and new calls, the replacement version, and effects on saves and rollback in the [changelog](../CHANGELOG.md) and [upgrade guide](upgrading.md). During 1.x, deprecate the old path and offer its replacement before removing it in a new major. Keep the 1.x baseline for that line and point the new major's checker at a new file.
3. Once the change is intentional for the target line, run `npm run build && node tools/public-api.mjs --update`. Review `git diff -- api` alongside the changed consumers and migration notes. The update only writes the report.
4. Run `npm run check` and include the report, fixtures and migration notes in the same review.
