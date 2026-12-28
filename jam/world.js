// This file belongs to your piece. Change the rules and replace draw() with your renderer.
const { createWorld, openSeed, HOUR, MINUTE, SECOND } = LivingTimeline

async function start() {
  const visit = await openSeed('jam/observatory/v1')
  const world = createWorld({
    seed: visit.seed, // use 'North' here for a shared sky
    epoch: Date.UTC(2026, 0, 1),
    initial: { passes: 0 },
    plan({ after, random, day }) {
      for (let hour = 0; hour < 24; hour++) {
        const delay = Math.floor(random('arrival/' + hour) * 10 * MINUTE)
        after('transit', hour * HOUR + delay, { orbit: day * 24 + hour }, 48 * MINUTE)
      }
    },
    rules: {
      transit: { end({ state }) { state.passes++ } }
    },
    signals: ({ phase, drift }) => ({
      rotation: phase(60 * SECOND),
      haze: drift('clouds', 12 * SECOND)
    })
  })

  const read = id => document.getElementById(id)
  read('seed').textContent = world.seed
  read('storage').textContent = visit.mode === 'memory' ? 'Page memory only' : 'Saved in this browser'

  function draw(frame) {
    read('time').textContent = new Date(frame.time).toISOString().slice(11, 19) + ' UTC'
    read('data').textContent = JSON.stringify(frame, (key, value) =>
      typeof value === 'number' ? Math.round(value * 10000) / 10000 : value, 2)
  }

  draw(world.at())
  setInterval(() => draw(world.at()), 250)
}

start().catch(error => { document.getElementById('data').textContent = error.message })
