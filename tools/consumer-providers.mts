import { createWorld, openWorld, type WorldOptions, type OpenWorldOptions, type Timeline } from 'ordinary-hours'

type State = { coat: string }
type Lights = { busy: boolean }
const epoch = 0
const checkpoints = { key: 'shop', revision: '1' }
const initial = { coat: 'green' }
const signals = () => ({ busy: true })

// Each provider is independent. Exercise both clocks and both exported options
// types, including definitions that arrive through a variable or a spread.
if (false) {
  // @ts-expect-error RC1 let this compile and threw on toUpperCase()
  createWorld<State, Lights>({ epoch }).at(0).state.coat.toUpperCase()
  // @ts-expect-error a signal callback cannot supply the initial state
  createWorld<State, Lights>({ epoch, signals })
  // @ts-expect-error initial state cannot supply the signals
  createWorld<State, Lights>({ epoch, initial })
  // @ts-expect-error a defaulted second type parameter must not erase the first
  createWorld<State>({ epoch })
  // @ts-expect-error contextual return types must not invent missing fields
  const promised: Timeline<State, Lights> = createWorld({ epoch })
  // @ts-expect-error supplying undefined still selects the empty default
  createWorld<State, Lights>({ epoch, initial: undefined, signals })
  // @ts-expect-error supplying undefined still selects the empty default
  createWorld<State, Lights>({ epoch, initial, signals: undefined })
  // @ts-expect-error a first visit still needs an initial state
  openWorld<State, Lights>({ checkpoints, backstory: 1, signals })
  // @ts-expect-error a known epoch still needs a signal callback
  openWorld<State, Lights>({ checkpoints, epoch, initial })
  // @ts-expect-error epoch and backstory remain mutually exclusive
  openWorld<State, Lights>({ checkpoints, epoch, backstory: 1, initial, signals })
  const partial: Partial<WorldOptions<State, Lights>> = {}
  // @ts-expect-error spreading a partial definition cannot guarantee initial
  const plain: WorldOptions<State, Lights> = { ...partial, epoch, signals }
  // @ts-expect-error bare open options must require signals too
  const visit: OpenWorldOptions<State, Lights> = { checkpoints, initial }
  // @ts-expect-error a union of required shapes still needs a provider
  createWorld<State | { hat: number }, {}>({ epoch })
  // @ts-expect-error undefined is a valid value here, but the key is required
  openWorld<{}, { busy: boolean | undefined }>({ checkpoints })
}

const definition: WorldOptions<State, Lights> = {
  epoch, initial: ({ pick }) => ({ coat: pick('coat', ['green']) }),
  signals: ({ state }) => ({ busy: state.coat.length > 0 })
}
const shop = createWorld(definition).at(0)
if (shop.state.coat.toUpperCase() !== 'GREEN' || !shop.signals.busy) throw new Error('Shop providers')

// TypeScript must also be able to prove presence before the type parameters
// are concrete, as in a library wrapping createWorld for several paintings.
function wrap<S extends object, T extends object>(initial: S, signals: () => T): Timeline<S, T> {
  return createWorld({ epoch, initial, signals })
}
const wrapped = wrap(initial, signals).at(0)
if (wrapped.state.coat !== 'green' || !wrapped.signals.busy) throw new Error('Generic providers')

const empty = createWorld({ epoch }).at(0)
const optional = createWorld<{ coat?: string }, Lights | { ready?: boolean }>({ epoch }).at(0)
const stateOnly = createWorld<State>({ epoch, initial }).at(0)
const signalsOnly = createWorld<{}, Lights>({ epoch, signals }).at(0)
if (Object.keys(empty.signals).length || Object.keys(empty.state).length ||
    optional.state.coat !== undefined || Object.keys(optional.signals).length ||
    stateOnly.state.coat !== 'green' || !signalsOnly.signals.busy) throw new Error('Optional providers')

// Keep inference for inline callbacks as well as explicit and reusable options.
async function browser() {
  await openWorld({ checkpoints })
  await openWorld<{}, Lights>({ checkpoints, signals })
  await openWorld<State>({ checkpoints, epoch, initial })
  const visit: OpenWorldOptions<State, Lights> = { checkpoints, initial, signals }
  const saved: Timeline<State, Lights> = await openWorld(visit)
  const inferred = await openWorld({
    checkpoints, backstory: 1,
    initial: ({ pick }) => ({ coat: pick('coat', ['green', 'blue']) }),
    signals: ({ state }) => ({ busy: state.coat.length > 0 })
  })
  const frame = inferred.at(0)
  const label: string = frame.state.coat
  const busy: boolean = frame.signals.busy
  // @ts-expect-error signal inference should not widen to any
  const wrong: number = frame.signals.busy
  return { saved, label, busy }
}
