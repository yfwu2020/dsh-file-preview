import {clamp} from './mark-ink.js'
import {springLoop, S} from './mark-motion.js'

// A small neck stretches from the control and pinches off before the
// panel settles. It shares the panel spring, including mid-flight reversals.
export function neck(panel) {
  const link = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  link.setAttribute('class', 'neck')
  link.setAttribute('aria-hidden', 'true')
  link.setAttribute('viewBox', '0 -12 34 24')
  const path = document.createElementNS(link.namespaceURI, 'path')
  link.append(path)
  panel.before(link)
  return (anchor, direction, k) => {
    const t = clamp(k)
    const alpha = clamp(t * 6) * clamp((0.94 - t) * 6)
    link.style.opacity = alpha
    if (!alpha) return
    const r = 7 - t * 7
    path.setAttribute('d', `M0 -6 Q16 ${6 - 2 * r} 34 -12 L34 12 Q16 ${2 * r - 6} 0 6Z`)
    link.style.transform = `translate(${anchor.x}px,${anchor.y - 12}px) rotate(${direction}deg) scaleX(${0.34 + 0.81 * t})`
  }
}

// Keep the pivot on the actual button even when the panel was pushed away
// from an edge. The leading axis stretches first, the cross axis catches up.
export function unfold(el, anchor, x, y, side, progress, connect) {
  const lag = 1 - progress
  const reach = 1 - 0.77 * lag
  const breadth = 1 - 0.91 * lag - 0.38 * lag * progress
  el.style.transformOrigin = anchor.x - x + 'px ' + (anchor.y - y) + 'px'
  el.style.transform =
    'translate3d(' + x + 'px,' + y + 'px,0) scale(' + (side ? reach : breadth) + ',' + (side ? breadth : reach) + ')'
  el.style.opacity = clamp(progress * 1.55)
  el.style.borderRadius = (el.id === 'mix' ? 24 : 15) + 40 * Math.max(0, lag) + 'px'
  connect(anchor, side ? 0 : anchor.y > y ? -90 : 90, progress)
}

export function popup(dialog, button, menu, signal) {
  const side = dialog.classList.contains('side')
  const amount = S(0),
    connect = neck(menu)
  const {spring, wake, media} = springLoop(paint, signal)
  let anchor,
    x,
    y,
    rows,
    open = false
  button.setAttribute('aria-expanded', 'false')
  button.setAttribute('aria-haspopup', 'menu')
  function paint() {
    const k = spring(amount, +open, open ? 23 : 30, open ? 0.71 : 0.88)
    if (!open && k < 0.01) {
      connect(anchor, 0, 0)
      menu.hidden = true
      return
    }
    unfold(menu, anchor, x, y, side, k, connect)
    for (const {el, delay} of rows) {
      const v = clamp((k - delay) / (1 - delay))
      el.style.opacity = v
      el.style.translate = (side ? (v - 1) * 12 : 0) + 'px ' + (side ? 0 : (1 - v) * 12) + 'px'
    }
  }
  function set(value) {
    if (open === value) return
    open = value
    button.setAttribute('aria-expanded', String(open))
    menu.inert = !open
    if (open) {
      menu.hidden = false
      const r = button.getBoundingClientRect(),
        b = dialog.getBoundingClientRect()
      const w = menu.offsetWidth,
        h = menu.offsetHeight
      anchor = {x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2}
      x = clamp(side ? r.right - b.left + 14 : anchor.x - w / 2, 6, Math.max(6, b.width - w - 6))
      y = clamp(side ? anchor.y - h / 2 : r.top - b.top - h - 14, 6, Math.max(6, b.height - h - 6))
      rows = [...menu.children]
        .filter((el) => !el.hidden)
        .map((el) => ({
          el,
          delay: 0.1 + 0.42 * clamp(Math.abs(y + el.offsetTop + el.offsetHeight / 2 - anchor.y) / Math.max(h, 1))
        }))
    }
    if (media.matches) paint()
    else {
      if (!amount.x) menu.style.opacity = 0
      wake()
    }
  }
  return {
    toggle: () => set(!open),
    close: () => set(false),
    get open() {
      return open
    }
  }
}
