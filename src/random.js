// A named draw never consumes another rule's luck. Keep key boundaries unambiguous.
export function draw(...parts) {
  const text = JSON.stringify(parts)
  let value = 0
  for (let i = 0; i < text.length; i++) {
    value += text.charCodeAt(i)
    value += value << 10
    value ^= value >>> 6
  }
  value += value << 3
  value ^= value >>> 11
  value += value << 15
  return (value >>> 0) / 2 ** 32
}

export function choices(seed, scope) {
  const random = key => draw(seed, scope, key)
  function pick(key, items) {
    if (!items.length) throw new RangeError('pick needs at least one item')
    return items[Math.floor(random(key) * items.length)]
  }
  return { random, pick }
}
