// Selections are stored in source pixels. The hover and attachment state
// below is local to one editor and never becomes part of the exported PNG.
export function cropRegion(mark) {
  if (!mark) return
  const {x, y, w, h} = mark.box
  return {x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h))}
}

export function cropAt(list, point, scale) {
  let hit,
    score = Infinity
  for (const mark of list) {
    const {x, y, w, h} = mark.box
    const edge = Math.min(point.x - x, point.y - y, x + w - point.x, y + h - point.y) * scale
    if (edge < -4) continue
    // A border wins over an interior. Prefer the smaller nested rectangle.
    const rank = edge <= 4 ? -5 + Math.abs(edge) : w * h
    if (rank <= score) {
      hit = mark
      score = rank
    }
  }
  return hit
}

export function cropSet() {
  const sent = new Map(),
    picked = new Set()
  let list = [],
    remaining = []
  // A moved frame or a changed annotation in the crop can be sent again.
  // The point arrays are immutable after release and shared by undo entries.
  const ids = new WeakMap()
  let next = 0
  function id(m) {
    const points = m.amount ? m.form.pts : m.pts
    if (!ids.has(points)) ids.set(points, ++next)
    return ids.get(points)
  }
  const versions = new Map()
  function sync(marks) {
    list = marks.filter((m) => m.crop)
    versions.clear()
    for (const mark of list) {
      const b = mark.box
      const ink = marks.filter((m) => !m.crop && intersects(m, b))
      versions.set(mark, JSON.stringify([cropRegion(mark), ...ink.map((m) => [id(m), m.color, m.width, m.fill])]))
    }
    remaining = list.filter((m) => !added(m))
    for (const key of picked) if (!remaining.some((m) => id(m) === key)) picked.delete(key)
  }
  const extents = new WeakMap()
  function intersects(m, b) {
    const points = m.amount ? m.form.pts : m.pts
    let r = extents.get(points)
    if (!r) {
      r = {l: Infinity, t: Infinity, r: -Infinity, b: -Infinity}
      for (const p of points) {
        r.l = Math.min(r.l, p.x)
        r.r = Math.max(r.r, p.x)
        r.t = Math.min(r.t, p.y)
        r.b = Math.max(r.b, p.y)
      }
      extents.set(points, r)
    }
    const d = m.width * (m.form?.type === 'arrow' ? 5 : 0.5)
    return r.r + d >= b.x && r.l - d <= b.x + b.w && r.b + d >= b.y && r.t - d <= b.y + b.h
  }
  function added(m) {
    return versions.has(m) && sent.get(id(m)) === versions.get(m)
  }
  function selected(m) {
    return picked.has(id(m))
  }
  return {
    sync,
    added,
    selected,
    get list() {
      return list
    },
    get pending() {
      return remaining
    },
    get batch() {
      return picked.size ? remaining.filter(selected) : remaining
    },
    get picking() {
      return picked.size > 0
    },
    toggle(m) {
      if (selected(m)) picked.delete(id(m))
      else picked.add(id(m))
    },
    accept(m) {
      sent.set(id(m), versions.get(m))
      picked.delete(id(m))
    }
  }
}
