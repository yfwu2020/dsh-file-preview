import {clamp} from './mark-ink.js'
import {S, snap} from './mark-motion.js'

// The glass, selection and individual glyphs have separate springs. Only
// the glyphs follow the pointer, so each button keeps its full hit area.
export function markToolbar(bar, freehand, box, fill, fx, signal) {
  const footer = bar.parentElement,
    dialog = footer.closest('dialog')
  const side = dialog.classList.contains('side')
  const {spring, wake, media} = fx
  const enter = S(0),
    focus = S(0),
    shine = S(0),
    position = S(0),
    expand = S(0)
  const puck = document.createElement('span')
  puck.className = 'tool-focus'
  bar.prepend(puck)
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
    started = false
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
  function draw(boxTool) {
    if (!dialog.classList.contains('ready') || dialog.classList.contains('first-stroke')) return
    const t = spring(enter, 1, 20, 0.76)
    const shown = spring(expand, Number(boxTool), 26, 0.85)
    const space = clamp(shown)
    const axis = side ? 'height' : 'width'
    const unit = side ? box.offsetHeight : box.offsetWidth
    fill.style[axis] = unit * space + 'px'
    fill.style.opacity = space
    fill.style.marginInlineStart = side ? '' : -3 * (1 - space) + 'px'
    fill.style.marginBlockStart = side ? -3 * (1 - space) + 'px' : ''
    footer.style.opacity = clamp(t * 1.5)
    const offset = (1 - t) * 22
    const width = 1 - (side ? 0.06 : 0.22) * (1 - t),
      height = 1 - (side ? 0.22 : 0.06) * (1 - t)
    footer.style.transform = side
      ? 'translate(' + -offset + 'px,-50%) scale(' + width + ',' + height + ')'
      : 'translate(-50%,' + offset + 'px) scale(' + width + ',' + height + ')'

    const active = boxTool ? box : freehand
    const target = side ? active.offsetTop : active.offsetLeft
    if (!started) snap(position, target)
    const at = spring(position, target, 29, 0.79)
    const stretch = Math.min(0.19, Math.abs(position.v) * 0.00045)
    puck.style.transform = side
      ? 'translateY(' + at + 'px) scale(' + (1 - stretch * 0.36) + ',' + (1 + stretch) + ')'
      : 'translateX(' + at + 'px) scale(' + (1 + stretch) + ',' + (1 - stretch * 0.36) + ')'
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
      const k = (1 + 0.16 * hover - 0.2 * push) * (1 - 0.42 * (1 - rise)) * (el === fill ? 0.6 + 0.4 * space : 1)
      const cross = (media.matches ? 0 : 2.2 * hover - 1.8 * push) - 7 * (1 - rise)
      el.style.setProperty(
        '--glyph',
        'translate(' + (side ? cross : drift) + 'px,' + (side ? drift : -cross) + 'px) scale(' + k + ')'
      )
      el.style.setProperty('--warm', hover)
    }
    started = true
  }
  function contains(p) {
    return area && p.x > area.x - 19 && p.x < area.x + area.w + 19 && p.y > area.y - 19 && p.y < area.y + area.h + 19
  }
  return {draw, contains}
}
