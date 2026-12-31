// Convex liquid caps in a common height field. A soft maximum creates a
// thinning bridge as two drops part. Lighting follows the surface normal.
const TAU = 2 * Math.PI,
  {sin, cos, sqrt, abs, max, min, PI} = Math
const clamp = (x) => max(0, min(1, x)),
  mix = (x, y, t) => x + (y - x) * t,
  ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
const bell = (t) => Math.exp(-t * t),
  ramp = (x, a, b) => ease((x - a) / (b - a))
const smooth = (t, s = 1) => 1 - Math.exp(-6.6 * t) * (cos(s * 10 * t) + 0.62 * sin(s * 10 * t))
// Keep the tip in CSS pixels, just like the default 4px pen in the editor.

let cached
export function liquidEngine({color, width}) {
  if (cached?.color !== color || cached.width !== width) cached = createLiquid({color, width})
  return cached
}
function createLiquid(brush) {
  const rgb = Number.parseInt(brush.color.slice(1), 16)
  const red = rgb >> 16,
    green = (rgb >> 8) & 255,
    blue = rgb & 255
  const original = brush.color === '#fa432c'
  const tone = (v, light, ring) => mix(min(255, max(0, v + (light - 0.43) * 27)), v, ring)
  const floorAlpha = 0.24,
    erode = true
  const dotRadius = Math.max(2, brush.width * 0.55)
  const restRadius = (dotRadius * 7.8) / 50
  function paintNib(canvas, border, scale = 1, drawing = false) {
    const g = canvas.getContext('2d'),
      ratio = canvas.width / 50
    const shadowScale = canvas.classList.contains('tiny') ? 1 : ratio / Math.min(2, devicePixelRatio || 1)
    function disk(radius, color) {
      g.fillStyle = color
      g.beginPath()
      g.arc(25, 25, radius, 0, TAU)
      g.fill()
    }
    g.save()
    g.scale(ratio, ratio)
    if (drawing) disk(Math.max(1.8, brush.width * 0.5), brush.color)
    else {
      g.shadowColor = 'rgba(13,25,41,' + 0.19 * border + ')'
      g.shadowBlur = 4 * shadowScale
      g.shadowOffsetY = shadowScale
      if (border > 0) disk((dotRadius + 1.55 * border) * scale, '#fff')
      g.shadowColor = 'transparent'
      disk(dotRadius * scale, brush.color)
    }
    g.restore()
  }
  // Each parcel retains its own position in the parent drop, release depth,
  // drift and travel distance for the entire cycle, including condensation.
  const breathMS = 3500
  const vapour = (() => {
    let seed = 893184
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    const table = new Float32Array(256 * 256)
    for (let i = 0; i < table.length; i++) table[i] = random() * 2 - 1
    function field(x, y) {
      const i = Math.floor(x),
        j = Math.floor(y)
      let a = x - i,
        b = y - j
      a *= a * (3 - 2 * a)
      b *= b * (3 - 2 * b)
      const left = i & 255,
        right = (i + 1) & 255,
        up = (j & 255) * 256,
        down = ((j + 1) & 255) * 256
      return mix(mix(table[up + left], table[up + right], a), mix(table[down + left], table[down + right], a), b)
    }
    const count = 7200,
      N = 160,
      Q = N / 7.8
    const grains = new Float32Array(count * 8)
    for (let i = 0; i < grains.length; i += 8) {
      const a = TAU * random(),
        d = sqrt(random())
      grains[i] = cos(a) * d
      grains[i + 1] = sin(a) * d
      grains[i + 2] = d
      grains[i + 3] = random()
      grains[i + 4] = random()
      grains[i + 5] = random() - 0.5
      grains[i + 6] = random() - 0.5
      grains[i + 7] = random()
    }
    const c = document.createElement('canvas')
    c.width = c.height = N
    const g = c.getContext('2d'),
      pixels = g.createImageData(N, N)
    const grid = new Float32Array(N * N),
      mid = new Float32Array(N * N),
      wide = new Float32Array(N * N),
      work = new Float32Array(N * N)
    const beads = new Float32Array(4 * 200)
    function blur(a, b, span) {
      const weight = 1 / (span * 2 + 1)
      for (let j = 0; j < N; j++) {
        let sum = 0
        for (let i = -span, p = j * N; i < N; i++, p++) {
          if (i + span < N) sum += a[p]
          if (i > span) sum -= a[p - span * 2 - 1]
          if (i >= 0) work[p - span] = sum * weight
        }
      }
      for (let i = 0; i < N; i++) {
        let sum = 0
        for (let j = -span, p = i; j < N; j++, p += N) {
          if (j + span < N) sum += work[p]
          if (j > span) sum -= work[p - N * (span * 2 + 1)]
          if (j >= 0) b[p - N * span] = sum * weight
        }
      }
    }
    function paint(ctx, n, parts) {
      const f = parts.airFog ?? parts.fog,
        t = parts.wind,
        k = parts.kind,
        reach = parts.reach
      grid.fill(0)
      const sources = (parts.airSources || parts).map(([x, y, r, s = 1, a = 0]) => {
        const u = cos(a),
          v = sin(a)
        return [x, y, u * s * r, (-v * r) / s, v * s * r, u * r, r]
      })
      let written = 0
      const magnify = ctx.canvas.classList.contains('tiny') ? 1.16 : 1
      const drift = t * 0.4 + 5.17 * k
      const cycle = parts.release === undefined,
        style = parts.style,
        twins = style === 1
      const incline = 0.26 + 0.44 * sin(0.79 * t)
      const ux = cos(incline),
        uy = sin(incline)
      for (let i = 0; i < grains.length; i += 8) {
        const d = grains[i + 2],
          bias = grains[i + 3],
          phase = grains[i + 4]
        const wake = (1 - d) * 0.61 + 0.16 * bias
        const w = ramp(f, wake, wake + 0.29)
        if (!w) continue
        let j = 0
        if (k === 1) j = grains[i + 7] < 0.34 ? 1 : 0
        else if (k === 2 && grains[i + 7] > 0.68) j = 1 + ((i / 8) % 5)
        else if (k === 0 && grains[i + 7] > 0.72) j = 1 + ((i / 8) % 3)
        const s = sources[j],
          ax = grains[i],
          ay = grains[i + 1]
        const ox = s[0] + ax * s[2] + ay * s[3],
          oy = s[1] + ax * s[4] + ay * s[5]
        // A detached parcel retains its velocity, with drag but no restoring force.
        // The exposed rim escapes earlier; the denser centre trails behind it.
        const free = cycle ? 0 : max(0, parts.release - 98 - 148 * wake - 21 * bias)
        const drag = 95 + 58 * phase + 16 * bias
        const advect = cycle
          ? ramp(f, wake * 0.75, 1)
          : (1 - Math.exp(-free / drag)) * ramp(free, 0, 72) * ramp(f, wake * 0.72, wake * 0.72 + 0.29)
        const loosen = 0.56 + 0.44 * advect
        const travel = reach * magnify * advect * (0.39 + phase * phase * 1.08)
        const direction = sqrt(0.13 + ox * ox + oy * oy)
        const tx = ox / direction,
          ty = oy / direction
        let x = ox * (1 - 0.79 * advect) + tx * travel + grains[i + 5] * advect * 1.38
        let y = oy * (1 - 0.79 * advect) + ty * travel + grains[i + 6] * advect * 1.38
        const circle = cycle
          ? advect * (0.25 + 0.38 * sin(t * 0.96)) * (1.4 - 0.65 * d)
          : advect * (0.15 + 0.19 * field(ox * 0.7 + t * 0.24, oy * 0.9 + 7)) * (1.35 - 0.58 * d)
        const rx = x * cos(circle) - y * sin(circle)
        y = x * sin(circle) + y * cos(circle)
        x = rx
        // Larger eddies carry sheets of mist. The finer flow wrinkles their edges.
        const A = field(x * 0.95 + drift, y * 0.95 - t * 0.15),
          B = field(x * 0.93 - drift, y * 0.92 + t * 0.26 + 19)
        let u = x + 0.6 * A,
          v = y + 0.6 * B
        const X = field(v * 2.4 + t * 0.25, u * 2.4 + 31),
          Y = field(u * 2.4 - t * 0.29, v * 2.4 - 10)
        const flow = advect * reach * magnify * 0.94
        const breeze = cycle ? 0 : advect * ramp(parts.release, 182, 600)
        const slipX = field(y * 0.72 + 0.58 * t, x * 0.43 + 11)
        const slipY = field(x * 0.68 - 0.37 * t, y * 0.44 + 0.56 * t)
        x += breeze * 0.37 * slipX
        y += breeze * 0.29 * slipY
        x += flow * (0.66 * A + 0.175 * X + 0.047 * field(u * 7 + drift, v * 7) + 0.16 * sin(t * 1.5))
        y += flow * (0.7 * B + 0.18 * Y + 0.046 * field(v * 7, u * 7 + drift) - 0.19 + 0.08 * cos(t * 1.67))
        if (style === 0) {
          // One rounded cloud, held together by a denser centre.
          x *= 1 - 0.16 * advect
          y *= 1 - 0.13 * advect
        } else if (twins) {
          // Each lobe sheds its own plume into the same moving air.
          const sign = j === 1 ? 1 : -1
          const gap = (sign > 0 ? 0.89 : 0.66) * advect
          x = x * (1 - 0.36 * advect) + sign * ux * gap
          y = y * (1 - 0.35 * advect) + sign * uy * gap
        } else if (style === 3) {
          const slip = field(x * 0.77 + t * 0.4, y * 0.67 + 0.22 * t)
          x += advect * 0.31 * slip
          y += advect * (0.2 * x - 0.19 * slip)
        }
        x += parts.driftX || 0
        y += parts.driftY || 0
        // Once airborne, neighbouring streams slide past one another. No
        // coherent scale or rotation is applied to the cloud as a whole.
        if (parts.collect !== undefined) {
          const progress = ramp(parts.collect, phase * 17, 141 + 26 * phase + 16 * d)
          const angle = progress * (style === 0 ? 0.13 : style === 3 ? 0.84 : 0.46 - 0.16 * d)
          const dx = x * cos(angle) - y * sin(angle),
            dy = x * sin(angle) + y * cos(angle)
          x = mix(dx, ax * restRadius, progress)
          y = mix(dy, ay * restRadius, progress)
          if (style === 3 || twins) {
            const sign = twins ? (j === 1 ? 1 : -1) : ax > 0 ? 1 : -1
            const pull = sign * sin(PI * progress) * (twins ? 0.48 : 0.84) * advect
            x += ux * pull
            y += uy * pull
          }
        }
        let weight = parts.collect === undefined ? 1 : 1 - ramp(parts.collect, 105 + phase * 14, 156 + phase * 20)
        if (parts.pulse) {
          const {mode, ms, out, from, tail} = parts.pulse
          if (out) {
            // All parcels leave on one pressure impulse. Only their velocity varies.
            // Use the actual radial direction for mist already in the air.
            const push = parts.pulse.push
            const radial = ramp(from, 0, 0.82)
            const qx = mix(ax, x, radial),
              qy = mix(ay, y, radial)
            const r = sqrt(qx * qx + qy * qy + 0.0001)
            const nx = qx / r,
              ny = qy / r
            const lobe = field(nx * 3.3 + mode * 2, ny * 3.3 + 9)
            const curl = field(nx * 5 + phase * 1.4 + 14, ny * 5 + mode) * 0.26
            const speed = 0.86 + 1.56 * phase + 0.71 * d + 0.88 * lobe + 0.38 * X
            const fan = cycle ? 1 : mode === 1 ? 0.84 + 0.38 * abs(nx * ux + ny * uy) : mode === 0 ? 0.93 : 1
            const jet = push * max(0.32, speed) * fan
            const blend = ramp(ms, 0, 58) * (1 - 0.54 * radial)
            const trail = push * (0.29 * Y + curl + 0.21 * field(nx * 4 + 3, ny * 4 + 2))
            x =
              mix(x, nx * d * 0.51, blend) + nx * jet - ny * trail + push * 0.31 * field(nx * jet * 2 + 3, ny * jet * 2)
            y =
              mix(y, ny * d * 0.51, blend) + ny * jet + nx * trail + push * 0.31 * field(nx * jet * 2, ny * jet * 2 + 7)
            weight =
              (1 + 0.58 * push + 0.65 * push * push) *
              (1 - ramp(tail, 24 + 14 * bias, 80 + 16 * phase)) *
              (1 - blend * ramp(x * x + y * y, 9.36, 13.54))
          } else {
            // Inner mist condenses first. End each trajectory inside the actual
            // pen disk so there is no pop from a fading cloud to a separate icon.
            const lag = 11 * phase + 13 * d
            const fall = clamp((tail + 26) / (95 + lag))
            const p = mix(0.11 * parts.pulse.drift, 1, fall ** 2.28)
            const angle = parts.pulse.turn * (0.59 * parts.pulse.drift + 0.41 * p) * (1.26 - 0.46 * d)
            const dx = x * cos(angle) - y * sin(angle),
              dy = x * sin(angle) + y * cos(angle)
            const split = mode === 1 ? sin(p * PI) * 0.38 * (grains[i + 7] > 0.5 ? 1 : -1) : 0
            x = mix(dx, ax * restRadius * 0.96, p) + split
            y = mix(dy, ay * restRadius * 0.96, p) - 0.24 * split
            weight = 1 - ramp(tail, 55 + lag * 0.62, 82 + lag * 0.61)
          }
          if (weight <= 0) continue
        }
        const px = N * 0.5 + x * Q,
          py = N * 0.5 + y * Q
        if (px < 2 || px > N - 3 || py < 2 || py > N - 3) continue
        const ix = px | 0,
          iy = py | 0,
          p = iy * N + ix,
          dx = px - ix,
          dy = py - iy
        const mass = weight * w * (0.32 + 0.68 * loosen) * (0.87 + 0.24 * bias)
        grid[p] += mass * (1 - dx) * (1 - dy)
        grid[p + 1] += mass * dx * (1 - dy)
        grid[p + N] += mass * (1 - dx) * dy
        grid[p + N + 1] += mass * dx * dy
        if (i % 320 === 0) {
          beads[written++] = px
          beads[written++] = py
          beads[written++] = 0.21 + 0.51 * bias * bias
          beads[written++] = weight * w * (0.12 + 0.33 * phase) * ramp(advect, 0, 0.53)
        }
      }
      blur(grid, mid, 1)
      blur(mid, wide, 2)
      blur(wide, wide, 2)
      const dst = pixels.data,
        scale = ctx.canvas.classList.contains('tiny') ? 0.245 : 0.17
      for (let i = 0; i < grid.length; i++) {
        const density = (grid[i] * 0.065 + mid[i] * 0.315 + wide[i] * 0.62) * scale
        const p = i * 4
        if (!density) {
          dst[p + 3] = 0
          continue
        }
        const opacity = 0.93 * (1 - Math.exp(-density * 1.07))
        if (original) {
          dst[p] = 252
          dst[p + 1] = 75 + 14 * (1 - opacity)
          dst[p + 2] = 50 + 14 * (1 - opacity)
        } else {
          const haze = 14 * (1 - opacity)
          dst[p] = red + haze
          dst[p + 1] = green + haze
          dst[p + 2] = blue + haze
        }
        dst[p + 3] = 255 * opacity
      }
      g.putImageData(pixels, 0, 0)
      ctx.save()
      ctx.scale(n / N, n / N)
      ctx.drawImage(c, 0, 0)
      ctx.fillStyle = original ? '#f6472a' : brush.color
      for (let i = 0; i < written; i += 4) {
        ctx.globalAlpha = beads[i + 3]
        ctx.beginPath()
        ctx.arc(beads[i], beads[i + 1], beads[i + 2], 0, TAU)
        ctx.fill()
      }
      ctx.restore()
    }
    return {paint, field}
  })()

  class Fluid {
    constructor(canvas, n = 480) {
      this.n = n
      this.scale = n / 7.8
      this.surface = canvas
      canvas.width = canvas.height = n
      this.ctx = canvas.getContext('2d')
      this.map = new Float32Array(n * n)
      this.img = this.ctx.createImageData(n, n)
      this.pixels = new Uint32Array(this.img.data.buffer)
    }
    render(parts) {
      this.surface.style.opacity = String(parts.opacity ?? 1)
      const {n, scale: S, map: h, pixels: pix} = this
      const ring = parts.ring || 0
      const fog = parts.fog || 0,
        wind = parts.wind
      if (fog >= 0.955) {
        this.ctx.clearRect(0, 0, n, n)
        if (!parts.condense || parts.pulse.tail < 97) vapour.paint(this.ctx, n, parts)
        if (parts.condense) {
          this.ctx.save()
          this.ctx.globalAlpha = parts.condense
          paintNib(this.surface, parts.rim, parts.tipScale)
          this.ctx.restore()
        }
        return
      }
      if (ring >= 1) {
        this.ctx.clearRect(0, 0, n, n)
        paintNib(this.surface, 1, parts.tipScale, parts.drawing)
        return
      }
      pix.fill(0)
      h.fill(-1e5)
      let x0 = n,
        y0 = n,
        x1 = 0,
        y1 = 0
      for (let [cx, cy, r, s = 1, a = 0, k = 0.68] of parts) {
        if (r * S < 0.47) continue
        const u = cos(a),
          v = sin(a),
          xx = (u / s) ** 2 + (v * s) ** 2,
          yy = (v / s) ** 2 + (u * s) ** 2,
          xy = 2 * u * v * (1 / (s * s) - s * s)
        const R = S * r,
          X = n * 0.5 + cx * S,
          Y = n * 0.5 + cy * S
        const pad = R * max(s, 1 / s) * 1.55 + 3
        const left = max(1, Math.floor(X - pad)),
          right = min(n - 2, Math.ceil(X + pad)),
          top = max(1, Math.floor(Y - pad)),
          bottom = min(n - 2, Math.ceil(Y + pad))
        x0 = min(x0, left)
        x1 = max(x1, right)
        y0 = min(y0, top)
        y1 = max(y1, bottom)
        const blend = k * R * R,
          inv = 0.25 / max(0.001, blend)
        for (let j = top; j <= bottom; j++) {
          let dy = j - Y,
            d = R * R - dy * dy * yy,
            p = j * n + left
          for (let i = left; i <= right; i++, p++) {
            const dx = i - X,
              cap = d - dx * (dx * xx + dy * xy),
              old = h[p],
              m = max(blend - abs(old - cap), 0)
            h[p] = max(old, cap) + m * m * inv
          }
        }
      }
      for (let j = y0; j <= y1; j++) {
        for (let i = x0, p = j * n + x0; i <= x1; i++, p++) {
          let z = h[p]
          if (z <= 0) continue
          const dx = (h[p - 1] - h[p + 1]) * 0.25,
            dy = (h[p - n] - h[p + n]) * 0.25
          // A broad, low-contrast pigment wash. No specular or reflected light.
          let water = 1
          if (fog > 0.001) {
            const a = (i - n / 2) / S,
              b = (j - n / 2) / S
            const swim = vapour.field(a * 2 + wind * 0.7, b * 2 - wind * 0.3)
            const filament = vapour.field(a * 6 + swim + wind * 0.44, b * 6 + swim * 1.6)
            const distance = z / (S * sqrt(dx * dx + dy * dy + z))
            const band = fog * (1.1 + 0.36 * swim + 0.19 * filament)
            water = ramp(distance, band - 0.33 * fog, band + 0.23 * fog) * (1 - ramp(fog, 0.36, 0.955))
            if (!water) continue
          }
          if (parts.erosion > 0.001) {
            // Thickness measured along the changing surface normal. The thinner
            // parts recede first, with fine filaments at the air/liquid boundary.
            const a = (i - n / 2) / S,
              b = (j - n / 2) / S,
              t = wind
            const thick = z / (S * sqrt(dx * dx + dy * dy + z))
            const wash = vapour.field(2.7 * a + 0.62 * t, 2.7 * b - 0.32 * t)
            const curl = vapour.field(6.4 * a + 0.47 * wash - t * 0.42, 6.4 * b + 0.61 * wash + t * 0.54)
            const veil = vapour.field(16 * a + 1.3 * curl + t * 0.8, 16 * b - 1.1 * wash)
            const lace = vapour.field(37 * a + t, 37 * b + curl * 2)
            const e = parts.erosion
            const depth = e * (0.274 + 0.238 * wash + 0.16 * curl + 0.1 * veil + 0.052 * lace)
            water *= ramp(thick, depth - e * 0.196, depth + e * 0.235 + 0.003)
            if (water <= 0) continue
          }
          const light = clamp(0.52 - (0.23 * dx + 0.41 * dy) / sqrt(dx * dx + dy * dy + z))
          const r = original ? mix(232 + 23 * light, 250, ring) : tone(red, light, ring)
          const g = original ? mix(62 + 31 * light, 67, ring) : tone(green, light, ring)
          const b = original ? mix(45 + 28 * light, 44, ring) : tone(blue, light, ring)
          const color = r | (g << 8) | (b << 16) | 0xff000000
          const alpha = water * min(255, (255 * z) / (2 * max(abs(dx), abs(dy), 1)))
          pix[p] = alpha < 255 ? (color & 0xffffff) | (alpha << 24) : color
        }
      }
      this.ctx.putImageData(this.img, 0, 0)
      if (fog > 0.001) vapour.paint(this.ctx, n, parts)
      if (ring > 0) {
        const g = this.ctx
        g.save()
        g.globalCompositeOperation = 'destination-over'
        g.globalAlpha = ring
        paintNib(this.surface, ring, parts.tipScale)
        g.restore()
      }
    }
  }
  function nib(drawing = false) {
    const p = [[0, 0, restRadius]]
    p.ring = 1
    p.tipScale = 1
    p.drawing = drawing
    return p
  }
  function sway(t) {
    return 0.3 + sin(t * 2.51) * 0.7 + cos(t * 3.8) * 0.34
  }
  function design(variant) {
    function dew(time, m = 1, alpha = 1, pressure = 0, speed = 0, angle = 0, choice = variant) {
      if (alpha <= 0.005) return []
      const k = choice === 3 ? 0 : choice
      const t = time * 0.001,
        direction = sway(t),
        phase = 2.3 * t + 0.27 * sin(3.3 * t) + 0.16 * sin(4.1 * t + k)
      const wob = (sin(phase * 2.08) + 0.48 * sin(t * 7.42 + 0.8) + 0.2 * cos(t * 12.1)) * 0.074
      const parts = [],
        put = (...p) => parts.push(p)
      parts.fog = 0
      parts.reach = 0.47 + depth * 0.79
      parts.kind = k
      parts.wind = t + choice * 3.7
      const tension = m * (1 - pressure),
        r = alpha * mix(restRadius, 1, m) * (1 + pressure * 0.19)
      if (k === 0) {
        let theta = direction,
          sx = 1 + tension * (wob + 0.028) + pressure * 0.074
        put(0, 0, r * (1 + 0.028 * tension * sin(t * 4.12) - 0.05 * tension), sx, theta)
        for (let i = 0; i < 3; i++) {
          let a = theta + (i * TAU) / 3 + sin(t * 3 + i) * 0.24
          let d = r * tension * (0.63 + 0.145 * sin(4.65 * t + i * 4) + 0.05 * cos(t * 8 + 2 * i))
          put(d * cos(a), d * sin(a), r * 0.44 * tension, 1.05, a, 2.8)
        }
      } else if (k === 1) {
        const a = t * 1.44 + 0.53 * sin(t * 2.83),
          c = cos(a),
          s = sin(a)
        const d = (1.22 + 0.26 * sin(t * 4.36) + 0.115 * sin(t * 7.52)) * tension * r,
          balance = 0.29 + 0.115 * cos(3.31 * t)
        put(
          -c * d * balance,
          -s * d * balance,
          r * sqrt(1 - balance * tension),
          1 + 0.04 * tension * sin(t * 6) + pressure * 0.074,
          a
        )
        put(c * d * (1 - balance), s * d * (1 - balance), r * sqrt(balance) * tension, 1.07, a, 1.7)
        put(c * d * 0.25, s * d * 0.25, 0.36 * tension * r, 1.32, a, 1.9)
      } else {
        put(
          0,
          0,
          r * (1 - 0.2 * tension + 0.03 * tension * sin(t * 4)),
          1 + wob * tension * 0.65 + pressure * 0.074,
          direction
        )
        for (let i = 0; i < 5; i++) {
          let a = (TAU * i) / 5 + phase * 0.54 + 0.18 * sin(t * 4 + i)
          let beat = sin(t * 4.15 + 2 * i) + 0.24 * sin(t * 7.68 - i)
          let d = r * tension * (0.92 + 0.34 * beat)
          let radius = r * tension * (0.238 + 0.065 * cos(3 * i) - 0.053 * beat)
          put(cos(a) * d, sin(a) * d, radius, 1.07, a, 2.65)
        }
      }
      if (speed > 0.001 && tension > 0) {
        const u = cos(angle),
          v = sin(angle),
          lag = speed * tension
        for (const p of parts) {
          p[0] -= u * lag * 0.21
          p[1] -= v * lag * 0.21
          p[3] = (p[3] || 1) * (1 + 0.16 * lag)
          p[4] = (p[4] || 0) + 0.5 * lag * sin(2 * (angle - (p[4] || 0)))
        }
      }
      parts.ring = (1 - ramp(m, 0, 0.43)) * ramp(alpha, 0.68, 1)
      parts.tipScale = r / restRadius
      return parts
    }
    const pressMS = 62,
      lengthIn = [515, 570, 490, 501],
      lengthOut = [385, 445, 365, 365]
    function splash(k, t, u, exiting) {
      const time = t * 1000,
        parts = [],
        put = (...p) => parts.push(p)
      const direction = sway(t),
        phase = 2.3 * t + 0.27 * sin(3.3 * t) + 0.16 * sin(4.1 * t + k)
      const burst = exiting ? 1 - (1 - u) ** 3.1 : ramp(u, 0, 0.34) * (1 - ramp(u, 0.34, 0.78))
      const press0 = 1 - ramp(u, 0, 0.22),
        z = exiting ? 1 - ramp(u, 0.04, 0.38) : 1 - ramp(u, 0.22, 0.73)
      const settle = exiting
        ? 0
        : restRadius * ramp(u, 0.52, 0.78) * (1 + 0.18 * bell((u - 0.792) / 0.055) - 0.065 * bell((u - 0.89) / 0.045))
      let core = exiting
        ? z * (1.19 - 0.56 * burst)
        : max(settle, z * (1.19 - (k === 0 ? 0.51 : k === 1 ? 0.86 : 1.03) * burst))
      put(0, 0, core, 1 + press0 * 0.074 + burst * 0.09 * (1 - ramp(u, 0.61, 0.78)), direction)
      const count = (exiting ? [7, 6, 12] : [5, 4, 9])[k]
      const spin = k === 1 ? time * 0.00144 + 0.53 * sin(time * 0.00283) : k === 2 ? 0.54 * phase : direction * 0.58
      for (let i = 0; i < count; i++) {
        const seed = 0.5 + 0.5 * sin(13.78 * i + 1.32 * k + 3)
        const lag = 0.055 * (0.5 + 0.5 * cos(i * 2.7))
        const v = clamp((u - lag) / (1 - lag)),
          rise = 1 - (1 - clamp(v / 0.38)) ** 3
        const fall = ramp(v, 0.32 + seed * 0.09, 0.69 + seed * 0.09)
        let a = spin + (TAU * i) / count + 0.21 * sin(i * 4) + 0.15 * v
        if (k === 1) a = spin + PI * (i % 2) + (i >= 2 ? (0.48 + 0.4 * sin(i * 3)) * (i < 4 ? 1 : -1) : 0)
        const span = exiting
          ? 1.97 + 1.45 * seed
          : k === 0
            ? 1.19 + 0.49 * seed
            : k === 1
              ? 1.44 + 0.72 * seed
              : 1.46 + 1.08 * seed
        let travel = exiting ? 1 - (1 - v) ** 2.8 : rise * (1 - fall)
        let r = k === 0 ? 0.23 + 0.14 * seed : k === 1 ? (i < 2 ? 0.55 : 0.165) : 0.145 + 0.15 * seed
        if (exiting) r *= k === 1 ? 0.76 : 0.95
        const life = exiting ? 1 - ramp(v, 0.2 + seed * 0.19, 0.78 + 0.21 * seed) : 1 - ramp(v, 0.38, 0.75)
        const stretch = exiting
          ? 1 + 0.73 * bell((v - 0.16) / 0.16)
          : 1 + 0.39 * bell((v - 0.115) / 0.11) + 0.41 * bell((v - 0.56) / 0.13)
        const d = span * travel
        put(cos(a) * d, sin(a) * d, r * life, stretch, a, 1.65)
        if (k === 0 || (k === 1 && i < 2)) {
          const neck = exiting ? 1 - ramp(v, 0.1, 0.32) : 1 - ramp(v, 0.14, 0.36) + 0.62 * bell((v - 0.58) / 0.094)
          put(cos(a) * d * 0.69, sin(a) * d * 0.69, (k === 0 ? 0.23 : 0.28) * neck * life, 1.68, a, 1.75)
        }
      }
      if (!exiting) {
        parts.ring = ramp(u, 0.714, 0.84)
        parts.tipScale = core / restRadius
      }
      return parts
    }
    const depth = 0.68
    function fold(t, u) {
      if (u >= 1) return nib()
      const parts = [],
        opening = 1 - (1 - clamp(u / 0.36)) ** 3,
        back = ramp(u, 0.33, 0.755)
      const spread = opening * (1 - back),
        a = sway(t) + 0.22 * spread - 0.43 * back
      const along = (d, r, s = 1, angle = a, k = 0.68) => parts.push([d * cos(angle), d * sin(angle), r, s, angle, k])
      const neck = 1 - ramp(u, 0, 0.218)
      const cap = 1.19 * neck
      along(0, cap, 1.074 + 0.44 * opening, a, 0.1)
      const join = ramp(u, 0.52, 0.745)
      const radius = restRadius * (1 + 0.16 * bell((u - 0.77) / 0.06) - 0.056 * bell((u - 0.866) / 0.048))
      // The two masses are slightly unequal. Their shared bridge tapers at
      // detachment and reappears on the way back, before the two surfaces touch.
      const drive = bell((u - 0.104) / 0.102) + 0.84 * bell((u - 0.58) / 0.109)
      for (const sign of [-1, 1]) {
        const d = sign * spread * (1.72 + sign * 0.12)
        const r = mix(0.61 - sign * 0.042, radius, join)
        const bend = sign * 0.046 * sin(u * PI)
        along(d, r, 1 + drive * 0.37, a + bend, 0.5 * (1 - join))
        along(
          sign * (2.19 + sign * 0.18) * spread,
          0.154 * (1 - ramp(u, 0.405, 0.702)),
          1 + drive * 0.45,
          a + 0.72 + sign * 0.14,
          1.18
        )
      }
      // Grow a taper from each face. The two halves meet during the return
      // stroke so no central fleck can appear on its own.
      const reach = 1 - ramp(u, 0.19, 0.3) + ramp(u, 0.435, 0.54) * (1 - ramp(u, 0.61, 0.69))
      const strength = 1 - ramp(u, 0.096, 0.24) + 0.74 * bell((u - 0.575) / 0.09)
      if (reach > 0 && spread > 0.12)
        for (const sign of [-1, 1]) {
          const axis = a + sign * 0.046 * sin(u * PI)
          for (let i = 0; i < 9; i++) {
            const f = (i / 8) * reach
            const d = sign * spread * (1.72 + sign * 0.12) * 0.78 * (1 - f)
            const radius = (0.21 * strength + 0.15 * (1 - f) ** 2) * min(1, reach * 2)
            along(d, radius, 1.67, axis, 1.16)
          }
        }
      parts.ring = ramp(u, 0.696, 0.834)
      parts.tipScale = radius / restRadius
      return parts
    }

    // All six prototype curves are linear (both control points lie on y=x).
    const saved = {进入: [{ms: 382}, {ms: 100}, {ms: 26}], 退出: [{ms: 7}, {ms: 25}, {ms: 217}]}

    // Unit step of an underdamped mass. Its velocity is continuous at rest.
    function spring(ms, period, decay) {
      const t = max(0, ms),
        w = TAU / period
      return 1 - Math.exp(-t / decay) * (cos(w * t) + sin(w * t) / (w * decay))
    }
    const settleMS = 390
    function mist(t, fromNib = false) {
      // The cap grows to its resting size without overshoot. Freeze its
      // emission coordinates as it breaks up so swaying liquid lobes cannot
      // pull released mist back towards the centre.
      const load = 1 - (1 + t / 33) * Math.exp(-t / 33)
      const f = ramp(t, 100, 395)
      const emission = t <= 114 ? t : 114 + 62 * (1 - Math.exp(-(t - 114) / 62))
      const p = dew(emission, fromNib ? load : 0.58 + 0.42 * load, fromNib ? 1 : mix(0.19, 1, load))
      for (const q of p) q[3] = (q[3] || 1) * (1 + 0.075 * bell((t - 112) / 61))
      p.fog = f
      p.opacity = fromNib ? 1 : ramp(t, -16, 62)
      p.style = variant
      p.wind = [1.42, 3.77, 7.4, 9.62][variant] + [0.00091, 0.00108, 0.00119, 0.00102][variant] * t
      p.reach = [0.9, 0.94, 1.03, 0.97][variant]
      const u = t * 0.001
      const coast = 1 - Math.exp(-max(0, t - 105) / 247)
      p.driftX = coast * (0.14 + 0.25 * vapour.field(u * 0.44, 2.3))
      p.driftY = coast * (-0.14 + 0.22 * vapour.field(2.1, u * 0.31))
      p.release = t
      return p
    }
    function mistHit(start, t, out, fromNib) {
      const p = mist(start + t, fromNib)
      if (t <= 0) return p
      p.opacity = mix(p.opacity, 1, ramp(t, 0, 48))
      if (out) {
        const [, suspend, end] = saved.退出
        if (t >= suspend.ms + end.ms) return []
        const clock = t < suspend.ms ? (86 * t) / suspend.ms : 86 + (97 * (t - suspend.ms)) / end.ms
        const tail = clock - 86
        const push =
          0.406 * (1 - (1 - clamp(t / 36)) ** 2) + (0.16 * clock) / 140 + 0.82 * clamp((tail + 18) / 118) ** 2.15
        p.fog = mix(p.fog, 1, ramp(t, 0, 52))
        p.pulse = {mode: variant === 3 ? 2 : variant, ms: clock, out, from: 1, push, tail}
        return p
      }
      if (t >= settleMS) return nib()
      // Only the condensed bead has surface tension. Its small deformation
      // decays before the white border of the pen finishes appearing.
      const gather = ramp(t, 12, 160)
      const fuse = ramp(t, 19, 140)
      const contact = max(0, t - 140)
      const fade = 1 - ramp(t, 250, 340)
      const dimension = restRadius + 0.042 * (1 - spring(contact, 164, 61)) * fade
      const aspect = 1 + 0.078 * sin((contact * TAU) / 154) * Math.exp(-contact / 70) * fade
      p.airSources = p.map((q) => q.slice())
      const axis = 0.67 + 0.35 * sin(0.004 * start)
      const bead = [0, 0, dimension, aspect, axis]
      const a = p[0]
      for (let k = 0; k < 5; k++) a[k] = mix(a[k] ?? (k === 3 ? 1 : 0), bead[k], fuse)
      for (const d of p.slice(1)) {
        d[0] *= 1 - gather
        d[1] *= 1 - gather
        d[2] *= 1 - gather
      }
      p.airFog = p.fog
      p.fog *= 1 - ramp(t, 74, 179)
      p.collect = t
      p.driftX *= 1 - gather
      p.driftY *= 1 - gather
      p.ring = mix(p.ring, 0, ramp(t, 0, 60)) + ramp(t, 216, 367)
      p.tipScale = dimension / restRadius
      return p
    }
    function opacity(t) {
      const wave = 0.5 + 0.5 * cos((TAU * t) / breathMS)
      return mix(floorAlpha, 1, wave)
    }
    function droplet(t, hold = 1, size = 1) {
      const p = dew(t, hold, size)
      p.opacity = mix(1, opacity(t), clamp(hold))
      p.erosion = erode ? (1 - p.opacity) * 1.32 : 0
      return p
    }
    function dropHit(start, t, out, hold, size) {
      if (t < pressMS) {
        const press = ramp(t, 0, pressMS)
        const p = dew(start + t, mix(hold, 1, press), mix(size, 1, press), press)
        p.opacity = mix(mix(1, opacity(start), clamp(hold)), 1, press)
        p.erosion = erode ? (1 - p.opacity) * 1.32 : 0
        return p
      }
      const u = (t - pressMS) / (out ? lengthOut : lengthIn)[variant]
      if (u >= 1) return out ? [] : nib()
      if (variant === 3 && !out) return fold((start + pressMS) / 1000, u)
      return splash(variant === 3 ? 2 : variant, (start + pressMS) / 1000, u, out)
    }
    // Reversible evaporation, using the same surface and airborne particles.
    // Geometry spans in the original trajectory. Playback time comes from the saved A timing for every style.
    const linger = [176, 137, 86, 122][variant]
    function fogAt(time, hold, size) {
      return ramp(hold, 0.12, 0.93) * ramp(size, 0.15, 0.92) * (0.5 - 0.5 * cos((TAU * (time % breathMS)) / breathMS))
    }
    function cycle(time, hold, size) {
      const p = dew(time, hold, size)
      p.fog = fogAt(time, hold, size)
      return p
    }
    function cycleHit(plan, t) {
      const {start, out, hold, size, left, hover, end, fog: from, manual} = plan,
        k = variant
      if (t <= 0) return cycle(start, hold, size)
      const primary = left ? clamp(t / left) : 1,
        rise = 1 - (1 - primary) ** 2
      const ms = 54 * primary + linger * clamp((t - left) / hover) + (out ? 97 : 111) * clamp((t - left - hover) / end)
      const impulse = mix(ms, min(ms, (54 * t) / (out ? 18 : 96)), from)
      const at = (u) =>
        fogAt(u, manual && out ? smooth(clamp(u / 390)) : 1, manual && !out ? 0.31 + 0.69 * smooth(clamp(u / 300)) : 1)
      const v = manual ? at(start + 0.5) - at(max(0, start - 0.5)) : (PI / breathMS) * sin((TAU * start) / breathMS)
      const open = 1 - (1 - clamp(impulse / 66)) ** 2
      const drift = clamp((impulse - 42) / (linger + 26))
      const tail = ms - 54 - linger
      const parts = dew(start + impulse, mix(hold, 1, rise), mix(size, 1, rise * rise), 0, 0, 0, k)
      parts.fog = mix(from, 1, rise)
      if (left > 0) {
        // Match the signed derivative of the breathing cycle, including inward motion.
        const brake = min(60, left * 0.55),
          u = clamp(t / brake)
        const speed = (2 * (1 - from)) / left
        parts.fog = clamp(parts.fog + (v - speed) * t * (1 - u) ** 2)
      }
      if (out) {
        // One continuously expanding wave. Speed falls near the crest,
        // but the radial velocity never reverses or falls to zero.
        const push = 0.406 * open + (0.16 * impulse) / (54 + linger) + 0.82 * clamp((tail + 18) / 118) ** 2.15
        parts.reach = mix(parts.reach, 0.63, rise * (1 - from))
        parts.pulse = {mode: k, ms: impulse, out, from, push, tail}
      } else {
        parts.reach = mix(parts.reach, 1.18 + 0.22 * from, open) - 0.13 * drift
        parts.pulse = {mode: k, ms: impulse, out, from, tail, drift, turn: [0.12, -0.25, 0.69, 0.37][k]}
        parts.condense = ramp(tail, 49, 88)
        parts.rim = ramp(tail, 78, 109)
        parts.tipScale = 1 - 0.12 * (1 - parts.condense) + 0.025 * bell((tail - 84) / 15)
      }
      return parts
    }
    function make(start, out, manual = false, fromNib = out) {
      const hold = out && manual ? smooth(clamp(start / 390)) : 1
      const size = !out && manual ? 0.31 + 0.69 * smooth(clamp(start / 300)) : 1
      const [first, suspend, finish] = out ? saved.退出 : saved.进入
      const fog = fogAt(start, hold, size)
      const left = (1 - fog) * first.ms,
        hover = suspend.ms,
        end = finish.ms
      return {
        start,
        out,
        manual,
        hold,
        size,
        fromNib,
        fog,
        left,
        hover,
        end,
        ends: [
          out ? suspend.ms + finish.ms : settleMS,
          pressMS + (out ? lengthOut : lengthIn)[variant],
          left + hover + end
        ]
      }
    }
    function frame(p, t, b) {
      const {start, out, hold, size} = p
      if (t < 0) return b === 2 ? cycle(start + t, 1, 1) : b ? droplet(start + t) : mist(start + t, p.fromNib)
      if (t >= p.ends[b]) return out ? [] : nib()
      if (b === 2) return cycleHit(p, t)
      if (b) return dropHit(start, t, out, hold, size)
      return mistHit(start, t, out, p.fromNib)
    }
    return {mist, make, frame, cycle, droplet}
  }
  const engines = [0, 1, 2, 3].map(design)
  const fx = (i) => engines[i % 4]
  function idle(i, t, physical = false, out = false) {
    const f = fx(i)
    if (i < 4) return f.mist(t, out)
    const p = f.make(t, out, physical)
    return (i >= 8 ? f.cycle : f.droplet)(t, p.hold, p.size)
  }
  function hit(i, start, t, out, manual = false) {
    const f = fx(i)
    return f.frame(f.make(start, out, manual), t, i >> 2)
  }
  function duration(i, out, start, manual = false) {
    return fx(i).make(start, out, manual).ends[i >> 2]
  }

  return {...brush, Fluid, idle, hit, duration, nib, breathMS, ramp}
}
