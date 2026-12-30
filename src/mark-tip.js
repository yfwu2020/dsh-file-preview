import {springLoop, S, snap} from './mark-motion.js'
import {clamp} from './mark-ink.js'

// Only the dot can fade. Let it become visible at the native hotspot
// before hiding the system cursor, then reverse that order on release.
export const cursorThreshold = 0.45

export function brushTip(surface, signal, returning = false) {
  const size = S(0)
  const {spring, wake, media} = springLoop(draw, signal)
  let dot,
    showing = false,
    cursor,
    target,
    maskFrame,
    masked = false,
    restore
  function move(point, node) {
    dot.style.left = point.clientX + 'px'
    dot.style.top = point.clientY + 'px'
    if (target === node) return
    cursor?.cancel()
    cursor = null
    target = node
    if (masked) mask()
  }
  function mask() {
    if (!masked) maskFrame?.('cursor-mask')
    masked = true
    cursor ??= target?.animate?.({cursor: ['none', 'none']}, {duration: 1, fill: 'both'})
  }
  function unmask() {
    cursor?.cancel()
    cursor = null
    masked = false
    restore?.()
    restore = null
  }
  function remove() {
    dot?.getAnimations?.({subtree: true}).forEach((a) => a.cancel())
    dot?.remove()
    dot = null
    showing = false
    unmask()
    target = maskFrame = null
  }
  function paint(t) {
    const a = clamp(t)
    dot.style.opacity = clamp(a * 1.25)
    dot.style.transform = `translate(-50%,-50%) scale(${0.55 + 0.45 * t})`
    dot.style.filter = a === 1 ? 'none' : `blur(${(1 - a) * 1.8}px)`
  }
  function draw() {
    if (!dot) return
    const t = spring(size, +showing, 26, 0.73)
    paint(t)
    if (!returning && showing && t >= cursorThreshold && !masked) mask()
    if (!showing && t < cursorThreshold) unmask()
    if (!showing && t < 0.01) remove()
  }
  function show(point, node, brush, relay) {
    if (!dot) {
      dot = document.createElement('span')
      dot.dataset.markTip = ''
      dot.setAttribute('aria-hidden', 'true')
      const d = Math.max(4, brush.width * 1.1)
      dot.style.cssText = `position:fixed;pointer-events:none;z-index:2147483600;box-sizing:content-box;width:${d}px;height:${d}px;border-radius:50%;background:${brush.color};border:1.5px solid white;box-shadow:0 1px 4px #0003`
      ;(surface.closest('dialog') || document.body).append(dot)
      if (returning) dot.style.translate = '9px -8px'
      breathe(dot)
      snap(size, 0)
    }
    restore = null
    maskFrame = relay
    move(point, node)
    if (!showing) {
      showing = true
      draw()
      wake()
    }
  }
  function hide(immediate, point, node, done) {
    if (!dot) {
      done?.()
      return
    }
    if (done) restore = done
    if (immediate || media.matches) return remove()
    if (point) move(point, node)
    showing = false
    wake()
  }
  signal.addEventListener('abort', remove, {once: true})
  function take() {
    const el = dot
    if (el) paint(1)
    remove()
    return el
  }
  return {show, hide, take}
}

// Animate the ink inside the moving hotspot so the entrance spring and
// pointer tracking never have to compete with the breathing animation.
function breathe(dot) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || !dot.animate) return
  const halo = document.createElement('i')
  halo.style.cssText = 'position:absolute;inset:-5px;background:inherit;border-radius:50%;opacity:0'
  dot.append(halo)
  const cycle = {duration: 2180, iterations: Infinity, easing: 'linear'}
  halo.animate(
    [
      {opacity: 0.06, transform: 'scale(.6)'},
      {opacity: 0.19, transform: 'scale(1.08,.98)', offset: 0.42},
      {opacity: 0.085, transform: 'scale(.95,1.03)', offset: 0.75},
      {opacity: 0.06, transform: 'scale(.6)'}
    ].map((frame) => ({...frame, easing: 'ease-in-out'})),
    cycle
  )
  dot.animate(
    [
      {scale: '1', borderRadius: '50%'},
      {scale: '1.19 1.06', borderRadius: '56% 44% 48% 52%'},
      {scale: '1.06 1.18', borderRadius: '45% 55% 54% 46%'},
      {scale: '1', borderRadius: '50%'}
    ].map((frame) => ({...frame, easing: 'ease-in-out'})),
    cycle
  )
}

export function ripple(parent, point, color) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || !parent.animate) return
  const ring = document.createElement('i')
  ring.style.cssText = `pointer-events:none;position:fixed;z-index:2147483646;left:${point.clientX}px;top:${point.clientY}px;translate:-50% -50%;width:20px;height:20px;border-radius:50%;border:1.5px solid ${color};box-shadow:0 0 0 1px #fff8`
  parent.append(ring)
  const animation = ring.animate(
    [
      {scale: '.42', opacity: 0.9},
      {scale: '.25', offset: 0.13, opacity: 1},
      {scale: '1.6', opacity: 0}
    ],
    {duration: 390, easing: 'cubic-bezier(.2,.65,.32,1)'}
  )
  animation.onfinish = animation.oncancel = () => ring.remove()
}
