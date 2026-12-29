import { DAY, HOUR, MINUTE } from '../../src/index.js'
import { defaults, harbour, timetable } from './world.js'
import { paint } from './paint.js'

const find = selector => document.querySelector(selector)
const player = find('#player')
const ctx = find('canvas').getContext('2d', { alpha: false })
const scrub = find('#scrub')
const seed = find('#seed')
const flocks = find('#flocks')
const rate = find('#rate')
const play = find('#play')
const tooltip = find('#tooltip')
const details = find('#details')
const expand = find('#expandView')
const sunset = 18 * HOUR + 45 * MINUTE
const rows = [
  ['ferry', 'Ferry', '#ffaf76'],
  ['light', 'Lighthouse', '#c5a1ff'],
  ['gulls', 'Gulls', '#73d4bc'],
  ['fog', 'Fog', '#86b9f0']
]
let world, schedule, frame, time = sunset
let playing = false, lastTick = 0, request
const two = n => String(n).padStart(2, '0')
const clock = ms => two(Math.floor(ms / HOUR)) + ':' + two(Math.floor(ms / MINUTE) % 60)
const percent = ms => ms / DAY * 100 + '%'

function label(button, text, icon) {
  button.title = text
  button.setAttribute('aria-label', text)
  button.querySelector('use').setAttribute('href', '#' + icon)
}

function sample(ms) {
  time = Math.floor(ms + DAY) % DAY
  frame = world.at(time)
  paint(ctx, frame)
  const sailing = frame.active.find(event => event.type === 'ferry')
  const status = sailing ? 'Ferry ' + Math.floor(sailing.progress * 100) + '% across' :
    schedule.some(e => e.cancelled && time >= e.start && time < e.end) ? 'Ferry cancelled by fog' : 'Ferry in port'
  const description = clock(time) + ' · ' + status
  ctx.canvas.setAttribute('aria-label', description + '. ' + (frame.signals.foggy ? 'Foggy.' : 'Clear.'))
  find('#summary').textContent = status
  find('#clock').textContent = clock(time)
  scrub.value = Math.floor(time / MINUTE)
  scrub.setAttribute('aria-valuetext', description)
  scrub.style.setProperty('--pos', percent(time))
  find('.chart').style.setProperty('--now', percent(time))
}

function loop(now) {
  if (now - lastTick >= 1000 / 30) {
    sample(time + (now - lastTick) * 300 * Number(rate.value))
    lastTick = now
  }
  request = requestAnimationFrame(loop)
}

function run(value) {
  playing = value
  cancelAnimationFrame(request)
  label(play, playing ? 'Pause' : 'Play', playing ? 'pause' : 'start')
  if (playing) {
    lastTick = performance.now()
    request = requestAnimationFrame(loop)
  }
}

function jump(ms) {
  run(false)
  sample(ms)
}

// The chart is built once per definition. Only the playhead moves during playback.
function drawRows() {
  const container = find('#rows')
  container.replaceChildren()
  tooltip.hidden = true
  for (const [type, name, color] of rows) {
    const row = document.createElement('div')
    row.className = 'row'
    row.style.setProperty('--tone', color)
    row.innerHTML = `<div class="rowName"><svg aria-hidden="true"><use href="#${type}Icon"/></svg><span>${name}</span></div><div class="track"></div>`
    container.append(row)
    const track = row.querySelector('.track')
    track.onclick = e => {
      const { left, width } = track.getBoundingClientRect()
      jump(Math.max(0, Math.min(DAY-1, (e.clientX - left) / width * DAY)))
    }
    const events = schedule.filter(event => event.type === type)
    for (const event of events) {
      const block = document.createElement('button')
      const text = event.cancelled ? clock(event.start) + ' · Ferry cancelled by fog' :
        name + ' · ' + clock(event.start) + ' – ' + clock(event.end)
      block.type = 'button'
      block.className = event.cancelled ? 'block cancel' : 'block'
      block.setAttribute('aria-label', text)
      block.style.left = percent(event.start)
      block.style.width = percent(event.end - event.start)
      block.onclick = e => {
        e.stopPropagation()
        jump(event.start)
      }
      block.onpointerenter = block.onfocus = () => {
        tooltip.textContent = text
        tooltip.hidden = false
        const { left, top, width } = block.getBoundingClientRect()
        tooltip.style.left = Math.max(6, Math.min(innerWidth - tooltip.offsetWidth - 6,
          left + width / 2 - tooltip.offsetWidth / 2)) + 'px'
        tooltip.style.top = Math.max(6, top - tooltip.offsetHeight - 7) + 'px'
      }
      block.onpointerleave = block.onblur = () => { tooltip.hidden = true }
      track.append(block)
    }
  }
}

