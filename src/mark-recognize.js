// Only square up a near-rectangle. Trapezoids, diamonds and perspective
// quadrilaterals keep their independently fitted edges.
function rectangle(v) {
  const turns = v.map((p, i) => turn(v.at(i - 1), p, v[(i + 1) % 4]))
  const sign = Math.sign(turns[0])
  if (turns.some((t) => Math.abs(t * sign - Math.PI / 2) > 0.17)) return v
  const widths = v.map((p, i) => dist(p, v[(i + 1) % 4]))
  if ([0, 1].some((i) => Math.abs(widths[i] - widths[i + 2]) > 0.13 * Math.max(widths[i], widths[i + 2]))) return v
  const axes = v.map(([x, y], i) => Math.atan2(v[(i + 1) % 4][1] - y, v[(i + 1) % 4][0] - x) - (i * sign * Math.PI) / 2)
  let a = Math.atan2(
    axes.reduce((s, t) => s + Math.sin(t), 0),
    axes.reduce((s, t) => s + Math.cos(t), 0)
  )
  const axis = (Math.round(a / (Math.PI / 2)) * Math.PI) / 2
  if (Math.abs(a - axis) < 0.06) a = axis
  const c = Math.cos(a),
    s = Math.sin(a),
    x = v.reduce((t, p) => t + p[0], 0) / 4,
    y = v.reduce((t, p) => t + p[1], 0) / 4
  let w = (widths[0] + widths[2]) / 4,
    h = (widths[1] + widths[3]) / 4
  if (Math.abs(w - h) < 0.06 * Math.max(w, h)) w = h = (w + h) * 0.5
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h]
  ].map(([u, t]) => [x + u * c - sign * t * s, y + u * s + sign * t * c])
}
// Work in screen coordinates. Sampling by distance makes the fit independent of drawing speed.
const clamp = (v) => Math.max(0, Math.min(1, v)),
  lerp = (a, b, t) => a + (b - a) * t
const TAU = 2 * Math.PI,
  dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
  mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
