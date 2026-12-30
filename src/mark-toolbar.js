import {clamp} from './mark-ink.js'
import {S, snap} from './mark-motion.js'

// The glass and individual glyphs have separate springs. Only
// the glyphs follow the pointer, so each button keeps its full hit area.
export function markToolbar(bar, smooth, fx, signal) {
  const footer = bar.parentElement,
    dialog = footer.closest('dialog')
  const side = dialog.classList.contains('side')
  const {spring, wake, media} = fx
  const enter = S(0),
    focus = S(0),
    shine = S(0),
    curve = S(Number(smooth.getAttribute('aria-pressed') === 'true'))
  const glyph = smooth.querySelector('path')
  const keys = [...footer.querySelectorAll('button')].map((el) => ({
    el,
    lift: S(0),
    press: S(0),
    arrive: S(0),
    drift: S(0)
  }))
  let pointer, held, area
  function track(e) {
    pointer = side ? e.clientY : e.clientX
    wake()
  }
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
  for (const event of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(event, release, {signal, capture: true})
  function draw() {
    if (!dialog.classList.contains('ready') || dialog.classList.contains('first-stroke')) return
    const t = spring(enter, 1, 20, 0.76)
    // Let the sharp bends round out as smoothing turns on.
    const k = spring(curve, Number(smooth.getAttribute('aria-pressed') === 'true'), 25, 0.76)
    const path = `M3 17 C${3 + 4 * k} 17 ${9 - 4 * k} 7 9 7 S${15 - 4 * k} 17 15 17 S${21 - 4 * k} 7 21 7`
    if (glyph.getAttribute('d') !== path) glyph.setAttribute('d', path)
    footer.style.opacity = clamp(t * 1.5)
    const offset = (1 - t) * 22
    const width = 1 - (side ? 0.06 : 0.22) * (1 - t),
      height = 1 - (side ? 0.22 : 0.06) * (1 - t)
    footer.style.transform = side
      ? 'translate(' + -offset + 'px,-50%) scale(' + width + ',' + height + ')'
      : 'translate(-50%,' + offset + 'px) scale(' + width + ',' + height + ')'

    const r = footer.getBoundingClientRect(),
      d = dialog.getBoundingClientRect()
    area = {x: r.left - d.left, y: r.top - d.top, w: r.width, h: r.height}
    const local = pointer == null ? null : pointer - (side ? r.top : r.left)
    const light = spring(focus, Number(local != null), 24, 0.86)
    if (local != null && light < 0.04) snap(shine, local)
    const spot = spring(shine, local ?? shine.x, 32, 0.87)
    footer.style.setProperty('--glint', light * 0.12)
    footer.style.setProperty('--point', side ? '50% ' + spot + 'px' : spot + 'px 50%')
    const mid = (side ? r.height : r.width) / 2
    for (const key of keys) {
      const {el} = key
      const pos = side ? el.offsetTop + el.offsetHeight / 2 : el.offsetLeft + el.offsetWidth / 2
      const delta = local == null ? 0 : local - pos
      const weight = local == null || el.disabled || el.inert ? 0 : Math.exp((-delta * delta) / 590)
      const hover = spring(key.lift, weight, 32, 0.78)
      const push = spring(key.press, Number(el === held), 39, 0.69)
      const drift = spring(key.drift, delta * weight * 0.19, 31, 0.8)
      const rise = spring(key.arrive, 1, 28 - 8 * clamp(Math.abs(pos - mid) / (mid || 1)), 0.73)
      const k = (1 + 0.16 * hover - 0.2 * push) * (1 - 0.42 * (1 - rise))
      const cross = (media.matches ? 0 : 2.2 * hover - 1.8 * push) - 7 * (1 - rise)
      el.style.setProperty(
        '--glyph',
        'translate(' + (side ? cross : drift) + 'px,' + (side ? drift : -cross) + 'px) scale(' + k + ')'
      )
      el.style.setProperty('--warm', hover)
    }
  }
  function contains(p) {
    return area && p.x > area.x - 19 && p.x < area.x + area.w + 19 && p.y > area.y - 19 && p.y < area.y + area.h + 19
  }
  return {draw, contains}
}
