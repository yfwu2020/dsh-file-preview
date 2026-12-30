export const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v))
export const mix = (a, b, t) => a + (b - a) * t
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
export const between = (a, b, t) => ({x: mix(a.x, b.x, t), y: mix(a.y, b.y, t)})

export function arrow(pts) {
  const start = pts[0],
    end = pts.at(-1),
    ang = Math.atan2(end.y - start.y, end.x - start.x)
  return {
    type: 'arrow',
    pts: pts.map((_, i) => between(start, end, i / Math.max(1, pts.length - 1))),
    ang,
    chord: dist(start, end)
  }
}

// Smooth in distance along the stroke instead of event count, so a pause
// or a change of mouse speed doesn't give one area disproportionate weight.
// Keep the ends fixed and retain a sample for every raw point for the morph.
function smoothCurve(pts, scale, length) {
  if (pts.length < 4 || length * scale < 16) return
  const arc = [0]
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + dist(pts[i - 1], pts[i]))
  const sigma = clamp(length * scale * 0.065, 5, 18) / scale
  const radius = 3 * sigma
  const smooth = pts.map((p, i) => {
    if (!i || i === pts.length - 1) return {...p}
    let x = 0,
      y = 0,
      weight = 0
    // Reflect at each endpoint to avoid shortening the stroke.
    for (let j = i; j >= 0 && arc[i] - arc[j] <= radius; j--) accumulate(j)
    for (let j = i + 1; j < pts.length && arc[j] - arc[i] <= radius; j++) accumulate(j)
    function accumulate(j) {
      const span = (arc[j + 1] ?? length) - (arc[j - 1] ?? 0)
      function include(offset, a, b) {
        const w = span * Math.exp(-0.5 * (offset / sigma) ** 2)
        x += a * w
        y += b * w
        weight += w
      }
      const q = pts[j]
      include(arc[j] - arc[i], q.x, q.y)
      if (arc[j] + arc[i] < radius) include(arc[j] + arc[i], 2 * pts[0].x - q.x, 2 * pts[0].y - q.y)
      if (2 * length - arc[j] - arc[i] < radius)
        include(2 * length - arc[j] - arc[i], 2 * pts.at(-1).x - q.x, 2 * pts.at(-1).y - q.y)
    }
    return weight ? {x: x / weight, y: y / weight} : {...p}
  })
  return {type: 'curve', pts: smooth}
}