function sample(points, n, loop = false) {
  const p = loop ? points.concat([points[0]]) : points,
    L = [0]
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + dist(p[i - 1], p[i]))
  let j = 1
  return Array.from({length: n}, (_, i) => {
    const x = (L.at(-1) * i) / (loop ? n : n - 1)
    while (j < L.length - 1 && L[j] < x) j++
    return mix(p[j - 1], p[j], clamp((x - L[j - 1]) / (L[j] - L[j - 1] || 1)))
  })
}
function bounds(p) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity,
    l = 0
  for (let i = 0; i < p.length; i++) {
    const [u, v] = p[i]
    x = Math.min(x, u)
    y = Math.min(y, v)
    r = Math.max(r, u)
    b = Math.max(b, v)
    if (i) l += dist(p[i], p[i - 1])
  }
  return {x: (x + r) / 2, y: (y + b) / 2, w: r - x, h: b - y, d: Math.hypot(r - x, b - y), l}
}
function segmentDistance(p, a, b) {
  const x = b[0] - a[0],
    y = b[1] - a[1]
  return dist(p, mix(a, b, clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1))))
}
function turn(a, b, c) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    u = c[0] - b[0],
    v = c[1] - b[1]
  return Math.atan2(x * v - y * u, x * u + y * v)
}
function soften(p, k) {
  const n = p.length
  return p.map((v, i) => {
    const q = [0, 0]
    for (let j = -k; j <= k; j++) {
      const f = (k + 1 - Math.abs(j)) / (k + 1) ** 2,
        a = p[(i + j + n) % n]
      q[0] += a[0] * f
      q[1] += a[1] * f
    }
    return q
  })
}
// Find corners around a ring, including when a stroke begins in the middle of an edge.
function corners(p, d) {
  const n = p.length,
    at = (i) => p[(i + n) % n]
  const far = (i) => p.reduce((best, v, j) => (dist(v, p[i]) > dist(p[best], p[i]) ? j : best), 0)
  const a = far(0),
    b = far(a),
    out = []
  function split(i, j) {
    let k = -1,
      error = 0.034 * d
    for (let m = i + 1; m < j; m++) {
      const e = segmentDistance(at(m), at(i), at(j))
      if (e > error) {
        k = m
        error = e
      }
    }
    if (k < 0) out.push(i % n)
    else {
      split(i, k)
      split(k, j)
    }
  }
  split(a, b + (a > b ? n : 0))
  split(b, a + (b > a ? n : 0))
  const angle = (i) => Math.abs(turn(at(i - 6), at(i), at(i + 6)))
  let ids = out.sort((a, b) => a - b)
  // Ignore tiny notches and remove redundant points on a bowed edge.
  while (ids.length > 3) {
    let best = -1,
      score = 1
    for (let i = 0; i < ids.length; i++) {
      const v = at(ids[i]),
        prev = at(ids.at(i - 1)),
        next = at(ids[(i + 1) % ids.length])
      const s = Math.min(
        Math.abs(turn(prev, v, next)) / 0.61,
        Math.min(dist(v, prev), dist(v, next)) / (d * (ids.length <= 6 ? 0.138 : 0.09)),
        segmentDistance(v, prev, next) / (d * 0.043)
      )
      if (s < score) {
        best = i
        score = s
      }
    }
    if (best < 0) break
    const j = (best + 1) % ids.length,
      k = (best - 1 + ids.length) % ids.length
    const neighbor = dist(at(ids[j]), at(ids[best])) < dist(at(ids[k]), at(ids[best])) ? j : k
    if (dist(at(ids[neighbor]), at(ids[best])) < 0.15 * d && angle(ids[best]) > 0.49) {
      const delta = ((ids[best] - ids[neighbor] + 1.5 * n) % n) - n / 2
      ids[neighbor] = (ids[neighbor] + Math.round(delta * 0.5) + n) % n
    }
    ids.splice(best, 1)
  }
  return ids
    .map((i) => {
      let j = i
      for (let m = i - 3; m <= i + 3; m++) if (angle(m) > angle(j)) j = m
      return (j + n) % n
    })
    .sort((a, b) => a - b)
}
// Total least squares for each side. Intersecting adjacent lines recovers rounded corners.
function polygonFit(p, ids, d) {
  const n = p.length,
    m = ids.length
  const lines = ids.map((start, i) => {
    const count = (ids[(i + 1) % m] - start + n) % n,
      skip = Math.floor(count * 0.13)
    const edge = Array.from({length: count - 2 * skip + 1}, (_, j) => p[(start + j + skip) % n])
    const x = edge.reduce((s, v) => s + v[0], 0) / edge.length,
      y = edge.reduce((s, v) => s + v[1], 0) / edge.length
    let xx = 0,
      xy = 0
    for (let [a, b] of edge) {
      a -= x
      b -= y
      xx += a * a - b * b
      xy += 2 * a * b
    }
    const theta = Math.atan2(xy, xx) / 2
    return {x, y, u: Math.cos(theta), v: Math.sin(theta)}
  })
  const vertices = lines.map((b, i) => {
    const a = lines.at(i - 1),
      det = a.u * b.v - a.v * b.u
    const t = ((a.x - b.x) * a.v - (a.y - b.y) * a.u) / det
    const v = [b.x + t * b.u, b.y + t * b.v]
    return Math.abs(det) > 0.17 && dist(v, p[ids[i]]) < 0.088 * d ? v : p[ids[i]]
  })
  let sum = 0,
    max = 0
  for (let i = 0; i < m; i++) {
    let j = ids[i],
      k = (i + 1) % m
    while (j !== ids[k]) {
      const e = segmentDistance(p[j], vertices[i], vertices[k]) / d
      sum += e * e
      max = Math.max(max, e)
      j = (j + 1) % n
    }
  }
  return {vertices, err: Math.sqrt(sum / n), max}
}
function ellipseFit(p, box) {
  const {x, y} = box
  let xx = 0,
    xy = 0,
    area = 0
  for (let i = 0; i < p.length; i++) {
    const [a, b] = p[i],
      [u, v] = p.at(i - 1)
    xx += (a - x) ** 2 - (b - y) ** 2
    xy += 2 * (a - x) * (b - y)
    area += u * b - v * a
  }
  const angle = Math.atan2(xy, xx) * 0.5,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const rot = p.map(([a, b]) => [(a - x) * c + (b - y) * s, (b - y) * c - (a - x) * s])
  const r = bounds(rot)
  let a = r.w * 0.5,
    b = r.h * 0.5
  if (Math.min(a, b) < box.d * 0.065) return null
  const radii = rot.map(([u, v]) => Math.hypot((u - r.x) / a, (v - r.y) / b))
  const scale = radii.reduce((s, z) => s + z, 0) / radii.length
  const err = Math.sqrt(radii.reduce((t, z) => t + (z / scale - 1) ** 2, 0) / p.length)
  if (err > 0.083 || Math.abs(area) / (2 * Math.PI * a * b) < 0.71) return null
  const round = Math.abs(a - b) < Math.max(a, b) * 0.108
  if (round) a = b = (a + b) * 0.5
  const pts = Array.from({length: 160}, (_, i) => {
    const t = ((TAU * i) / 160) * Math.sign(area),
      u = r.x + scale * a * Math.cos(t),
      v = r.y + scale * b * Math.sin(t)
    return [x + u * c - v * s, y + u * s + v * c]
  })
  return {pts, type: 'oval', err}
}
// A pentagram can be drawn as five crossing lines or as a ten-corner outline.
function fitStar(v) {
  const n = v.length
  if (n !== 10 && n !== 5) return
  const x = v.reduce((s, a) => s + a[0], 0) / n,
    y = v.reduce((s, a) => s + a[1], 0) / n
  const r = v.map((a) => dist(a, [x, y])),
    outline = n === 10
  const avg = (k) => r.reduce((s, a, i) => s + (i % 2 === k ? a : 0), 0) / 5
  const odd = outline && avg(1) > avg(0) ? 1 : 0
  const outer = outline ? avg(odd) : r.reduce((s, a) => s + a, 0) / 5,
    inner = outline ? avg(1 - odd) : 0
  if (outline && (inner > outer * 0.71 || inner < outer * 0.16)) return
  const angles = v.map(([a, b]) => Math.atan2(b - y, a - x))
  let best = null
  for (let s of [-1, 1]) {
    const step = (s * TAU * (outline ? 1 : 2)) / n
    const t = angles.map((a, i) => a - step * i)
    const phase = Math.atan2(
      t.reduce((v, a) => v + Math.sin(a), 0),
      t.reduce((v, a) => v + Math.cos(a), 0)
    )
    const pts = v.map((_, i) => {
      const z = phase + i * step,
        radius = outline && i % 2 !== odd ? lerp(inner, outer * 0.41, 0.55) : outer
      return [x + Math.cos(z) * radius, y + Math.sin(z) * radius]
    })
    const e = Math.sqrt(v.reduce((s, a, i) => s + dist(a, pts[i]) ** 2, 0) / n) / outer
    if (e < (outline ? 0.26 : 0.34) && (!best || e < best.e)) best = {type: 'star', pts, e}
  }
  return best
}
function recognize(raw) {
  const b = bounds(raw),
    {d, l} = b,
    gap = dist(raw[0], raw.at(-1))
  if (d < 19 || l < 24 || l > 6 * d) return null
  if (gap > Math.min(0.205 * d, 0.093 * l) || l < d * 1.88) return null
  const ring = sample(raw, 180, true),
    p = soften(ring, 2)
  const ids = corners(p, d),
    n = ids.length
  const ellipse = ellipseFit(p, bounds(p))
  if (n >= 3 && n <= 11) {
    const {vertices: v, err, max} = polygonFit(p, ids, d)
    const star = fitStar(v)
    if (star && err < 0.042) return star
    const angles = ids.map((i) => Math.abs(turn(p[(i + 174) % 180], p[i], p[(i + 6) % 180])))
    const sharp = angles.filter((a) => a > 0.55).length
    const angular = angles.reduce((a, b) => a + b, 0) / TAU
    if (
      n <= 9 &&
      err < (n <= 4 ? 0.035 : 0.029) &&
      max < 0.098 &&
      sharp >= Math.ceil(n * 0.59) &&
      angular > 0.58 &&
      (!ellipse || err < 0.255 * ellipse.err || angular > 0.75)
    ) {
      return {pts: n === 4 ? rectangle(v) : v, type: 'polygon'}
    }
  }
  if (ellipse) return ellipse
  return {type: 'curve', pts: soften(p, 5)}
}

