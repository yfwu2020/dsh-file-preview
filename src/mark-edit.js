import {S, snap} from './mark-motion.js'
import {arrow, between, clamp, dist} from './mark-ink.js'

// Completed samples are immutable. Reuse bounds during pointer hit tests.
const boundsCache = new WeakMap()
export function markBounds(m) {
  if (m.box) return m.box
  const pts = m.amount ? m.form.pts : m.pts
  if (boundsCache.has(pts)) return boundsCache.get(pts)
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const p of pts) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    r = Math.max(r, p.x)
    b = Math.max(b, p.y)
  }
  const bounds = {x, y, w: r - x, h: b - y}
  boundsCache.set(pts, bounds)
  return bounds
}

// Keep the hit targets usable on thin strokes, independently of zoom.
export function grips(m, b, screen) {
  if (m.amount && m.form.type === 'arrow') {
    return [
      {...screen(m.pts[0]), edge: 'start'},
      {...screen(m.pts.at(-1)), edge: 'end'}
    ]
  }
  const dx = Math.max(0, 12 - b.w / 2),
    dy = Math.max(0, 12 - b.h / 2)
  return ['nw', 'ne', 'se', 'sw'].map((edge) => ({
    x: edge[1] === 'w' ? b.x - dx : b.x + b.w + dx,
    y: edge[0] === 'n' ? b.y - dy : b.y + b.h + dy,
    edge
  }))
}

// Always derive a frame from the original samples. Undo and crop versions
// share those arrays, and accumulating per-move transforms would drift.
export function adjustInk(m, source, b, next) {
  const map = (p) => ({
    x: next.x + (p.x - b.x) * (b.w ? next.w / b.w : 1),
    y: next.y + (p.y - b.y) * (b.h ? next.h / b.h : 1)
  })
  m.pts = source.pts.map(map)
  if (source.form) {
    m.form = {...source.form, pts: source.form.pts.map(map)}
    if (source.form.box) {
      const a = map(source.form.box),
        z = map({x: source.form.box.x + source.form.box.w, y: source.form.box.y + source.form.box.h})
      m.form.box = {...a, w: z.x - a.x, h: z.y - a.y}
      if (m.amount) m.box = m.form.box
    }
  }
}
export function adjustArrow(m, source, edge, dx, dy, page, scale) {
  const pts = [source.pts[0], source.pts.at(-1)]
  const i = edge === 'start' ? 0 : 1
  pts[i] = {x: clamp(pts[i].x + dx, 0, page.w), y: clamp(pts[i].y + dy, 0, page.h)}
  if (dist(...pts) * scale < 8) return
  m.form = arrow(pts)
  m.pts = pts
}

// Prefer the outside of the selection. For edge-to-edge crops, allow
// the action to tuck inside the frame, away from its size and mode switch.
export function deleteSpot(l, r, top, bottom, rect, obstructed, badge) {
  const options = [
    {x: l, y: top - 32},
    {x: l - 32, y: top},
    {x: r + 32, y: top},
    {x: l - 32, y: bottom},
    {x: l, y: bottom + 32},
    {x: r, y: top - 32},
    {x: l + 23, y: bottom - 23},
    {x: r - 23, y: bottom - 23},
    {x: r - 23, y: top + 23},
    {x: (r + l) / 2, y: top + 23}
  ]
  return options.find(
    (q) =>
      q.x >= rect.left + 15 &&
      q.x <= rect.right - 15 &&
      q.y >= rect.top + 15 &&
      q.y <= rect.bottom - 15 &&
      !(badge && q.x > badge.x - 16 && q.x < badge.x + badge.w + 16 && q.y > badge.y - 16 && q.y < badge.y + 37) &&
      !obstructed(q)
  )
}

// Geometry tracks the pointer exactly. Give only the rings a small amount
// of travel so the target stays easy to catch, even during a fast resize.
export function gripPainter(f, {spring, shadow, disk}) {
  const states = Array.from({length: 4}, () => ({x: S(0), y: S(0), size: S(0)}))
  let last
  return (m, b, dots, t, mouse, adjust) => {
    const center = {x: b.x + b.w / 2, y: b.y + b.h / 2}
    f.save()
    f.globalAlpha = clamp(t * 1.3)
    dots.forEach((q, i) => {
      const state = states[i]
      if (last !== m) {
        snap(state.x, q.x)
        snap(state.y, q.y)
        snap(state.size, 0)
      }
      const hot = adjust ? adjust.edge === q.edge : mouse && dist(q, mouse) < 11
      const u = spring(state.size, +!!hot, 32, 0.71)
      const r = (4 + 1.65 * u) * t
      const trail = {x: spring(state.x, q.x, 49, 0.79), y: spring(state.y, q.y, 49, 0.79)}
      const ring = between(q, trail, Math.min(0.4, 2.5 / Math.max(1, dist(q, trail))))
      const p = between(ring, center, Math.min(0.2, 5 / Math.max(1, dist(q, center))) * (1 - t))
      shadow(0.23, 5, 1)
      disk(p.x, p.y, r + 1.35, 'white')
      shadow(0, 0, 0)
      disk(p.x, p.y, r, m.crop ? '#3280f6' : m.color)
      disk(p.x, p.y, r * 0.55, 'white')
    })
    last = m
    f.restore()
  }
}
