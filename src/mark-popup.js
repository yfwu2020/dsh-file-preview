import {clamp} from './mark-ink.js'
import {springLoop, S} from './mark-motion.js'

// The toolbar breaks free. Submenus retain a fine strand that bends as
// it stretches, then follows the same spring back into the toolbar.
export function neck(panel) {
  const strand = panel.tagName !== 'FOOTER'
  const link = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  link.setAttribute('class', strand ? 'neck strand' : 'neck')
  link.setAttribute('aria-hidden', 'true')
  link.setAttribute('viewBox', '0 -14 40 28')
  const path = document.createElementNS(link.namespaceURI, 'path')
  link.append(path)
  panel.before(link)
  return (anchor, direction, k, length = 32, lean = 0, sign = 1, shift = 0) => {
    const t = clamp(k)
    const alpha = clamp(t * 7) * (strand ? 0.39 + 0.61 * (1 - t * t) : clamp((0.9 - t) * 6))
    link.style.opacity = alpha
    if (!alpha) return
    const wave = Math.sin(t * Math.PI)
    const pose = `translate(${anchor.x}px,${anchor.y - 14}px) rotate(${direction}deg)`
    if (strand) {
      link.style.transform = pose
      path.setAttribute('d', filament(length, t, wave, lean, sign, shift))
    } else {
      const waist = 0.5 + 7.8 * (1 - t) ** 2,
        end = 6 + 7 * wave
      path.setAttribute(
        'd',
        `M0 -9 C9 -9 9 ${-waist} 20 ${-waist} S31 ${-end} 40 ${-end}
        L40 ${end} C31 ${end} 31 ${waist} 20 ${waist} S9 9 0 9 Z`
      )
      link.style.transform = pose + ' scaleX(' + Math.max(0, length) / 40 + ')'
    }
  }
}

// Two shoulders with different widths, joined off-centre. The toolbar end
// follows the pointer and the far end pulls gently in the opposite direction.
function filament(d, t, wave, lean, s, shift) {
  const f = 0.39 + 0.09 * wave,
    root = lean * 0.68 - s * 2.8,
    end = shift - lean * 0.33 + s * (2.3 - wave * 4)
  const curve = lean * 0.65 + s * (3.8 + wave * 2.8),
    mid = root + (end - root) * f + curve
  const r1 = 6 + wave * 5,
    r2 = 8 + wave * 4,
    u = 0.74 + 6.5 * (1 - t) ** 2
  const m = d * f,
    c1 = root + curve * 0.35,
    c2 = end - curve * 0.45,
    a = mid - u,
    b = mid + u
  return `M-1 ${root - r1} C${d * 0.05} ${c1 - 1.7} ${m * 0.45} ${a} ${m} ${a} S${d * 0.93} ${c2 - 0.6} ${d} ${end - r2}
     L${d} ${end + r2} C${d * 0.94} ${c2 + 2.3} ${m + (d - m) * 0.55} ${b} ${m} ${b} S${d * 0.04} ${c1 + 0.2} -1 ${root + r1}Z`
}

// Measure at the toolbar rim. The small gap is both the visible length of
// the strand and the distance the pointer must cross to reach the panel.
export function placement(dialog, button, panel, amount, wake) {
  const side = dialog.classList.contains('side')
  const r = button.getBoundingClientRect(),
    b = dialog.getBoundingClientRect()
  const bar = button.closest('footer').getBoundingClientRect()
  // Leave room for the thread even in a narrow sidebar.
  const room = b.width - (side ? bar.right - b.left + 38 : 12)
  const fit = clamp(room / Math.max(1, panel.offsetWidth), 0.72, 1)
  const w = panel.offsetWidth * fit,
    h = panel.offsetHeight * fit
  const cx = r.left - b.left + r.width / 2,
    cy = r.top - b.top + r.height / 2
  const edge = side ? bar.right - b.left : bar.top - b.top
  const x = clamp(side ? edge + 31 : cx - w / 2, 6, b.width - w - 6)
  const y = clamp(side ? cy - h / 2 : edge - h - 31, 6, b.height - h - 6)
  const gap = side ? x - edge : edge - y - h
  const anchor = side ? {x: edge, y: cy} : {x: cx, y: edge}
  const layout = {x, y, w, h, side, anchor, gap, fit, lean: S(0), aim: 0, sign: 1}
  if (!amount.x) amount.v = 5
  layout.follow = (e, velocity) => {
    const across = side ? e.clientY - b.top - cy : e.clientX - b.left - cx
    const along = side ? e.clientX - b.left - edge : edge - e.clientY + b.top
    layout.aim = clamp(across * 0.52, -13, 13) * (1 - 0.84 * clamp((along - gap) / 45))
    if (velocity != null) {
      layout.sign = Math.sign(Math.abs(velocity) > 0.075 ? velocity : Math.abs(across) > 2 ? across : 1)
      layout.lean.x = layout.aim * 0.65
    }
    wake()
  }
  return layout
}