// Keep exact vertices for hit testing, editing and export. Only the short
// transition uses evenly spaced samples, independent of input event density.
export function closedShape(points, scale) {
  if (points.length < 4) return
  const raw = points.map((p) => [p.x * scale, p.y * scale])
  const fit = recognize(raw)
  if (!fit) return
  const pts = fit.pts.map(([x, y]) => ({x: x / scale, y: y / scale}))
  const form = {type: fit.type, closed: true, pts, count: points.length}
  // An axis-aligned rectangle retains the frame / screenshot controls.
  if (
    fit.type === 'polygon' &&
    pts.length === 4 &&
    pts.every((p, i) => {
      const q = pts[(i + 1) % 4]
      return Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) < 1e-6
    })
  ) {
    const {x, y, w, h} = bounds(fit.pts)
    const exact = points.length === 5 && points.slice(1).every((p, i) => p.x === points[i].x || p.y === points[i].y)
    const box = exact ? bounds(raw) : {x, y, w, h}
    form.type = 'rect'
    form.box = {x: (box.x - box.w / 2) / scale, y: (box.y - box.h / 2) / scale, w: box.w / scale, h: box.h / scale}
  }
  pts.push(pts[0])
  return form
}

const transitions = new WeakMap()
export function contour(points, form, value) {
  if (value === 1) return form.pts
  let pair = transitions.get(form)
  if (!pair) {
    const n = 192
    const raw = points.slice(0, form.count).map((p) => [p.x, p.y])
    const target = sample(
      form.pts.map((p) => [p.x, p.y]),
      n,
      true
    )
    const base = sample(raw, n, true)
    // Align the drawing phase even if the user started mid-edge.
    let best = Infinity,
      offset = 0
    for (let i = 0; i < n; i++) {
      let loss = 0
      for (let j = 0; j < n; j += 6) loss += dist(base[j], target[(i + j) % n]) ** 2
      if (loss < best) {
        best = loss
        offset = i
      }
    }
    pair = {before: sample(raw, n + 1), after: Array.from({length: n + 1}, (_, i) => target[(i + offset) % n])}
    transitions.set(form, pair)
  }
  const pts = pair.before.map((p, i) => {
    const q = pair.after[i]
    return {x: lerp(p[0], q[0], value), y: lerp(p[1], q[1], value)}
  })
  for (let i = form.count; i < points.length; i++) pts.push(points[i])
  return pts
}

// Same damped response as the approved prototype. The clock continues
// through pointer-up and stops exactly on the fitted vertices.
export function correction(t) {
  if (t >= 265) return 1
  const x = Math.max(0, t) / 265
  return 1 - Math.exp(-6.1 * x) * (Math.cos(5 * x) + 1.22 * Math.sin(5 * x))
}
