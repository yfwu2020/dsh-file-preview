import {clamp, dist, between} from './mark-ink.js'

export const S = (x) => ({x, v: 0})
export function snap(a, v) {
  a.x = v
  a.v = 0
}

// Closed-form damped spring. A change of target preserves the current velocity.
export function springLoop(loop, signal) {
  const media = matchMedia('(prefers-reduced-motion:reduce)')
  let elapsed = 0,
    last = 0,
    frame = 0,
    active = false
  function tick(now) {
    active = false
    elapsed = clamp((now - last) / 1000, 0, 0.05)
    last = now
    loop(now)
    frame = active ? requestAnimationFrame(tick) : 0
  }
  function wake() {
    if (!frame && !signal.aborted) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), {once: true})
  function spring(a, target, w, z = 0.86) {
    if (media.matches || (Math.abs(a.x - target) < 0.0006 && Math.abs(a.v) < 0.005)) {
      snap(a, target)
      return target
    }
    const delta = a.x - target,
      v = a.v,
      k = w * z,
      h = w * Math.sqrt(1 - z * z),
      b = Math.exp(-elapsed * k),
      m = Math.cos(h * elapsed),
      n = Math.sin(h * elapsed) / h
    a.x = target + b * (delta * m + (v + k * delta) * n)
    a.v = b * (v * m - (k * v + w * w * delta) * n)
    active = true
    return a.x
  }
  return {
    wake,
    spring,
    media,
    again() {
      active = true
    }
  }
}

export function motion(f, loop, signal) {
  const clock = springLoop(loop, signal)
  function disk(x, y, r, col) {
    if (r < 0.08) return
    f.fillStyle = col
    f.beginPath()
    f.arc(x, y, r, 0, 2 * Math.PI)
    f.fill()
  }
  function shadow(alpha, blur, y) {
    f.shadowColor = 'rgba(13,25,41,' + alpha + ')'
    f.shadowBlur = blur
    f.shadowOffsetY = y
  }
  function thread(a, b, col, t) {
    const d = dist(a, b)
    if (d < 1) return
    f.save()
    f.translate(a.x, a.y)
    f.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    const r = Math.max(1.6, 4.2 - t * 3),
      v = 5 - t * 3,
      m = Math.min(13, d * 0.45),
      q = clamp(4 - d / 10, 0.55, 3)
    f.fillStyle = col
    f.beginPath()
    f.moveTo(0, -r)
    f.bezierCurveTo(m, 0, d * 0.38, -q, d * 0.55, -q)
    f.bezierCurveTo(d - m, -q, d - m, 0, d, -v)
    f.lineTo(d, v)
    f.bezierCurveTo(d - m, 0, d - m, q, d * 0.55, q)
    f.bezierCurveTo(d * 0.38, q, m, 0, 0, r)
    f.fill()
    f.restore()
  }
  function handle(a, r, col, magnify = 0, check = 0) {
    f.save()
    shadow(0.23, 8, 2)
    disk(a.x, a.y, r + 1.8, '#fff')
    shadow(0, 0, 0)
    disk(a.x, a.y, r, col)
    if (r > 6) {
      f.translate(a.x, a.y)
      f.scale(r / 14, r / 14)
      f.rotate(-0.45 * (1 - magnify) - 0.2 * check)
      f.lineWidth = 2.05
      f.lineJoin = f.lineCap = 'round'
      f.strokeStyle = col === '#ffffff' || col === '#ffda39' ? '#171d28' : '#fff'
      f.beginPath()
      if (check > 0.5) {
        f.moveTo(-5, 0)
        f.lineTo(-1.4, 3.6)
        f.lineTo(6, -4)
      } else {
        f.moveTo(-5, 0)
        f.lineTo(5, 0)
        f.moveTo(0, -5)
        f.lineTo(0, 5)
      }
      f.stroke()
    }
    f.restore()
  }
  function mini(h, p, amount, angle, ready = 0, alpha = 1) {
    if (amount < 0.025) return
    const w = Math.min(114, 86 / h.ratio) * amount,
      H = w * h.ratio
    f.save()
    f.globalAlpha = clamp(alpha)
    f.translate(p.x, p.y)
    f.rotate(angle)
    shadow(0.25, 14 * amount, 6 * amount)
    f.fillStyle = 'white'
    f.beginPath()
    f.roundRect(-w / 2 - 3, -H / 2 - 3, w + 6, H + 6, 10 * amount + 1)
    f.fill()
    shadow(0, 0, 0)
    f.save()
    f.beginPath()
    f.roundRect(-w / 2, -H / 2, w, H, 8 * amount)
    f.clip()
    f.drawImage(h.c, -w / 2, -H / 2, w, H)
    f.restore()
    if (ready > 0.04) handle({x: w / 2, y: H / 2}, 10.5 * ready, '#167652', 1, 1)
    f.restore()
  }
  function paintCorners(b, k, alpha) {
    const r = Math.min(14 * k, b.w * 0.29, b.h * 0.29)
    f.save()
    f.globalAlpha = clamp(alpha)
    f.lineJoin = 'round'
    f.lineCap = 'round'
    for (const i of [0, 1])
      for (const j of [0, 1]) {
        const x = b.x + b.w * i,
          y = b.y + b.h * j,
          dx = i ? -1 : 1,
          dy = j ? -1 : 1
        f.beginPath()
        f.moveTo(x + dx * r, y)
        f.lineTo(x + dx * 2, y)
        f.quadraticCurveTo(x, y, x, y + dy * 2)
        f.lineTo(x, y + dy * r)
        f.strokeStyle = '#17253a58'
        f.lineWidth = 4.8
        f.stroke()
        f.strokeStyle = 'white'
        f.lineWidth = 3
        f.stroke()
      }
    f.restore()
  }

  return {...clock, disk, shadow, thread, handle, mini, paintCorners}
}