export function panelSpring(spring, amount, open, layout) {
  if (layout) spring(layout.lean, open ? layout.aim : 0, 26, 0.71)
  return spring(amount, +open, 30, open ? 0.75 : 0.86)
}

// Start as a bead, then pull the far edge ahead of the sides. The pivot on
// the near edge stays aligned with the trigger even on a clamped panel.
export function unfold(el, {x, y, w, h, side, anchor, gap, fit, lean, sign}, progress, connect) {
  const t = clamp(progress)
  const stretch = Math.sin(Math.PI * t)
  const reach = progress + 0.09 * stretch
  const breadth = progress - 0.13 * stretch
  const sx = (side ? reach : breadth) + (18 / Math.max(w, 18)) * (1 - t)
  const sy = (side ? breadth : reach) + (18 / Math.max(h, 18)) * (1 - t)
  const length = Math.max(0, gap) * (progress + 0.19 * stretch)
  const pull = length - Math.max(0, gap)
  const shift = stretch * (sign * 6 + lean.x * 0.44)
  const left = side ? x + pull : x + (anchor.x - x) * (1 - sx) + shift
  const top = side ? y + (anchor.y - y) * (1 - sy) + shift : y - pull + h * (1 - sy)
  el.style.transformOrigin = '0 0'
  el.style.transform = `translate3d(${left}px,${top}px,0) scale(${sx * fit},${sy * fit})`
  el.style.opacity = clamp(progress * 4)
  const rad = (el.id === 'mix' ? 24 : 15) + 105 * (1 - t) ** 2,
    asym = stretch * 23 * sign
  el.style.borderRadius = [rad + asym, rad - asym * 0.4, rad, rad + asym * 0.68]
    .map((a) => Math.max(10, a) + 'px')
    .join(' ')
  connect(anchor, side ? 0 : -90, gap > 0 ? progress : 0, length + 1, lean.x, sign, shift)
}

export function popup(dialog, button, menu, signal) {
  const side = dialog.classList.contains('side')
  const amount = S(0),
    connect = neck(menu)
  const {spring, wake, media} = springLoop(paint, signal)
  let layout,
    rows,
    open = false
  button.setAttribute('aria-expanded', 'false')
  button.setAttribute('aria-haspopup', 'menu')
  function paint() {
    const k = panelSpring(spring, amount, open, layout)
    if (!open && k < 0.01) {
      connect(null, 0, 0)
      menu.hidden = true
      return
    }
    unfold(menu, layout, k, connect)
    for (const {el, delay} of rows) {
      const v = clamp((k - delay) / (1 - delay))
      el.style.setProperty('--enter', v)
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
      layout = placement(dialog, button, menu, amount, wake)
      const {y, h, anchor, fit} = layout
      rows = [...menu.children]
        .filter((el) => !el.hidden)
        .map((el) => ({
          el,
          delay:
            0.28 +
            0.32 *
              clamp(
                Math.abs(y + (el.offsetTop + el.offsetHeight / 2) * fit - (side ? anchor.y : y + h)) / Math.max(h, 1)
              )
        }))
    }
    if (media.matches) paint()
    else {
      if (!amount.x) menu.style.opacity = 0
      wake()
    }
  }
  return {
    show: () => {
      set(true)
      return layout
    },
    toggle: () => set(!open),
    close: () => set(false),
    get open() {
      return open
    }
  }
}
