import {liquidEngine} from './mark-liquid.js'
import {draw, rememberEffect} from './mark-effect-prefs.js'

// Keep the native cursor hidden until the last particle has dispersed.
// The same canvas and clock survive the handoff to the editor.
export function brushTip(surface, signal, returning = false, paired) {
  const media = matchMedia('(prefers-reduced-motion:reduce)')
  let tip
  function show(point, node, brush, relay) {
    if (tip && tip.color !== brush.color) hide()
    if (!tip) {
      const id = returning && paired !== undefined ? paired : draw()
      tip = makeTip(surface, brush, id, returning, relay, !media.matches && id !== null)
    }
    tip.move(point, node)
  }
  function hide() {
    tip?.remove()
    tip = null
  }
  signal.addEventListener('abort', hide, {once: true})
  function take(dialog, point, brush, owner, done) {
    if (!tip || tip.color !== brush.color) show(point, null, brush)
    const current = tip
    tip = null
    if (!returning) rememberEffect(current.id)
    return current.play(dialog, point, owner, done)
  }
  return {
    show,
    hide,
    take,
    get animated() {
      return !!tip?.animated
    }
  }
}

function makeTip(surface, brush, id, out, relay, animated) {
  const dot = document.createElement('span')
  dot.dataset.markTip = ''
  dot.setAttribute('aria-hidden', 'true')
  dot.style.cssText =
    'position:fixed;pointer-events:none;z-index:2147483600;transform:translate(-50%,-50%);display:block'
  const size = Math.max(4, brush.width * 1.1)
  let engine, renderer, raf, mask, target
  if (animated) {
    dot.dataset.effect = String(id)
    dot.style.width = dot.style.height = '50px'
    const canvas = document.createElement('canvas')
    canvas.className = 'tiny'
    canvas.style.cssText = 'display:block;width:50px;height:50px;max-width:none'
    if (['#ffffff', '#ffda39', '#242629'].includes(brush.color)) canvas.style.filter = 'drop-shadow(0 0 1px #7779)'
    dot.append(canvas)
    engine = liquidEngine(brush)
    renderer = new engine.Fluid(canvas, 100)
  } else {
    dot.style.cssText +=
      ';box-sizing:content-box;width:' +
      size +
      'px;height:' +
      size +
      'px;border-radius:50%;background:' +
      brush.color +
      ';border:1.5px solid white;box-shadow:0 1px 4px #0003'
    if (out) dot.style.translate = '9px -8px'
  }
  ;(surface.closest('dialog') || document.body).append(dot)
  const start = performance.now()
  function idle(now) {
    renderer.render(engine.idle(id, Math.max(0, now - start), true, out))
    raf = requestAnimationFrame(idle)
  }
  if (animated) idle(start)
  if (!out) relay?.('cursor-mask')
  function move(point, node) {
    dot.style.left = point.clientX + 'px'
    dot.style.top = point.clientY + 'px'
    if (out || target === node) return
    mask?.cancel()
    target = node
    mask = node?.animate?.({cursor: ['none', 'none']}, {duration: 1, fill: 'both'})
  }
  function release() {
    mask?.cancel()
    mask = null
    relay?.('cursor-off')
    relay = null
  }
  function remove() {
    cancelAnimationFrame(raf)
    release()
    dot.remove()
  }
  function play(dialog, point, owner, done) {
    const stamp = performance.now(),
      held = stamp - start
    cancelAnimationFrame(raf)
    dialog.append(dot)
    move(point)
    release()
    let finished = false,
      ready = false,
      settled = false
    // A document snapshot may take longer than the transition. Hold the
    // final nib until the ink overlay can paint its own in the same frame.
    function handoff() {
      ready = true
      if (!animated) stop()
      else if (settled) stop(true)
    }
    function stop(transfer = false) {
      if (finished) return
      finished = true
      owner.removeEventListener('abort', stop)
      done?.()
      if (transfer === true && !owner.aborted) requestAnimationFrame(remove)
      else remove()
    }
    owner.addEventListener('abort', stop, {once: true})
    if (animated) {
      const duration = engine.duration(id, out, held, true)
      function tick(now) {
        const elapsed = Math.max(0, now - stamp)
        if (elapsed >= duration) {
          if (out) return stop()
          renderer.render(engine.nib())
          settled = true
          if (ready) stop(true)
          return
        }
        renderer.render(engine.hit(id, held, elapsed, out, true))
        raf = requestAnimationFrame(tick)
      }
      tick(stamp)
    }
    return {
      id,
      animated,
      move,
      handoff,
      stop,
      get active() {
        return !finished
      }
    }
  }
  return {id, color: brush.color, animated, move, remove, play}
}
