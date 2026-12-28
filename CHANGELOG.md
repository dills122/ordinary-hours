# Changes

## 0.3.0-alpha.4 · Release candidate

- Added `recurring` for reusable planner offsets, `overnight` for shifts that cross a day boundary and `seasonalTransition` for smooth calendar weights.
- Added named TypeScript types for planners, event hooks, signals and schedule options. The root import stays `living-timeline` and the classic browser global stays `LivingTimeline`.
- Added an after-hours example and an offline install check for the packed package.
- No changes to seed storage, event ordering or checkpoint formats. Keep the existing revision when changing only the runtime. Give changed schedules a new revision.

## 0.3.0-alpha.3

Added bounded host history with optional browser persistence.

## 0.3.0-alpha.2

Added checkpointed replay, batched reads and opt-in browser worlds.

## 0.3.0-alpha.1

Initial jam release.