// Keep the samples intact so the user can leave the snap by continuing to draw.
export function infer(pts, scale, smooth = true) {
  const curve = () => (smooth ? smoothCurve(pts, scale, length) : undefined)
  const start = pts[0],
    end = pts.at(-1)
  let l = start.x,
    r = l,
    t = start.y,
    b = t,
    length = 0
  for (let j = 1; j < pts.length; j++) {
    const q = pts[j]
    l = Math.min(l, q.x)
    r = Math.max(r, q.x)
    t = Math.min(t, q.y)
    b = Math.max(b, q.y)
    length += dist(pts[j - 1], q)
  }
  const rx = (r - l) / 2,
    ry = (b - t) / 2,
    cx = l + rx,
    cy = t + ry,
    chord = dist(start, end)
  if (chord * scale > 49 && length < chord * 1.085) {
    const tolerance = Math.max(3.5 / scale, chord * 0.038)
    const straight = pts.every(
      (p) => Math.abs((p.x - start.x) * (end.y - start.y) - (p.y - start.y) * (end.x - start.x)) <= chord * tolerance
    )
    if (straight) return arrow(pts)
  }
  if (Math.min(rx, ry) * scale < 13 || chord > Math.max(rx, ry) * 0.98) return curve()
  const angles = pts.map((q) => Math.atan2((q.y - cy) / ry, (q.x - cx) / rx))
  let path = 0,
    dev = 0
  for (let i = 1; i < pts.length; i++) {
    const diff = angles[i] - angles[i - 1]
    path += Math.atan2(Math.sin(diff), Math.cos(diff))
    dev += Math.abs(Math.hypot((pts[i].x - cx) / rx, (pts[i].y - cy) / ry) - 1)
  }
  if (Math.abs(path) < 4.95 || Math.abs(path) > 7.9) return curve()
  const zones = new Set()
  let edges = 0
  for (const q of pts) {
    const x = (q.x - cx) / rx,
      y = (q.y - cy) / ry
    if (Math.abs(x) > 0.78 && Math.abs(y) > 0.78) zones.add((x > 0 ? 1 : 0) + (y > 0 ? 2 : 0))
    edges += Math.abs(1 - Math.max(Math.abs(x), Math.abs(y))) < 0.115 ? 1 : 0
  }
  if (zones.size === 4 && edges / pts.length > 0.75) {
    return {
      type: 'rect',
      box: {x: l, y: t, w: r - l, h: b - t},
      pts: pts.map((q) => {
        const x = (q.x - cx) / rx,
          y = (q.y - cy) / ry
        return Math.abs(x) > Math.abs(y) ? {x: x < 0 ? l : r, y: q.y} : {x: q.x, y: y < 0 ? t : b}
      })
    }
  }
  // A fast rectangle may only have samples at the corners. Radial
  // deviation from an ellipse is meaningful only after ruling out boxes.
  if (dev / pts.length > 0.24) return curve()
  const delta = Math.sign(path) * Math.PI * 2 - path
  return {
    type: 'oval',
    pts: angles.map((theta, i) => {
      const a = theta + delta * (i / (pts.length - 1) - 0.5)
      return {x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a)}
    })
  }
}
// Hysteresis keeps the seam quiet when the pointer hovers on its boundary.
// Area and travel reject taps and lines doubled back on themselves.
export function trackClosure(m, q, scale) {
  const a = m.pts[0],
    b = m.pts.at(-1)
  m.travel = (m.travel || 0) + dist(b, q) * scale
  m.area = (m.area || 0) + ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) * scale * scale
  const d = dist(a, q) * scale
  m.approach = m.travel > 48 && Math.abs(m.area) > 230 && d < 30
  m.closed = m.approach && d < (m.closed ? 19 : 12)
}
export function fillable(m) {
  return !m.crop && !!(m.box || m.closed || (m.amount && m.form.type === 'oval'))
}
function washPath(ctx, m, amount) {
  if (!(amount > 0)) return
  ctx.save()
  ctx.globalAlpha *= 0.2 * clamp(amount)
  ctx.fillStyle = m.color
  // Start at the seam and let the tint spread across the closed path.
  // Thumbnails and output always use the settled, uniform colour.
  if (!m.box && amount < 1) {
    const a = m.pts[0]
    let r = 0
    for (const p of m.pts) r = Math.max(r, dist(a, p))
    if (r) {
      const tint = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, r * 1.5)
      tint.addColorStop(amount * 0.67, m.color)
      tint.addColorStop(Math.min(1, amount * 0.67 + 0.33), m.color + '00')
      ctx.fillStyle = tint
    }
  }
  ctx.fill()
  ctx.restore()
}
export function stroke(ctx, m, value = m.amount || 0, crop = +!!m.crop, seal = +!!m.closed, wash = +!!m.fill) {
  if (m.box) return frameDraw(ctx, m, crop, wash)
  const pts = m.pts,
    form = m.form
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.strokeStyle = ctx.fillStyle = m.color
  ctx.lineWidth = m.width
  if (form?.type === 'rect' && value > 0.01) {
    const k = clamp((value - 0.38) / 0.61)
    const b = form.box
    ctx.save()
    ctx.globalAlpha *= k
    ctx.beginPath()
    ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(m.width * 0.9, b.w / 2, b.h / 2))
    washPath(ctx, m, wash)
    ctx.stroke()
    ctx.restore()
    if (k === 1) return
    ctx.save()
    ctx.globalAlpha *= 1 - k
  }
  const sample = (i) => (value && form ? between(pts[i], form.pts[i], value) : pts[i])
  const a = sample(0)
  const pt = (i) => (i === pts.length - 1 && seal ? between(sample(i), a, seal) : sample(i))
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  if (pts.length === 1) ctx.lineTo(a.x + 0.001, a.y)
  for (let i = 1; i < pts.length; i++) {
    const b = pt(i),
      c = pt(Math.min(pts.length - 1, i + 1))
    ctx.quadraticCurveTo(b.x, b.y, (c.x + b.x) / 2, (c.y + b.y) / 2)
  }
  const join = Math.max(seal, form?.type === 'oval' ? value : 0)
  if (join >= 0.999) ctx.closePath()
  if (join > 0) washPath(ctx, m, wash * clamp((join - 0.28) / 0.72))
  if (form?.type === 'arrow' && value > 0) {
    const l = Math.min(form.chord * 0.38, m.width * 4.6) * value,
      b = pts.at(-1)
    for (const u of [-0.54, 0.54]) {
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(b.x - Math.cos(form.ang + u) * l, b.y - Math.sin(form.ang + u) * l)
    }
  }
  ctx.stroke()
  if (form?.type === 'rect' && value > 0.01) ctx.restore()
}
function frameDraw(ctx, m, amount, wash) {
  if (amount >= 1) return
  const {x, y, w, h} = m.box
  if (!w || !h) return
  ctx.save()
  ctx.globalAlpha *= 1 - clamp(amount)
  ctx.lineJoin = 'round'
  ctx.lineWidth = m.width
  ctx.strokeStyle = m.color
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, Math.min(m.width * 0.9, w / 2, h / 2))
  washPath(ctx, m, wash)
  ctx.stroke()
  ctx.restore()
}
// Hit-test the visible path, including the head of a snapped arrow. The
// extra diagonal point in a box is a placement hint, not part of its outline.
export function nearestInk(marks, point, scale, includeCrop = true) {
  let interior
  for (let n = marks.length - 1; n >= 0; n--) {
    const m = marks[n]
    if (!includeCrop && m.crop) continue
    const pts = m.amount ? m.form.pts : m.pts
    let best = ((m.crop ? 0 : m.width / 2) + 9 / scale) ** 2,
      anchor
    function segment(a, b) {
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1))
      const x = a.x + t * dx,
        y = a.y + t * dy
      const d = (point.x - x) ** 2 + (point.y - y) ** 2
      if (d <= best) {
        best = d
        anchor = {x, y}
      }
    }
    const count = m.box ? 5 : pts.length
    for (let i = 0; i < count; i++) segment(pts[i], i ? pts[i - 1] : pts[i])
    if (m.amount && m.form.type === 'arrow') {
      const tip = pts.at(-1),
        length = Math.min(m.form.chord * 0.38, m.width * 4.6)
      for (const a of [m.form.ang - 0.54, m.form.ang + 0.54])
        segment(tip, {x: tip.x - Math.cos(a) * length, y: tip.y - Math.sin(a) * length})
    }
    if (m.closed && !m.box) segment(pts.at(-1), pts[0])
    if (!anchor && !interior && m.fill && fillable(m)) {
      let winding = 0
      for (let i = 0, j = count - 1; i < count; j = i++) {
        const a = pts[j],
          b = pts[i]
        if (a.y > point.y !== b.y > point.y && point.x < a.x + ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y))
          winding += b.y > a.y ? 1 : -1
      }
      if (winding) interior = {m, anchor: point, interior: true}
    }
    if (anchor) return {m, anchor}
  }
  return interior
}

