// Numeric cooldowns keep their original timestamp and on-disk representation.
// Keyed rules also retain the latest start for active events and migration.
export function validKey(key) {
  return typeof key === 'string' ? key.length > 0 : Number.isSafeInteger(key)
}

export function latest(value) {
  return typeof value === 'number' ? value : value.latest
}

export function serializeStarts(starts) {
  return Array.from(starts, ([type, value]) => [type, typeof value === 'number'
    ? value
    : { latest: value.latest, keys: [...value.keys] }])
}

export function restoreStarts(entries, rules, epoch, time) {
  const starts = new Map()
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== 2) return
    const [type, value] = entry
    if (!rules.has(type) || starts.has(type)) return
    const keyed = typeof rules.get(type).cooldown === 'object'
    if (keyed !== (typeof value === 'object') || value === null) return
    const t = latest(value)
    if (!Number.isSafeInteger(t) || t < epoch || t > time) return
    if (!keyed) {
      starts.set(type, t)
      continue
    }
    if (!Array.isArray(value.keys)) return
    const keys = new Map()
    for (const pair of value.keys) {
      if (!Array.isArray(pair) || pair.length !== 2) return
      const [key, at] = pair
      if (!validKey(key) || keys.has(key) || !Number.isSafeInteger(at) || at < epoch || at > t) return
      keys.set(key, at)
    }
    // An empty map is possible immediately after migrating a numeric rule.
    if (keys.size && !value.keys.some(([, at]) => at === t)) return
    starts.set(type, { latest: t, keys })
  }
  return starts
}

export function migrateStarts(starts, rules) {
  for (const [type, value] of starts) {
    const rule = rules.get(type)
    if (!rule) starts.delete(type)
    else if (typeof rule.cooldown === 'number') starts.set(type, latest(value))
    else if (typeof value === 'number') {
      // A rule-wide timestamp cannot tell us which resident last visited.
      starts.set(type, { latest: value, keys: new Map() })
    }
  }
}
