import {clamp, dist, between} from './mark-ink.js'
import {S, snap} from './mark-motion.js'

// The handle and its thumbnail are ephemeral. A drag only asks for a
// draft attachment on release, and only an accepted attachment flies out.
export function pullHandle({fx, f, coarse, signal, thumb, handleSpot, add}) {
  const {wake, spring, thread, handle, mini, media, disk, again} = fx
  let pull,
    travel,
    pendingFlight,
    displayed,
    previous,
    hovered = false,
    timer,
    rest = false
  const ax = S(0),
    ay = S(0),
    qx = S(0),
    qy = S(0),
    grow = S(0),
    hot = S(0),
    prox = S(0),
    hx = S(0),
    hy = S(0),
    px = S(0),
    py = S(0),
    size = S(0),
    lean = S(0),
    ok = S(0)
  function reset(fresh = false) {
    displayed = previous = null
    if (fresh) snap(grow, 0)
    snap(hot, 0)
    snap(prox, 0)
    rest = false
    clearTimeout(timer)
    timer = setTimeout(() => {
      rest = true
      wake()
    }, 1650)
    wake()
  }
  signal.addEventListener('abort', () => clearTimeout(timer), {once: true})
  function startPull(p, h) {
    const at = displayed.target
    pull = {
      ...thumb(h.mark),
      mark: h.mark,
      checked: h.checked,
      a: h.a,
      q: h.q,
      start: p,
      p: at,
      amount: 0,
      travel: 0,
      armed: false,
      color: h.color
    }
    snap(px, at.x)
    snap(py, at.y)
    snap(lean, 0)
    snap(ok, 0)
    snap(size, 0)
    wake()
  }
  function dragPull(p) {
    const h = pull
    const dx = p.x - h.start.x,
      dy = p.y - h.start.y,
      d = Math.hypot(dx, dy)
    h.travel = Math.max(h.travel, d)
    h.p = p
    h.amount = clamp(d / 60)
    const armed = d > (h.armed ? 43 : 62)
    if (h.armed !== armed) {
      h.armed = armed
      size.v += armed ? 3 : -1.5
    }
    wake()
  }
  function release(now, cancel = false) {
    const h = pull
    if (!h) return
    const commit = !cancel && (h.armed || h.travel < 4)
    pull = null
    if (commit) {
      pendingFlight = {...h, from: {x: px.x, y: py.x}, s: size.x, tilt: lean.x}
      add(h.mark)
    } else {
      travel = h
      travel.t = now
      wake()
    }
  }

  function fly(parent, editor, origin) {
    if (media.matches || !Element.prototype.animate) return
    const r = editor.getBoundingClientRect(),
      h = pendingFlight || thumb()
    const from = h.from || handleSpot()?.q || {x: origin.width / 2, y: origin.height / 2}
    const to =
      parent === document.body
        ? {x: r.left + r.width * 0.5, y: r.top + r.height * 0.5}
        : {x: innerWidth / 2, y: innerHeight - 38}
    const x = origin.left + from.x,
      y = origin.top + from.y
    const c = h.c,
      w = Math.min(114, 86 / h.ratio)
    c.style.cssText =
      'position:fixed;z-index:2147483647;pointer-events:none;box-sizing:content-box;background:white;box-shadow:0 5px 18px #12162036;border:3px solid white;border-radius:11px;left:' +
      x +
      'px;top:' +
      y +
      'px;width:' +
      w +
      'px;height:' +
      w * h.ratio +
      'px'
    parent.append(c)
    const frames = Array.from({length: 25}, (_, i) => {
      const t = i / 24,
        a = t * t * (3 - 2 * t),
        pop = 1 - (1 - clamp(t * 5.2)) ** 3
      const dx = (to.x - x) * a,
        dy = (to.y - y) * a - Math.min(72, Math.hypot(to.x - x, to.y - y) * 0.18) * 4 * a * (1 - a)
      const tilt = (h.tilt || 0) * (1 - a) + Math.sign(to.x - x) * 0.11 * Math.sin(2 * Math.PI * a)
      const k = ((h.s || 0) * (1 - pop) + pop) * (1 - 0.77 * a)
      return {
        transform: 'translate(-50%,-50%) translate(' + dx + 'px,' + dy + 'px) rotate(' + tilt + 'rad) scale(' + k + ')',
        opacity: clamp((1 - t) * 9)
      }
    })
    const flight = c.animate(frames, {duration: 440, fill: 'both'})
    flight.onfinish = flight.oncancel = () => c.remove()
  }
  function dotAt(h, mouse) {
    const near = dist(mouse, h.q),
      local = dist(mouse, h.a)
    const open = h.docked || !rest || Math.min(near, local) < 78 || coarse
    const follow = spring(prox, open ? 1 : 0, open ? 24 : 17, open ? 0.77 : 0.91)
    const spot = between(h.a, h.q, follow)
    const gap = dist(mouse, spot)
    const power = clamp((49 - gap) / 32)
    const strength = spring(hot, power, 27, 0.8)
    const x = spring(hx, clamp((mouse.x - spot.x) * power * 0.35, -7, 7), 34, 0.78)
    const y = spring(hy, clamp((mouse.y - spot.y) * power * 0.35, -7, 7), 34, 0.78)
    const target = {x: spot.x + x, y: spot.y + y}
    hovered = dist(mouse, target) < (coarse ? 25 : 18) && follow > 0.45
    if (follow > 0.025 && !h.docked) {
      f.save()
      f.globalAlpha = clamp(0.9 - 0.68 * follow)
      thread(h.a, target, h.color, 0)
      f.restore()
    }
    const r = (2.5 + 10.8 * follow + 2.8 * strength) * grow.x
    f.save()
    f.globalAlpha = clamp(2 * follow) * clamp(grow.x)
    handle(target, r, h.color, follow, h.checked ? 1 : 0)
    f.restore()
    if (follow > 0.35 && grow.x > 0.35) displayed = {h, target}
  }
  function pullFrame(h) {
    const k = h.amount,
      t = spring(size, k, 29, 0.81),
      v = spring(ok, h.armed ? 1 : 0, 34, 0.7)
    const p = {x: spring(px, h.p.x, 48, 0.88), y: spring(py, h.p.y, 48, 0.88)}
    const angle = spring(lean, clamp(px.v * 0.00026 + (h.p.x - h.start.x) * 0.00065, -0.18, 0.18), 25, 0.81)
    if (v < 1) {
      f.save()
      f.globalAlpha = clamp(1 - v)
      thread(h.a, p, h.color, k)
      f.beginPath()
      f.strokeStyle = h.color
      f.lineWidth = 2.5
      f.lineCap = 'round'
      f.arc(h.a.x, h.a.y, 9, -Math.PI * 0.5, k * Math.PI * 2 - Math.PI * 0.5)
      f.stroke()
      f.restore()
    }
    disk(h.a.x, h.a.y, 3 + 3 * (1 - v) * k, h.color)
    if (t < 0.42) handle(p, 15 * clamp(1 - 2.35 * t), h.color, 1, Number(!!h.checked))
    mini(h, p, t, angle, v)
  }
  function flight(now) {
    const h = travel
    const t = media.matches ? 1 : clamp((now - h.t) / 235),
      a = 1 - (1 - t) ** 3
    if (!h.from) {
      h.from = {x: px.x, y: py.x}
      h.s = size.x
      h.tilt = lean.x
    }
    const p = between(h.from, h.q, a)
    f.save()
    f.globalAlpha = 1 - 0.82 * a
    thread(h.a, p, h.color, 0)
    f.restore()
    mini(h, p, h.s * (1 - a), h.tilt * (1 - a))
    handle(p, 14 * a, h.color, 1, Number(!!h.checked))
    if (t >= 1) {
      travel = null
      reset()
      displayed = {h, target: h.q}
      snap(prox, 1)
      snap(grow, 1)
      snap(hot, 0)
    }
    again()
  }
  function hit(p) {
    if (displayed && dist(p, displayed.target) < (coarse ? 26 : 20)) return displayed.h
  }

  function draw(mouse, available, now) {
    hovered = false
    displayed = null
    if (pull) return pullFrame(pull)
    if (travel) return flight(now)
    if (pendingFlight) {
      const h = pendingFlight
      if (h.s > 0.1) mini(h, h.from, h.s, h.tilt, 1)
      else handle(h.from, 14, h.color, 1, Number(!!h.checked))
      return
    }
    const h = available && handleSpot()
    if (!h) return
    // Ease along a path. Re-emerge locally on a different mark rather than
    // dragging a thread across unrelated content.
    if (previous !== h.mark || Math.hypot(ax.x - h.a.x, ay.x - h.a.y) > 96) {
      if (previous) {
        snap(grow, 0)
        snap(prox, 0)
        snap(hot, 0)
      }
      snap(ax, h.a.x)
      snap(ay, h.a.y)
      snap(qx, h.q.x)
      snap(qy, h.q.y)
      previous = h.mark
    }
    spring(grow, 1, 27, 0.75)
    const a = {x: spring(ax, h.a.x, 48), y: spring(ay, h.a.y, 48)}
    const q = {x: spring(qx, h.q.x, 38), y: spring(qy, h.q.y, 38)}
    dotAt({...h, a, q}, mouse)
  }
  return {
    reset,
    draw,
    hit,
    startPull,
    dragPull,
    release,
    fly,
    get busy() {
      return !!(pull || travel)
    },
    get dragging() {
      return !!pull
    },
    get hovered() {
      return hovered
    },
    resetFlight() {
      pendingFlight = null
    }
  }
}
