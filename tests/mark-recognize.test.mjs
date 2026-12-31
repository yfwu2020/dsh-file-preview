import {test} from 'node:test'
import assert from 'node:assert/strict'
import {infer, stroke, fillable, nearestInk} from '../src/mark-ink.js'
import {adjustInk, markBounds} from '../src/mark-edit.js'
import {contour, correction} from '../src/mark-recognize.js'
import {cropSet} from '../src/mark-crops.js'

function regular(n, step = 1) {
  return Array.from({length: n}, (_, i) => {
    const a = (2 * Math.PI * i * step) / n - 0.83,
      r = n === 10 && i % 2 ? 43 : 108
    return [r * Math.cos(a), r * Math.sin(a)]
  })
}

// Start partway along a side and vary the sampling density on each edge.
function draw(vertices, scale = 1) {
  const points = []
  for (let i = 0; i < vertices.length; i++) {
    const [x, y] = vertices[i],
      [u, v] = vertices[(i + 1) % vertices.length]
    const count = i % 2 ? 13 : 24
    for (let j = 0; j < count; j++) {
      const t = j / count
      points.push({
        x: (160 + x + (u - x) * t + Math.sin(j) * 1.7) / scale,
        y: (160 + y + (v - y) * t + Math.cos(j) * 1.9) / scale
      })
    }
  }
  return points.slice(10).concat(points.slice(0, 10))
}
const triangle = [
  [-99, 68],
  [8, -115],
  [110, 53]
]
const trapezoid = [
  [-65, -73],
  [70, -74],
  [100, 64],
  [-100, 69]
]
for (const [title, vertices, type] of [
  ['triangle', triangle, 'polygon'],
  ['trapezoid', trapezoid, 'polygon'],
  ['pentagon', regular(5), 'polygon'],
  ['hexagon', regular(6), 'polygon'],
  ['star outline', regular(10), 'star'],
  ['crossed star', regular(5, 2), 'star']
]) {
  test('recognizes a hand-drawn ' + title + ' independent of zoom and direction', () => {
    for (const scale of [0.2, 1, 3]) {
      const points = draw(vertices, scale)
      if (scale === 3) points.reverse()
      const raw = structuredClone(points),
        form = infer(points, scale)
      assert.equal(form.type, type)
      assert.equal(form.pts.length, vertices.length + 1)
      assert.deepEqual(form.pts[0], form.pts.at(-1))
      assert.deepEqual(points, raw)
      const mark = {pts: points, amount: 1, form, width: 4, fill: true}
      assert.ok(fillable(mark))
      const [a, b] = form.pts
      assert.equal(nearestInk([mark], {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, scale)?.m, mark)
    }
  })
}
test('rotated ellipse remains round along the contour, not a polygon', () => {
  const points = Array.from({length: 110}, (_, i) => {
    const t = (i * Math.PI) / 55,
      x = 130 * Math.cos(t),
      y = 58 * Math.sin(t)
    return {x: 0.8 * x - 0.6 * y + Math.sin(17 * t), y: 0.6 * x + 0.8 * y + Math.cos(15 * t)}
  })
  assert.equal(infer(points, 1).type, 'oval')
})
test('correction preserves the contour phase and exports vertices even mid-animation', () => {
  const pts = draw(triangle),
    form = infer(pts, 1),
    mark = {pts, form, amount: 1, width: 4, fill: true}
  assert.equal(correction(0), 0)
  assert.ok(correction(80) > 0.7 && correction(80) < 1)
  assert.ok(correction(170) > 1)
  assert.equal(correction(265), 1)
  const partial = contour(pts, form, 0.5)
  assert.ok(Math.hypot(partial[0].x - pts[0].x, partial[0].y - pts[0].y) < 5)
  const lines = []
  const ctx = new Proxy({globalAlpha: 1, lineTo: (x, y) => lines.push({x, y})}, {get: (o, k) => o[k] ?? (() => {})})
  stroke(ctx, mark, 1 - correction(170))
  lines.length = 0
  stroke(ctx, mark)
  assert.deepEqual(lines, form.pts.slice(1))
  const next = {x: 304, y: 355}
  assert.deepEqual(contour([...pts, next], form, 0.7).at(-1), next)
})
test('adjusting a fitted mark keeps both versions editable and revises its screenshot', () => {
  const pts = draw(trapezoid),
    form = infer(pts, 1),
    mark = {pts, form, amount: 1, width: 4}
  const edited = {...mark},
    bounds = markBounds(mark)
  adjustInk(edited, mark, bounds, {...bounds, x: bounds.x + 15, h: bounds.h * 1.2})
  assert.equal(edited.pts[0].x, mark.pts[0].x + 15)
  assert.ok(Math.abs(edited.form.pts[0].x - mark.form.pts[0].x - 15) < 1e-6)
  const crop = {pts: [], box: {x: 0, y: 0, w: 500, h: 500}, crop: true}
  const state = cropSet()
  state.sync([crop, edited])
  state.accept(crop)
  state.sync([crop, {...edited, amount: 0}])
  assert.deepEqual(state.pending, [crop])
  state.sync([crop, edited])
  assert.deepEqual(state.pending, [])
})
