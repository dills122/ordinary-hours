/// <reference path="./kit/ordinary-hours.global.d.ts" />
/// <reference path="./kit/living-timeline.global.d.ts" />
import * as kit from './kit/ordinary-hours.js'
import * as legacy from './kit/living-timeline.js'
import type * as npm from 'ordinary-hours'

// The classic scripts expose both names. The declarations are opt-in.
const apis: (typeof npm)[] = [kit, legacy, OrdinaryHours, LivingTimeline]
for (const api of apis) {
  const world = api.createWorld({
    seed: 'Kit', epoch: 0, initial: { guests: 2 },
    rules: { visit: {
      at: 1, data: () => ({ who: 'Ada' }),
      duration: ({ read, data }) => data?.who === 'Ada' ? read('guests') ?? 0 : 1
    } }
  })
  const frame: kit.Snapshot<{ guests: number }, {}, { who: string }> = world.at(0)
  const visit = world.next('visit', { within: 10, where: e => e.data?.who === 'Ada' })
  // @ts-expect-error visits have string names
  const invalid: number | undefined = visit?.data?.who
}
// @ts-expect-error an unknown global API must not compile
OrdinaryHours.missingMethod()
// @ts-expect-error the classic alias has the same typed API
LivingTimeline.createWorld({ epoch: 'yesterday' })
// @ts-expect-error the module requires state even if it has no signals
kit.createWorld<{ count: number }>({ epoch: 0 })
// @ts-expect-error the legacy module must require a signal callback
legacy.createWorld<{}, { ready: boolean }>({ epoch: 0 })
// @ts-expect-error the classic global requires fields on first visits
OrdinaryHours.openWorld<{ count: number }>({ checkpoints: { key: 'birds', revision: '1' } })
// @ts-expect-error the classic alias also requires a signal callback
LivingTimeline.createWorld<{}, { ready: boolean }>({ epoch: 0 })
