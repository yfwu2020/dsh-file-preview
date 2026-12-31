import {clamp} from './mark-ink.js'
import {S} from './mark-motion.js'
import {neck} from './mark-popup.js'

// The capsule and individual glyphs have separate springs. Only
// the glyphs follow the pointer, so each button keeps its full hit area.
export function markToolbar(bar, smooth, fx, signal) {
  const footer = bar.parentElement,
    dialog = footer.closest('dialog')
  const side = dialog.classList.contains('side')
  const {spring, wake, media} = fx
  const connect = neck(footer)
  const enter = S(0),
    curve = S(Number(smooth.getAttribute('aria-pressed') === 'true'))
  const glyph = smooth.querySelector('path')
  const keys = [...footer.querySelectorAll('button')].map((el) => ({
    el,
    lift: S(0),
    press: S(0),
    arrive: S(0),
    drift: S(0)
  }))
  let pointer,
    held,
    area,
    finished,
    leaving = false
  // A press starts the return while the cursor disperses. A cancelled
  // press reverses this spring at its actual position and velocity.
  function withdraw(done) {
    leaving = true
    pointer = held = undefined
    finished = done
    if (done && (media.matches || enter.x < 0.014 || document.hidden)) {
      finished = null
      done()
    } else wake()
  }
  function resume() {
    finished = null
    leaving = false
    wake()
  }
  function track(e) {
    pointer = side ? e.clientY : e.clientX
    wake()
  }
  bar.addEventListener('scroll', wake, {signal})
  footer.addEventListener('pointermove', track, {signal})
  footer.addEventListener('pointerenter', track, {signal})
  footer.addEventListener(
    'pointerleave',
    () => {
      pointer = undefined
      wake()
    },
    {signal}
  )
  footer.addEventListener(
    'pointerdown',
    (e) => {
      const button = e.target.closest('button')
      if (!button || button.disabled || e.button !== 0) return
      held = button
      const key = keys.find((k) => k.el === button)
      if (key) key.press.v = 15
      wake()
    },
    {signal}
  )
  function release() {
    if (!held) return
    held = null
    wake()
  }
  for (const event of ['pointerup', 'pointercancel', 'blur'])
    window.addEventListener(event, release, {signal, capture: true})
  function draw() {
    if (!dialog.classList.contains('ready') || dialog.classList.contains('first-stroke')) return
    const t = spring(enter, leaving ? 0 : 1, leaving ? 29 : 21, leaving ? 0.84 : 0.78)
    const amount = clamp(t)
    if (leaving && finished && t < 0.014) {
      queueMicrotask(finished)
      finished = null
    }
    // Let the sharp bends round out as smoothing turns on.
    const k = spring(curve, Number(smooth.getAttribute('aria-pressed') === 'true'), 25, 0.76)
    const path = `M3 17 C${3 + 4 * k} 17 ${9 - 4 * k} 7 9 7 S${15 - 4 * k} 17 15 17 S${21 - 4 * k} 7 21 7`
    if (glyph.getAttribute('d') !== path) glyph.setAttribute('d', path)
    // Grow the capsule out of a round seed. Its centre moves ahead of the
    // ends; transverse compression follows the stretch, then settles.
    const r = footer.getBoundingClientRect(),
      d = dialog.getBoundingClientRect()
    const length = side ? r.height : r.width,
      thickness = side ? r.width : r.height
    const strain = Math.sin(Math.PI * amount)
    const span = 11 + (length - 11) * (t - 0.105 * strain)
    const breadth = 11 + (thickness - 11) * (t + 0.14 * Math.sin(2 * Math.PI * amount))
    const inset = (length - span) / 2,
      edge = (thickness - breadth) / 2
    const offset = (1 - t) * 19
    footer.style.setProperty('--shape', side ? inset + 'px ' + edge + 'px' : edge + 'px ' + inset + 'px')
    footer.style.setProperty('--show', clamp((amount - 0.65) * 4))
    footer.style.opacity = clamp(amount * 5)
    footer.style.transform = side ? 'translate(' + -offset + 'px,-50%)' : 'translate(-50%,' + offset + 'px)'
    const anchor = side ? {x: 0, y: d.height / 2} : {x: d.width / 2, y: d.height}
    connect(anchor, side ? 0 : -90, amount, 10 + edge - offset + 5)
    area = {x: r.left - d.left, y: r.top - d.top, w: r.width, h: r.height}
    const local = pointer == null ? null : pointer - (side ? r.top : r.left)
    const mid = length / 2
    const spread = span / (length || 1)
    const iconSize = Math.min(1, spread, breadth / (thickness || 1))
    const scroll = side ? bar.scrollTop : bar.scrollLeft
    for (const key of keys) {
      const {el} = key
      const centre = side ? el.offsetTop + el.offsetHeight / 2 : el.offsetLeft + el.offsetWidth / 2
      const pos = centre - (el.parentElement === bar ? scroll : 0)
      const delta = local == null ? 0 : local - pos
      const weight = local == null || el.disabled || el.inert ? 0 : Math.exp((-delta * delta) / 590)
      const hover = spring(key.lift, weight, 32, 0.78)
      const push = spring(key.press, Number(el === held), 39, 0.69)
      const drift = spring(key.drift, delta * weight * 0.19, 31, 0.8)
      const distance = clamp(Math.abs(pos - mid) / (mid || 1))
      const rise = spring(key.arrive, leaving ? 0 : 1, leaving ? 34 + distance * 9 : 28 - 8 * distance, 0.75)
      const reveal = clamp((amount - 0.24 - 0.36 * distance) * 3.6)
      el.style.setProperty('--reveal', reveal)
      const shift = (mid - pos) * (1 - spread)
      el.style.translate = side ? '0 ' + shift + 'px' : shift + 'px 0'
      el.style.scale = iconSize
      const k = (1 + 0.16 * hover - 0.2 * push) * (1 - 0.42 * (1 - rise))
      const cross = (media.matches ? 0 : 2.2 * hover - 1.8 * push) - 7 * (1 - rise)
      el.style.setProperty(
        '--glyph',
        'translate(' + (side ? cross : drift) + 'px,' + (side ? drift : -cross) + 'px) scale(' + k + ')'
      )
    }
  }
  function contains(p) {
    return area && p.x > area.x - 19 && p.x < area.x + area.w + 19 && p.y > area.y - 19 && p.y < area.y + area.h + 19
  }
  return {draw, contains, withdraw, resume}
}
