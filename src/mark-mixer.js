import {unfold, neck, placement, panelSpring} from './mark-popup.js'
import {clamp} from './mark-ink.js'
import {S, snap} from './mark-motion.js'

export const inkColors = ['#fa432c', '#ffda39', '#2064fa', '#20bc91', '#242629', '#ffffff']
export function mixer(dialog, fx, brush, {nearStroke, inside, renderInk, controls, history, onClose}) {
  const {wake, spring, disk, shadow, f} = fx
  const $ = (id) => dialog.querySelector('#' + id)
  dialog.insertAdjacentHTML(
    'beforeend',
    `<div id="mix" hidden><div id="beads"></div>
<div id="track" role="slider" tabindex="0" aria-label="笔画粗细" aria-valuemin="1" aria-valuemax="16"><svg viewBox="0 0 156 22"><path fill="#ccd1d9" d="M1 10Q71 9 149 4a7 7 0 1 1 0 14Q71 13 1 12q-2-1 0-2Z"/><clipPath id="before"><rect id="length" height="22" width="0"/></clipPath><path id="taper" clip-path="url(#before)" d="M1 10Q71 9 149 4a7 7 0 1 1 0 14Q71 13 1 12q-2-1 0-2Z"/></svg><span id="knob"><i></i></span><output>4 px</output></div></div>`
  )
  let tuning, paintMix, mixDrag
  const mixBox = $('mix'),
    connect = neck(mixBox),
    track = $('track'),
    beads = $('beads'),
    opening = S(0),
    weight = S(4),
    ticker = S(0),
    pulse = S(0),
    elastic = S(0)
  const inks = inkColors.map((c, i) => {
    const b = document.createElement('button')
    b.title = ['朱红', '亮黄', '蓝', '青绿', '墨黑', '白'][i]
    b.setAttribute('aria-label', b.title)
    b.innerHTML = '<i style="background:' + c + ';color:' + c + '"></i>'
    beads.append(b)
    b.onclick = () => {
      if (!tuning) return
      changeInk(i, tuning.width)
    }
    return {el: b, s: S(0), lift: S(0)}
  })
  function beginMix(p, held = false, button) {
    const {color, width, scale} = brush
    const target = held && nearStroke(p)
    const {width: innerWidth, height: innerHeight} = dialog.getBoundingClientRect()

    const baseWidth = clamp(Math.round(target ? target.width * scale : width), 1, 16)
    const idx = inkColors.indexOf(target?.color ?? color)
    mixBox.hidden = false
    mixBox.inert = false
    if (!opening.x) mixBox.style.opacity = 0
    const layout = button ? placement(dialog, button, mixBox, opening, wake) : null
    const a = {
      layout,
      x: clamp(p.x - 119, 9, innerWidth - 247),
      y: clamp(p.y > 150 ? p.y - 126 : p.y + 35, 8, innerHeight - 100),
      p,
      target,
      width: baseWidth,
      baseWidth,
      idx,
      first: idx,
      held,
      origColor: color,
      origWidth: width,
      prev: target && {color: target.color, width: target.width},
      step: 0
    }
    tuning = paintMix = a
    snap(ticker, idx)
    snap(weight, baseWidth)
    snap(elastic, 0)
    snap(pulse, 0)
    inks.forEach((b, i) => {
      snap(b.s, 0)
      snap(b.lift, Number(i === idx))
    })
    brush.color = inkColors[idx]
    brush.width = baseWidth
    controls()
    wake()
    return layout
  }
  function changeInk(idx, w) {
    const a = tuning
    if (!a) return
    idx = ((idx % 6) + 6) % 6
    if (idx !== a.idx) pulse.v = 4
    if (a.width === w && idx === a.idx) return
    a.width = brush.width = w
    a.idx = idx
    brush.color = inkColors[idx]
    if (a.target) {
      a.target.color = brush.color
      a.target.width = w / brush.scale
      renderInk()
    }
    controls()
    wake()
  }
  function dragMix(p) {
    const a = tuning
    if (!a?.held) return
    const dx = p.x - a.p.x,
      dy = a.p.y - p.y
    if (Math.hypot(dx, dy) > 5) a.moved = true
    const steps = dx / 30
    if (Math.abs(steps - a.step) > 0.6) a.step = Math.round(steps)
    const fine = dy / 8
    if (Math.abs(fine - (a.delta || 0)) > 0.62) a.delta = Math.round(fine)
    a.bend = clamp(steps - a.step, -0.55, 0.55)
    a.over = clamp(a.baseWidth + (a.delta || 0), 1, 16) - (a.baseWidth + (a.delta || 0))
    changeInk(a.first + a.step, clamp(a.baseWidth + (a.delta || 0), 1, 16))
    wake()
  }
  function finishMix(cancel = false) {
    const a = tuning
    if (!a) return
    if (cancel) {
      brush.color = a.origColor
      brush.width = a.origWidth
      if (a.target) Object.assign(a.target, a.prev)
    } else {
      if (a.target) {
        const next = {color: a.target.color, width: a.target.width}
        if (a.prev.color !== next.color || a.prev.width !== next.width) {
          Object.assign(a.target, a.prev)
          history()
          Object.assign(a.target, next)
        }
      }
    }
    mixBox.inert = true
    tuning = mixDrag = null
    onClose()
    renderInk()
    controls()
    wake()
  }
  function releaseMix() {
    if (!tuning) return
    if (tuning.moved) finishMix()
    else {
      tuning.held = false
      wake()
    }
  }
  function adjustWidth(e) {
    const r = track.firstElementChild.getBoundingClientRect()
    changeInk(tuning.idx, 1 + Math.round(clamp((e.clientX - r.x) / r.width) * 15))
  }
  track.onpointerdown = (e) => {
    if (!tuning) return
    e.preventDefault()
    track.setPointerCapture(e.pointerId)
    mixDrag = e.pointerId
    adjustWidth(e)
  }
  track.onpointermove = (e) => {
    if (tuning && mixDrag === e.pointerId) adjustWidth(e)
  }
  track.onlostpointercapture = () => (mixDrag = null)
  track.onkeydown = (e) => {
    if (!tuning || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    e.stopPropagation()
    changeInk(tuning.idx, clamp(brush.width + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1), 1, 16))
  }
  function paintSettings() {
    const a = paintMix
    if (!a) return
    const rise = a.layout
      ? panelSpring(spring, opening, !!tuning, a.layout)
      : spring(opening, +!!tuning, tuning ? 24 : 30, tuning ? 0.75 : 0.86)
    mixBox.hidden = !tuning && rise < 0.012
    if (mixBox.hidden && !tuning) {
      connect(a.p, 0, 0)
      paintMix = null
      return
    }
    const k = clamp(rise),
      j = spring(ticker, a.idx, 34, 0.83)
    const w = spring(weight, a.width, 40, 0.82),
      bump = spring(pulse, 0, 28, 0.74)
    const bend = spring(elastic, a.held ? (a.bend || 0) * 7 : 0, 30, 0.81)
    const extra = 2 * Math.tanh((a.over || 0) * 0.3)
    mixBox.style.pointerEvents = tuning && !a.held ? 'auto' : 'none'
    if (a.layout) unfold(mixBox, a.layout, rise, connect)
    else {
      // A canvas right-drag follows the pointer, independent of the toolbar.
      connect(null, 0, 0)
      mixBox.style.transformOrigin = a.p.x - a.x + 'px ' + (a.p.y - a.y) + 'px'
      mixBox.style.transform = `translate3d(${a.x + bend * 0.4}px,${a.y + extra}px,0) scale(${0.12 + 0.88 * rise})`
      mixBox.style.opacity = clamp(rise * 1.65)
      mixBox.style.borderRadius = '24px'
    }
    track.style.opacity = beads.style.opacity = clamp((k - 0.26) / 0.62)
    inks.forEach(({el, s, lift}, i) => {
      const gap = i - j,
        delta = i - a.idx
      const up = spring(lift, Number(delta === 0), 29, 0.79)
      const spread = a.layout ? 1 - (1 - k) ** 2 : spring(s, 1, 30 - Math.abs(i - 2.5) * 2, 0.82)
      const follow = gap * Math.exp(-gap * gap * 0.66)
      el.style.transform =
        'translate3d(' +
        ((i - 2.5) * 34 * spread + 5 * follow + bend) +
        'px,' +
        -1.9 * up +
        'px,0) scale(' +
        (1 + 0.13 * up + 0.055 * Math.exp(-gap * gap) + bump * up) +
        ')'
      el.style.setProperty('--ring', clamp(up))
      el.setAttribute('aria-pressed', delta === 0)
      el.style.background = 'none'
    })
    $('taper').style.fill = inkColors[a.idx]
    const pos = clamp((w - 1) / 15) * 156
    $('length').setAttribute('width', pos)
    $('knob').style.transform = 'translateX(' + pos + 'px)'
    $('knob').firstChild.style.cssText =
      'width:' +
      Math.max(2, w * 0.88) +
      'px;height:' +
      Math.max(2, w * 0.88) +
      'px;background:' +
      inkColors[a.idx] +
      ';box-shadow:0 0 0 .5px #17243226'
    track.lastChild.textContent = a.width + ' px'
    track.setAttribute('aria-valuenow', a.width)
    if (!a.layout && !a.target && inside(a.p)) {
      const c = inkColors[a.idx]
      f.save()
      f.globalAlpha = k
      shadow(0.15, 4, 1)
      disk(a.p.x, a.p.y, 3 + w * 0.5, '#fff')
      shadow(0, 0, 0)
      disk(a.p.x, a.p.y, Math.max(0.6, w * 0.5), c)
      f.restore()
    }
  }

  return {
    mixBox,
    beginMix,
    finishMix,
    releaseMix,
    dragMix,
    paintSettings,
    get current() {
      return tuning
    }
  }
}