function rebuild() {
  const options = {
    seed: seed.value.trim() || defaults.seed,
    interval: Number(find('[name=interval]:checked').value),
    fog: find('[name=fog]:checked').value,
    flocks: Number(flocks.value)
  }
  world = harbour(options)
  schedule = timetable(world)
  find('#count').textContent = options.flocks
  flocks.style.setProperty('--pos', options.flocks / flocks.max * 100 + '%')
  drawRows()
  sample(time)
}

seed.oninput = rebuild
seed.onblur = () => { seed.value = seed.value.trim() || defaults.seed }
seed.onkeydown = e => { if (e.key === 'Enter') seed.blur() }
find('#shuffleSeed').onclick = () => {
  const names = ['Maple', 'Beacon', 'Herring', 'Zephyr', 'Northstar', 'Solstice', 'Cedar', 'Driftwood']
  const choices = names.filter(name => name !== seed.value)
  seed.value = choices[Math.floor(Math.random() * choices.length)]
  rebuild()
}
find('.rules').oninput = rebuild
find('#reset').onclick = () => {
  run(false)
  seed.value = defaults.seed
  flocks.value = defaults.flocks
  rate.value = '1'
  find(`[name=interval][value="${defaults.interval}"]`).checked = true
  find(`[name=fog][value="${defaults.fog}"]`).checked = true
  time = sunset
  rebuild()
}
scrub.oninput = () => jump(Number(scrub.value) * MINUTE)
play.onclick = () => run(!playing)
document.addEventListener('visibilitychange', () => { lastTick = performance.now() })
for (const direction of [-1, 1]) {
  find(direction === 1 ? '#next' : '#previous').onclick = () => {
    const trips = schedule.filter(e => e.type === 'ferry')
    if (direction < 0) trips.reverse()
    const next = trips.find(e => direction * (e.start - time) > 0)
    jump((next || trips[0]).start)
  }
}

function focusMode(on) {
  document.body.classList.toggle('focus', on)
  for (const selector of ['header', '.heading', '.panels', '.hint']) find(selector).inert = on
  label(expand, on ? 'Exit expanded view' : 'Expand scene', on ? 'collapse' : 'expand')
  expand.focus({ preventScroll: true })
}

expand.onclick = () => focusMode(!document.body.classList.contains('focus'))
document.addEventListener('keydown', e => {
  if (details.open || e.altKey || e.metaKey || e.ctrlKey) return
  if (e.key === 'Escape' && document.body.classList.contains('focus')) focusMode(false)
  if (e.target.matches('select,input')) return
  if (e.key === ' ' && e.target === document.body) {
    e.preventDefault()
    run(!playing)
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault()
    jump(time + (e.key === 'ArrowRight' ? 1 : -1) * MINUTE * (e.shiftKey ? 60 : 1))
  }
})
window.addEventListener('scroll', () => { tooltip.hidden = true })

function inspect(trace) {
  find('#frameTab').setAttribute('aria-pressed', !trace)
  find('#traceTab').setAttribute('aria-pressed', trace)
  find('#explanation').textContent = trace ?
    'world.trace(0, DAY) lists each decision. A “when” result means fog blocked a departure.' :
    'world.at(' + time + ') at ' + clock(time) + '. Times are milliseconds after midnight.'
  find('#json').textContent = JSON.stringify(trace ? world.trace(0, DAY) : frame, null, 2)
  find('#json').scrollTop = 0
}
find('#frameTab').onclick = () => inspect(false)
find('#traceTab').onclick = () => inspect(true)
find('#dismiss').onclick = () => details.close()
for (const guide of [true, false]) {
  find(guide ? '#help' : '#inspect').onclick = () => {
    run(false)
    tooltip.hidden = true
    find('#guide').hidden = !guide
    find('#readout').hidden = guide
    find('#dialogTitle').textContent = guide ? 'How it works' : 'Inspect state'
    find('#example').textContent = `// ${clock(time)}, in milliseconds from midnight
const frame = world.at(${time})
const boat = frame.active.find(e => e.type === 'ferry')
boat?.progress  // ${frame.active.find(e => e.type === 'ferry')?.progress ?? 'undefined'}`
    if (!guide) inspect(false)
    details.showModal()
  }
}
rebuild()
