// Pixel art drawn from a snapshot. Even the ripples rewind with the clock.
const W = 600,
  H = 184,
  horizon = 111
const { sin, cos, abs, round, floor, PI } = Math
const clamp = n => Math.max(0, Math.min(1, n))
const mix = (a, b, p) => a + (b - a) * p

// Sky, horizon, two mountain ranges, shoreline, sea, foreground and clouds.
const night = ['101534', '242858', '514978', '423e6b', '2e335c', '1e2a4c', '354371', '0d1933', '292c53', '44416b']
const dawn = ['5259a3', 'dc83ad', 'ffca8e', 'a66b92', '6d5687', '424969', 'ba7d9f', '243653', 'a46494', 'ffc5ac']
const day = ['489ad1', '8fcae1', 'ffedc4', '91adb5', '618ea3', '376779', '69bbcc', '155775', 'b7d9e5', 'fff4db']
const dusk = ['3d437e', 'bd6896', 'ffc274', 'be6d80', '815175', '474571', 'e88a77', '283960', '975886', 'ffad8b']
const twilight = ['202655', '5b4a8c', 'f58279', '7d5075', '533f6f', '30355d', '956383', '17254b', '443469', 'a05a82']
const keys = [
  [0, night],
  [4, night],
  [5, twilight],
  [6, dawn],
  [8, day],
  [16, day],
  [18, dusk],
  [19, dusk],
  [20, twilight],
  [21.5, night],
  [24, night]
]
function blend(a, b, t) {
  const channel = i => round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t))
  return `rgb(${channel(0)},${channel(2)},${channel(4)})`
}