// Prefer a quiet patch of image, even when there are small labels next to the ink.
// Read only one small, downsampled neighborhood at the end of a stroke.
function contrastAt(a, base, view, scale) {
  const b = document.createElement('canvas')
  b.width = b.height = 64
  const ctx = b.getContext('2d')
  const sx = 1 / scale,
    sy = 1 / scale
  ctx.drawImage(base, (a.x - view.x - 64) * sx, (a.y - view.y - 64) * sy, 128 * sx, 128 * sy, 0, 0, 64, 64)
  let d
  try {
    d = ctx.getImageData(0, 0, 64, 64).data
  } catch {
    return () => 0
  }
  return (p) => {
    const x = 32 + Math.round((p.x - a.x) / 2),
      y = 32 + Math.round((p.y - a.y) / 2)
    let cost = 0
    for (let j = y - 7; j <= y + 7; j++)
      for (let k = x - 7; k <= x + 7; k++) {
        const i = 4 * (64 * j + k) + 1
        cost += Math.abs(d[i] - d[i + 4]) + Math.abs(d[i] - d[i + 256])
      }
    return Math.min(7, cost / 1300)
  }
}
export function handleSpot(base, marks, view, rect, screen, scale, hit, avoid) {
  const m = hit?.m || marks.at(-1)
  const pts = m.amount ? m.form.pts : m.pts
  const a = screen(hit?.anchor || pts.at(-1))
  if (a.x < rect.left || a.x > rect.right || a.y < rect.top || a.y > rect.bottom) return
  // Place the handle outside the stroke. Sample eight nearby directions.

  let min = Infinity,
    result
  const contrast = hit ? () => 0 : contrastAt(a, base, view, scale)
  for (let i = 0; i < 8; i++) {
    const theta = ((i + 1) * Math.PI) / 4,
      q = {x: a.x + 38 * Math.cos(theta), y: a.y + 38 * Math.sin(theta)}
    let score = i * 0.09 + contrast(q)
    if (q.x < rect.left + 18 || q.x > rect.right - 18 || q.y < rect.top + 18 || q.y > rect.bottom - 18) score += 1000
    if (avoid?.(q)) score += 500
    for (const mark of marks) {
      const ps = mark.amount ? mark.form.pts : mark.pts
      for (let j = 0; j < ps.length; j += Math.ceil(ps.length / 36)) {
        score += Math.max(0, 52 - dist(screen(ps[j]), q)) / 16
      }
    }
    if (score < min) {
      min = score
      result = q
    }
  }
  return {a, q: result, color: m.color, mark: m}
}