// Texture noise is local to the renderer and independent of world decisions.
function noise(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export function paint(ctx, { state, signals, active }) {
  const { hour: h, foggy, beacon } = signals
  const seed = state.landscape
  const [lo, a] = keys.findLast(([time]) => h >= time)
  const [hi, b] = keys.find(([time]) => h < time)
  const [top, mid, low, far, near, ridge, sea, deep, cloud, edge] = a.map((v, i) =>
    blend(v, b[i], (h - lo) / (hi - lo))
  )
  const dark = clamp((abs(h - 12) - 6) / 2.8)
  const warm = clamp(1 - abs(abs(h - 12) - 6.5) / 2.1)
  const shade = (sun, moon) => blend(sun, moon, dark)
  const ink = shade('242342', '10152c'),
    pine = shade('283956', '121933')
  const lamp = '#ffcf77',
    glint = '#fff3b6'
  const tick = h * 36
  const box = (x, y, w, height, color) => {
    ctx.fillStyle = color
    ctx.fillRect(round(x), round(y), round(w), round(height))
  }
  function line(x, y, u, v, color, size = 1) {
    const steps = Math.max(abs(x - u), abs(y - v), 1)
    for (let i = 0; i <= steps; i++) box(mix(x, u, i / steps), mix(y, v, i / steps), size, size, color)
  }
  function disc(x, y, r, color) {
    for (let i = -r; i <= r; i++) {
      const side = floor(Math.sqrt(r * r - i * i))
      box(x - side, y + i, side * 2 + 1, 1, color)
    }
  }
  function wash(y, height, colors) {
    const g = ctx.createLinearGradient(0, y, 0, y + height)
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
    box(0, y, W, height, g)
  }
  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    box(x - r, y - r, r * 2, r * 2, g)
  }
  wash(0, horizon, [top, mid, low, low])
  const sunX = round(314 + (h - 12) * 12)
  const sunY = round(89 - 64 * cos(((h - 12) * PI) / 15))
  const moonX = round(320 + 14 * (h < 12 ? h : h - 24))
  const moonY = round(29 + 2 * Math.min(h, 24 - h) ** 2)
  let rnd = noise(seed)
  if (dark > 0) {
    for (let i = 0; i < 175; i++) {
      ctx.globalAlpha = dark * (0.56 + 0.36 * sin(i + tick / 10))
      const x = floor(rnd() * W),
        y = floor(rnd() * 90)
      box(x, y, 1, 1, glint)
      if (i % 19 === 0) {
        box(x - 1, y, 3, 1, glint)
        box(x, y - 1, 1, 3, glint)
      }
    }
    ctx.globalAlpha = clamp((dark - 0.5) * 2)
    glow(moonX, moonY, 48, '#adbfff70')
    disc(moonX, moonY, 10, '#f6efd6')
    disc(moonX - 3, moonY - 3, 2, '#e8e1d3')
    disc(moonX + 3, moonY + 5, 1, '#e8e1d3')
    ctx.globalAlpha = 1
  }
  if (dark < 1) {
    ctx.globalAlpha = 1 - dark
    ctx.globalCompositeOperation = 'lighter'
    glow(sunX, sunY, 134, '#ff722163')
    glow(sunX, sunY, 45, '#ff9a2840')
    ctx.globalCompositeOperation = 'source-over'
    disc(sunX, sunY, 15 + round(warm * 3), '#ffffd2')
    ctx.globalAlpha = 1
  }

  // Long, broken shelves of cloud, lit from below.
  rnd = noise(seed + 90)
  for (let i = 0; i < 22; i++) {
    const x = ((rnd() * 770 + h * (9 + (i % 4))) % 770) - 100
    const y = floor(rnd() * 72) + 5
    const width = 14 + rnd() * 86
    const depth = 2 + rnd() * 8
    ctx.globalAlpha = i % 3 === 0 ? 0.45 : 0.72
    for (let j = 0; j < 18; j++) {
      const p = rnd(),
        len = rnd() * width * 0.33 + 4
      const rise = Math.ceil(sin(p * PI) * rnd() * depth)
      box(x + width * p, y - rise, len, rise + 1, cloud)
      box(x + width * p - 3, y + (j % 3), len, 1, edge)
    }
  }
  ctx.globalAlpha = 1
  for (let layer = 0; layer < 3; layer++) {
    rnd = noise(seed + layer * 310)
    let walk = 0
    for (let x = 0; x < W; x++) {
      const u = x + layer * 93 + (seed % 113)
      const slope = Math.min(1, abs(x - 350) / 210)
      walk = 0.94 * walk + (rnd() - 0.5) * 1.9
      const wave = 8 * sin(u / 44) + 5 * cos(u / 19) + 3 * sin(u / 11)
      const height = (22 - layer * 4 + wave) * slope
      const y = round(95 + layer * 7 - height + walk)
      const trees = layer === 2 ? floor(rnd() * 5) : 0
      box(x, y - trees, 1, horizon - y + trees + 2, [far, near, ridge][layer])
      if (layer === 2 && dark + warm > 0.3 && rnd() < 0.07) box(x, 108 - rnd() * 4, 1, 1, lamp)
    }
  }
  if (foggy) wash(58, 54, ['#8c9fc800', '#adbed2dc'])
  wash(horizon, H - horizon, [sea, shade('656b9f', '23355e'), deep])
  rnd = noise(seed + 2)
  for (let i = 0; i < 1280; i++) {
    const row = rnd(),
      d = row * (H - horizon)
    const x = rnd() * W + 4 * sin(i * 7 + tick * 0.25)
    const len = (1 + rnd() * 10) * (0.5 + row)
    ctx.globalAlpha = 0.12 + rnd() * 0.34
    box(x, horizon + d, len, row > 0.64 && i % 5 === 0 ? 2 : 1, i % 2 ? low : deep)
  }
  for (let i = 0; i < 188; i++) {
    const row = rnd(),
      radius = 16 + row * 52
    const dx = (rnd() + rnd() - 1) * radius + sin(i + tick * 0.25) * 4
    ctx.globalAlpha = (0.36 + warm * 0.62) * (1 - row * 0.6) * (0.65 + rnd() * 0.35)
    box(
      (dark > 0.65 ? moonX : sunX) + dx - 5,
      horizon + row * (H - horizon),
      2 + rnd() * 14,
      1,
      dark > 0.65 ? '#c5cef6' : abs(dx) < 12 ? glint : lamp
    )
  }
  ctx.globalAlpha = 1

  function tree(x, foot, height, color, rim) {
    box(x, foot - height, 1, height, color)
    for (let i = 3; i < height * 0.94; i += 2) {
      const width = floor((i * 0.19 + (i % 6) * 0.36) * (0.72 + rnd() * 0.35))
      box(x - width, foot - height + i, width * 2 + 1, 2, color)
      if (rim && rnd() > 0.35) box(x + width, foot - height + i, 1, 1, rim)
    }
  }
  function rock(x, y, w, size) {
    box(x + 2, y, w - 4, size, pine)
    box(x, y + 2, w, size - 2, ink)
    box(x + 3, y, w - 7, 1, shade('935c65', '444467'))
    box(x + 2, y + 1, w / 2, 2, shade('574564', '2e3051'))
  }
  function reflection(x, y, width, height, color) {
    for (let i = 0; i < height; i++) {
      const t = 1 - i / height
      ctx.globalAlpha = t * (0.42 + 0.23 * sin(i * 7 + tick * 0.5))
      box(x + sin(i * 3 + tick * 0.4) * 3 - (width * t) / 2, y + i, width * t + (i % 3) * 5, 1, color)
    }
    ctx.globalAlpha = 1
  }
  function cottage(x, y, w, h, roof) {
    const wall = shade('f4b273', '624960')
    box(x, y - h, w, h, ink)
    box(x + 1, y - h + 1, w - 2, h - 2, shade('ae6260', '493758'))
    box(x + w * 0.58, y - h + 1, w * 0.4, h - 1, wall)
    box(x + 3, y - h - 8, 3, 8, ink)
    for (let i = 0; i < 8; i++) {
      box(x + i - 2, y - h - i, w + 4 - i * 2, 1, ink)
      if (i > 0 && i < 7) box(x + i - 1, y - h - i, w * 0.59, 1, roof)
      if (i < 6) box(x + w * 0.58 + i, y - h - i, w * 0.4 - i * 2, 1, wall)
    }
    for (let i = 3; i < w - 4; i += 6) {
      box(x + i - 1, y - 8, 4, 6, ink)
      box(x + i, y - 7, 2, 3, beacon ? glint : '#6b7391')
      if (beacon) glow(x + i + 1, y - 5, 6, '#ffa73274')
    }
    box(x + w - 6, y - 6, 3, 6, ink)
    box(x + w - 6, y - 5, 1, 2, beacon ? lamp : ridge)
  }
  rnd = noise(81 + seed)
  reflection(71, 127, 213, 56, ink)
  reflection(546, 120, 205, 48, ink)
  // West headland and keeper's cottage.
  for (let x = 0; x < 129; x += 4) {
    const y = 76 + x * 0.28
    tree(x, y + 12, 12 + rnd() * 26, ridge)
    box(x, y + 7, 5, 125 - y - 7, ridge)
  }
  for (let x = 0; x < 95; x += 6) {
    const y = 91 + x * 0.16
    tree(x, y, 18 + rnd() * 40, pine, near)
    box(x, y - 2, 7, 124 - y, pine)
  }
  for (let x = 0; x < 162; x++) {
    const y = round(94 + x * 0.11 + sin(x / 11) * 2 + Math.max(0, x - 130) * 0.42)
    box(x, y, 1, 127 - y, pine)
    box(x, y - 1, 1, 2, shade('8d6351', '303558'))
  }
  cottage(55, 100, 29, 14, shade('ca5341', '673553'))
  cottage(78, 102, 20, 10, shade('e07548', '76405a'))
  // Striped masonry, lantern room, rail, cap and vane.
  const lx = 110,
    ly = 46
  box(lx - 13, 102, 27, 4, ink)
  for (let j = 0; j < 48; j++) {
    const r = 6 + floor(j / 11)
    const red = (j >= 10 && j < 19) || (j >= 32 && j < 41)
    box(lx - r - 1, 55 + j, 2 * r + 3, 1, ink)
    box(lx - r, 55 + j, 2 * r + 1, 1, red ? shade('de4d3e', '7d3d55') : shade('ffdfa8', '887893'))
    box(lx - r, 55 + j, r - 1, 1, red ? shade('953643', '412e4d') : shade('a28388', '504968'))
    box(lx + r - 1, 55 + j, 2, 1, red ? '#ff854e' : shade('fff2bf', 'bcb0aa'))
  }
  for (const y of [59, 77, 94]) {
    box(lx + 1, y, 3, y === 94 ? 9 : 5, ink)
    box(lx + 2, y + 1, 1, 3, beacon ? lamp : near)
  }
  box(lx - 8, ly - 2, 17, 11, ink)
  box(lx - 5, ly - 1, 11, 8, beacon ? lamp : '#8291ae')
  for (const offset of [-5, -2, 2, 5]) box(lx + offset, ly - 1, 1, 8, ink)
  box(lx - 11, ly + 7, 23, 3, ink)
  box(lx - 11, ly + 3, 23, 1, ink)
  for (let i = -10; i <= 10; i += 4) box(lx + i, ly + 3, 1, 6, ink)
  for (let j = 0; j < 7; j++) box(lx - 9 + j, ly - 3 - j, 19 - 2 * j, 1, j === 0 ? ink : shade('953f44', '452949'))
  box(lx, ly - 16, 1, 8, ink)
  box(lx + 1, ly - 15, 7, 3, '#ff6d52')
  if (beacon) {
    const length = round((foggy ? 163 : 245) * (0.74 + 0.25 * cos(tick * 0.1)))
    for (let i = 0; i < length; i++) {
      ctx.globalAlpha = Math.floor(156 * (1 - i / length)) / 255
      box(lx + i, ly + 2 - i * 0.055, 1, 2 + i * 0.15, '#fff7a9')
    }
    ctx.globalAlpha = 1
    glow(lx, ly + 2, 29, '#ffac29bc')
    disc(lx, ly + 2, 3, '#fff7b3')
    box(lx - 10, ly + 2, 21, 1, '#fff4bc')
    reflection(lx + 20, 130, 8, 47, lamp)
  }
  for (let i = 0; i < 65; i++) {
    const x = rnd() * 160
    rock(x, 111 + (x > 130 ? 8 : 0) + rnd() * 8, 9 + rnd() * 19, 6 + rnd() * 8)
  }
  for (let i = 0; i < 13; i++) tree(rnd() * 57, 115, 24 + rnd() * 53, ink, pine)
  tree(49, 109, 43, ink, pine)
  tree(136, 113, 19, pine, near)
  // East village and pier.
  for (let x = 437; x < W; x += 4) {
    const y = 110 - (x - 437) * 0.22
    tree(x, y + 6, 13 + rnd() * 24, pine)
    box(x, y + 1, 5, 117 - y, pine)
  }
  for (let x = 493; x < W; x += 5) tree(x, 100, 20 + rnd() * 56, ink, ridge)
  for (let i = 0; i < 6; i++)
    cottage(
      480 + i * 23,
      101 - i * 4,
      21 + rnd() * 10,
      12 + floor(rnd() * 8),
      i % 2 ? shade('b45149', '56344e') : shade('58506b', '312d48')
    )
  for (let x = 445; x < W; x += 10) rock(x, 110 + rnd() * 3, 18, 9)
  for (let i = 0; i < 6; i++) {
    const x = 454 + i * 27
    cottage(x, 114, 23 + rnd() * 8, 10 + rnd() * 9, i % 2 ? shade('6e4156', '382647') : shade('dc6043', '663549'))
    if (beacon) reflection(x + 10, 121, 9, 37, lamp)
  }
  for (let x = 437; x < W; x += 14) {
    box(x, 115, 4, 16, ink)
    line(x, 129, x + 14, 117, ink, 2)
    reflection(x, 130, 6, 20, ink)
  }
  box(430, 116, 170, 5, ink)
  box(431, 115, 169, 1, shade('d58451', '664562'))
  for (let i = 0; i < 5; i++) {
    const x = 437 + i * 39,
      y = 97 - (i % 2) * 5
    box(x, y, 2, 21 + (i % 2) * 5, ink)
    box(x - 1, y - 2, 4, 2, ink)
    box(x, y, 2, 4, beacon ? glint : low)
    if (beacon) glow(x + 1, y, 11, '#ffa83087')
    for (let j = 0; j < 39; j++)
      box(x + j, y + round(6 * sin((j / 39) * PI) + (j / 39) * (i % 2 ? 5 : -5)), 1, 1, ink)
  }
  for (let i = 0; i < 11; i++) {
    const f = (i / 11 + tick / 98) % 1
    ctx.globalAlpha = (1 - f) * 0.5
    box(533 + 18 * f + sin(f * 13) * 2, 65 - f * 30, 4 + f * 6, 2 + f * 2, edge)
  }
  ctx.globalAlpha = 1
  if (foggy) {
    wash(0, 146, ['#8c9fc896', '#c6d6e3d6', '#ccd4dcc2', '#99a7c07c'])
    if (beacon) {
      glow(lx, ly + 2, 41, '#ffb132d9')
      disc(lx, ly + 2, 2, glint)
    }
  }
  // Crossings alternate direction only after a successful arrival.
  const trip = active.find(event => event.type === 'ferry')
  const sign = state.crossings % 2 ? -1 : 1
  const x = round(301 + sign * ((trip?.progress ?? 0) - 0.5) * 278)
  const y = round(145 + sin(tick * 0.4))
  const red = { vermilion: '#ed5342', teal: '#2da29c', ochre: '#f99646', blue: '#4387cc' }[state.hull]
  const white = shade('fff0ca', 'b1adc4')
  const glass = beacon ? glint : '#34618a'
  reflection(x, y, 76, 36, ink)
  reflection(x + 4, y + 3, 46, 24, beacon ? lamp : white)
  reflection(x, y, 80, 12, red)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(sign, 1)
  if (trip) {
    rnd = noise(seed + 440)
    for (let i = 0; i < 65; i++) {
      const p = (rnd() + tick / 35) % 1
      ctx.globalAlpha = 1 - p
      box(-32 - p * 70, rnd() * (4 + p * 9) - 2, 3 + rnd() * 10, 1, white)
    }
    for (let i = 0; i < 10; i++) {
      const f = (i / 10 + tick * 0.048) % 1
      ctx.globalAlpha = 0.72 * (1 - f)
      disc(-13 - f * 38, -31 - f * 13 + round(2 * sin(f * 10)), round(2 + 4 * f), white)
    }
    ctx.globalAlpha = 1
  }
  // Mast, pennant, stack, wheelhouse, passenger deck, tyres and bow.
  box(2, -37, 1, 20, ink)
  box(-4, -34, 13, 1, ink)
  box(1, -39, 3, 2, glint)
  box(-26, -36, 1, 19, ink)
  box(-35, -36, 9, 5, '#ed5140')
  box(-36, -34, 4, 1, white)
  box(-18, -31, 9, 16, ink)
  box(-17, -27, 7, 7, '#ef6046')
  box(-19, -31, 11, 3, ink)
  box(-4, -26, 24, 11, ink)
  box(-3, -25, 22, 9, white)
  for (let j = 0; j < 4; j++) {
    box(-2 + 5 * j, -24, 4, 5, ink)
    box(-1 + 5 * j, -23, 2, 3, glass)
  }
  box(-7, -27, 29, 2, ink)
  box(-5, -27, 25, 1, '#ed6046')
  box(-30, -18, 59, 13, ink)
  box(-29, -16, 57, 10, white)
  box(-33, -18, 65, 2, ink)
  for (let j = 0; j < 10; j++) {
    box(-27 + j * 5, -15, 4, 6, ink)
    box(-26 + j * 5, -14, 2, 4, glass)
  }
  box(24, -15, 2, 8, ink)
  for (let i = -39; i <= 40; i += 4) box(i, -11, 1, 4, ink)
  box(-39, -11, 79, 1, ink)
  for (let j = 0; j < 10; j++) box(-41 + floor(j * 0.64), -9 + j, 85 - floor(j * 1.7), 1, j < 2 || j >= 7 ? ink : red)
  box(-38, -8, 78, 1, white)
  box(-38, -2, 70, 1, '#e95b43')
  for (let i = -24; i < 29; i += 12) {
    disc(i, -6, 3, ink)
    disc(i, -6, 1, red)
  }
  disc(-3, -12, 4, '#fa6739')
  disc(-3, -12, 2, white)
  disc(-3, -12, 1, ink)
  if (beacon) {
    glow(14, -21, 12, '#ffae485c')
    glow(2, -38, 6, '#ffe78099')
  }
  if (trip) {
    box(29, 0, 14, 1, white)
    box(34, -1, 6, 1, white)
    box(39, -3, 2, 1, white)
  }
  ctx.restore()

  for (const flock of active.filter(e => e.type === 'gulls')) {
    const cx = 75 + 450 * flock.progress
    for (let i = 0; i < flock.data.count; i++) {
      const u = round(cx + (i % 2 ? 1 : -1) * i * 9)
      const v = round(34 + i * 4 + 5 * sin(i * 2 + flock.progress * PI * 2))
      const tip = round(2.4 * sin(tick * 0.52 + i * 5))
      line(u, v, u - 2, v - 2, ink)
      line(u - 2, v - 2, u - 5, v - 1 + tip, ink)
      line(u, v, u + 2, v - 2, ink)
      line(u + 2, v - 2, u + 5, v - 1 + tip, ink)
    }
  }
  // Near shore, framing the channel.
  rnd = noise(seed + 7)
  for (let i = 0; i < 92; i++) {
    const px = (i % 2 ? W : 0) + (i % 2 ? -1 : 1) * rnd() * 115
    const py = 149 + (px > 300 ? W - px : px) * 0.31 + rnd() * 12
    rock(px - 9, py, 14 + rnd() * 18, 21)
  }
  for (let i = 0; i < 165; i++) {
    const d = rnd() * 95,
      px = round(i % 2 ? d : W - d)
    const y0 = round(165 + d * 0.26)
    line(px, y0, px + 9 * rnd() - 4, y0 - 5 - rnd() * 19, ink, 2)
    box(px, y0, 4, 18, ink)
    if (i % 5 === 0) box(px, y0 - 9, 2, 2, shade('ef8b5a', '6d4e68'))
  }
}
