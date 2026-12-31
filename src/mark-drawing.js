import {correction} from './mark-recognize.js'
import {make} from './content.js'
import {button} from './mark-ui.js'
import {markViewport} from './mark-viewport.js'
import {gripPainter, adjustInk, adjustArrow, grips, markBounds, deleteSpot} from './mark-edit.js'
import {
  clamp,
  dist,
  between,
  trackClosure,
  fillable,
  stroke,
  infer,
  arrow,
  nearestInk,
  handleSpot as inkSpot
} from './mark-ink.js'
import {requestFrameCursor} from './mark-gestures.js'
import {brushTip} from './mark-tip.js'
import {markToolbar} from './mark-toolbar.js'
import {cropAt, cropRegion, cropSet} from './mark-crops.js'
import {pullHandle} from './mark-pull.js'
import {motion, S, snap} from './mark-motion.js'
import {inkColors, mixer} from './mark-mixer.js'

const prefs = {width: 4, color: inkColors[0], fill: false, smooth: true, pause: 300}

const colorKey = 'dsh-file-preview:brush-color'
function rememberColor(color) {
  if (prefs.color === color) return
  prefs.color = color
  try {
    localStorage.setItem(colorKey, color)
  } catch {}
}
const pauseKey = 'dsh-file-preview:recognition-pause'
const boxKey = 'dsh-file-preview:box-mode'
let preferCrop = false
try {
  const pause = Number(localStorage.getItem(pauseKey))
  if (pause >= 150 && pause <= 700) prefs.pause = pause
  const color = localStorage.getItem(colorKey)
  if (inkColors.includes(color)) prefs.color = color
  preferCrop = localStorage.getItem(boxKey) === 'crop'
} catch {}
function rememberBox(crop) {
  if (preferCrop === crop) return
  preferCrop = crop
  try {
    localStorage.setItem(boxKey, crop ? 'crop' : 'rect')
  } catch {}
}

export function brushPreview() {
  return {color: prefs.color, width: prefs.width}
}

export function drawing({
  shot,
  layer,
  main,
  bar,
  item,
  draft,
  signal,
  historyChanged,
  add,
  say,
  initial,
  entry,
  effect
}) {
  const base = shot.canvas,
    dialog = main.closest('dialog')
  const page = {w: base.width, h: base.height, marks: [], steps: []}
  layer.width = page.w
  layer.height = page.h
  const g = layer.getContext('2d'),
    figure = layer.parentElement
  const overlay = make('canvas', 'effects'),
    f = overlay.getContext('2d')
  overlay.setAttribute('aria-hidden', 'true')
  const mode = make('div')
  mode.id = 'mode'
  mode.hidden = true
  mode.setAttribute('aria-label', '切换方框或截图')
  mode.title = '向上滚动选方框，向下滚动选截图'
  mode.append(make('i'))
  const asBox = button(mode, '切换为方框', 'rect', (e) => {
    if (!e.detail) switchCrop(false)
  })
  const asCrop = button(mode, '切换为截图', 'crop', (e) => {
    if (!e.detail) switchCrop(true)
  })
  asBox.id = 'asBox'
  asCrop.id = 'asCrop'
  asBox.append('方框')
  asCrop.append('截图')
  dialog.append(overlay, mode)
  const coarse = matchMedia('(pointer:coarse)').matches
  const fx = motion(f, loop, signal)
  const {wake, spring, disk, shadow, paintCorners, again} = fx
  const brush = {...prefs},
    future = []
  let view,
    rect,
    origin,
    scale,
    space = false,
    spotCache
  let pen,
    pan,
    mouse = {x: -300, y: -300},
    pointerId,
    middle = false
  let inkDirty = false
  const shape = S(0),
    tip = S(0),
    flash = S(0)
  const hold = S(0),
    showMode = S(0),
    blend = S(0),
    dim = S(0),
    stretch = S(0),
    corners = S(0)
  let selected, chosen, adjust, slide, frameHint, dockPos, hoveredCrop, lastCrop
  const crops = cropSet()
  function send(mark) {
    if (mark?.crop && crops.added(mark)) return say('这张截图已加入对话')
    add(mark?.crop ? [mark] : undefined)
  }
  const tail = pullHandle({fx, f, coarse, signal, thumb, handleSpot, add: send})
  const palette = mixer(dialog, {...fx, f}, brush, {
    nearStroke,
    inside,
    renderInk,
    controls,
    history,
    onClose: hoverReset
  })
  const swatch = button(bar, '颜色和粗细', null, () => {
    if (palette.current && !palette.current.held) return palette.finishMix()
    showColors()
  })
  function showColors() {
    if (action()) return
    const r = swatch.getBoundingClientRect()
    return palette.beginMix(
      {x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top},
      false,
      swatch
    )
  }
  swatch.className = 'swatch'
  swatch.setAttribute('aria-controls', palette.mixBox.id)
  const weight = make('small')
  swatch.replaceChildren(make('b'), weight)
  const smooth = button(bar, '自动平滑', 'smooth', () => {
    if (action()) return
    prefs.smooth = brush.smooth = !brush.smooth
    smooth.setAttribute('aria-pressed', brush.smooth)
    delay.disabled = !brush.smooth
    wake()
  })
  smooth.setAttribute('aria-pressed', brush.smooth)
  smooth.setAttribute('aria-label', '智能识别与自动平滑')
  smooth.setAttribute('aria-description', '收笔前停顿识别图形，按 Esc 保留手绘。关闭后仍可停笔画箭头')
  const washes = new WeakMap(),
    seams = new WeakMap()
  const fill = button(bar, '填充', 'fill', () => {
    if (action()) return
    if (selected) {
      if (!fillable(selected)) return
      history()
      if (!washes.has(selected)) washes.set(selected, S(+!!selected.fill))
      selected.fill = !selected.fill
      renderInk()
    } else brush.fill = !brush.fill
    controls()
    wake()
  })
  fill.className = 'fill'
  const trash = button(dialog, '删除标记', 'clear', deleteSelected)
  trash.className = 'trash'
  trash.hidden = true
  const remove = item('取消选区', 'crop', () => {
    if (!cropBox() || action()) return
    history()
    const current = cropBox()
    page.marks = page.marks.filter((m) => m !== current)
    refresh()
  })
  const selection = make('output', 'selection'),
    measure = make('span', 'measure')
  selection.append(measure)
  bar.append(selection, make('i'))
  const undo = button(bar, '撤销', 'undo', () => moveHistory(page.steps, future))
  const redo = button(bar, '重做', 'redo', () => moveHistory(future, page.steps))
  const restore = item('恢复手绘', 'pen', () => {
    const m = selected || page.marks.at(-1)
    if (action() || !m?.form || m.crop) return
    history()
    const from = m.ease?.x ?? m.amount
    m.amount = 1 - m.amount
    m.manual = !m.amount
    m.ease = {x: from, v: 0, from, start: performance.now()}
    if (m.form.type === 'rect') m.box = m.amount ? m.form.box : undefined
    refresh(selected)
  })
  const pause = make('label', 'pause'),
    delay = make('input'),
    duration = make('output')
  delay.type = 'range'
  delay.min = 150
  delay.max = 700
  delay.step = 10
  delay.value = brush.pause
  delay.disabled = !brush.smooth
  delay.setAttribute('aria-label', '识别停顿时间')
  function displayDelay() {
    duration.textContent = brush.pause + ' ms'
    delay.setAttribute('aria-valuetext', duration.textContent)
  }
  displayDelay()
  delay.oninput = () => {
    prefs.pause = brush.pause = Number(delay.value)
    displayDelay()
  }
  delay.onchange = () => {
    try {
      localStorage.setItem(pauseKey, brush.pause)
    } catch {}
  }
  // Keep focus in the underlying live preview, as for the width slider.
  function dragDelay(e) {
    const r = delay.getBoundingClientRect()
    delay.value = 150 + Math.round(clamp((e.clientX - r.left - 6) / Math.max(1, r.width - 12)) * 55) * 10
    delay.oninput()
  }
  delay.onpointerdown = (e) => {
    if (delay.disabled || e.button !== 0) return
    e.preventDefault()
    delay.setPointerCapture(e.pointerId)
    dragDelay(e)
  }
  delay.onpointermove = (e) => {
    if (delay.hasPointerCapture(e.pointerId)) dragDelay(e)
  }
  delay.onlostpointercapture = delay.onchange
  pause.append('停顿', delay, duration)
  restore.before(pause)
  const clear = item('清空标记', 'clear', () => {
    if (action()) return
    history()
    disappearance = null
    page.marks = []
    refresh()
  })
  const batch = button(bar, '全部加入', null, () => {
    if (!action()) add(crops.batch)
  })
  batch.className = 'batch'
  const toolbar = markToolbar(bar, smooth, fx, signal)
  const viewport = markViewport(shot, main, figure, signal)

  // Only the transient UI uses pane-local CSS pixels. Ink and the export
  // region always stay in the coordinate system of the original bitmap.
  function layout() {
    origin = dialog.getBoundingClientRect()
    const r = layer.getBoundingClientRect(),
      clip = main.getBoundingClientRect()
    const x = r.left - origin.left,
      y = r.top - origin.top
    const nextScale = r.width / page.w || viewport.zoom
    if (
      view?.x !== x ||
      view?.y !== y ||
      scale !== nextScale ||
      rect.width !== clip.width ||
      rect.height !== clip.height ||
      rect.x !== clip.left - origin.left ||
      rect.y !== clip.top - origin.top
    ) {
      view = {x, y}
    }
    scale = brush.scale = nextScale
    rect = {x: clip.left - origin.left, y: clip.top - origin.top, width: clip.width, height: clip.height}
    rect.left = rect.x
    rect.top = rect.y
    rect.right = rect.x + clip.width
    rect.bottom = rect.y + clip.height
    const d = Math.min(devicePixelRatio, 2)
    const w = Math.round(origin.width * d),
      h = Math.round(origin.height * d)
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w
      overlay.height = h
      f.setTransform(d, 0, 0, d, 0, 0)
    }
    wake()
  }
  const observer = new ResizeObserver(layout)
  for (const node of [dialog, main, layer]) observer.observe(node)
  main.addEventListener('scroll', layout, {signal})
  signal.addEventListener(
    'abort',
    () => {
      observer.disconnect()
      overlay.width = 0
    },
    {once: true}
  )
  function local(e) {
    const r = dialog.getBoundingClientRect()
    return {x: e.clientX - r.left, y: e.clientY - r.top}
  }
  function toDoc(p) {
    return {x: clamp((p.x - view.x) / scale, 0, page.w), y: clamp((p.y - view.y) / scale, 0, page.h)}
  }
  function screen(p) {
    return {x: view.x + p.x * scale, y: view.y + p.y * scale}
  }
  function inside(p) {
    return p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom
  }
  function zoom(factor, e) {
    if (action() && !pan) return
    viewport.scale(factor, e)
    layout()
    updateHover(mouse)
  }
  // A wheel direction names a destination so trackpad momentum cannot toggle
  // the selection back and forth or fill the undo stack.
  function wheel(e) {
    if (e.altKey || main.inert || !e.deltaY) return
    if (e.ctrlKey || e.metaKey || middle) {
      e.preventDefault()
      e.stopPropagation()
      zoom(Math.exp(clamp(-e.deltaY * 0.002, -0.4, 0.4)), e)
      return
    }
    const box = pen?.rectTool ? pen : chosen
    if (!box || (action() && box !== pen) || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    e.preventDefault()
    e.stopPropagation()
    const crop = e.deltaY > 0
    if (crop === !!box.crop) return
    if (box === pen) {
      pen.crop = crop
      renderInk()
    } else switchCrop(crop)
  }
  for (const el of [main, mode]) el.addEventListener('wheel', wheel, {passive: false, signal})
  function controls() {
    undo.disabled = !page.steps.length
    redo.disabled = !future.length
    clear.disabled = !page.marks.length
    const candidate = selected || page.marks.at(-1)
    restore.hidden =
      !candidate?.form || candidate.crop || candidate.form.type === 'arrow' || (!candidate.amount && !candidate.manual)
    if (!restore.hidden) {
      const label = candidate.amount ? '恢复手绘' : '应用识别'
      restore.querySelector('span').textContent = restore.title = label
      restore.setAttribute('aria-label', label)
    }
    swatch.setAttribute('aria-expanded', !!palette.current)
    swatch.style.setProperty('--paint', brush.color)
    weight.textContent = brush.width + ' px'
    fill.disabled = !!selected && !fillable(selected)
    fill.setAttribute('aria-pressed', selected ? !fill.disabled && !!selected.fill : brush.fill)
    fill.setAttribute('aria-label', selected ? '填充选中图形' : '填充新画的闭合图形')
    crops.sync(page.marks)
    if (!crops.list.includes(hoveredCrop)) hoveredCrop = null
    if (!action()) updateHover(mouse)
    historyChanged(
      undo.disabled,
      redo.disabled,
      !page.marks.length,
      !!crops.list.length,
      !!crops.list.length && !crops.pending.length
    )
    batch.hidden = crops.list.length < 2
    batch.disabled = !crops.pending.length
    const label = crops.picking ? '加入所选' : crops.pending.length < crops.list.length ? '加入剩余' : '全部加入'
    batch.textContent = label + ' ' + crops.batch.length
    batch.setAttribute('aria-label', batch.textContent + ' 张截图')
    batch.title = '加入多张截图（按住 Shift 点击＋可多选）'
    const crop = cropBox()?.box
    remove.hidden = selection.hidden = !crop
    measure.textContent = crop ? Math.round(crop.w) + ' × ' + Math.round(crop.h) : ''
    if (!palette.current) {
      rememberColor(brush.color)
      Object.assign(prefs, {width: brush.width, fill: brush.fill})
    }
  }
  function snapshot() {
    // Point arrays and box bounds are replaced, never edited in place.
    return {marks: page.marks.map(({ease, ...m}) => m), index: page.marks.indexOf(selected)}
  }
  function history(previous = snapshot()) {
    page.steps.push(previous)
    future.length = 0
    if (page.steps.length > 80) page.steps.shift()
  }
  function moveHistory(from, to) {
    if (action() || !from.length) return
    to.push(snapshot())
    const {marks, index} = from.pop()
    transition(page.marks, marks)
    page.marks = marks
    refresh(marks[index])
  }
  let disappearance
  function transition(before, after) {
    const restore = after.length > before.length
    const [larger, smaller] = restore ? [after, before] : [before, after]
    const points = new Set(smaller.map((m) => m.pts))
    const m = larger.length === smaller.length + 1 && larger.find((m) => !points.has(m.pts))
    if (!m || m.crop) {
      disappearance = null
      return
    }
    const amount = disappearance?.m.pts === m.pts ? disappearance.amount : S(restore ? 0 : 1)
    disappearance = {m, amount, restore}
  }
  function deleteSelected() {
    if (!selected || action() || main.inert) return
    history()
    const next = page.marks.filter((m) => m !== selected)
    transition(page.marks, next)
    page.marks = next
    refresh()
  }
  function refresh(m) {
    selectMark(m || null)
    hoverReset()
    renderInk()
    controls()
  }
  function renderInk() {
    inkDirty = true
    wake()
  }
  function paint(final = false) {
    g.clearRect(0, 0, page.w, page.h)
    for (const m of page.marks) {
      if (final) stroke(g, m)
      else if (!disappearance?.restore || disappearance.m !== m)
        stroke(g, m, m.ease?.x ?? m.amount, m === chosen ? blend.x : +!!m.crop, seams.get(m)?.x, washes.get(m)?.x)
    }
    if (!final && disappearance) {
      const {m, amount} = disappearance
      const {x, y, w, h} = markBounds(m),
        k = 0.92 + 0.08 * amount.x
      g.save()
      g.globalAlpha = clamp(amount.x)
      g.translate((x + w / 2) * (1 - k), (y + h / 2) * (1 - k))
      g.scale(k, k)
      stroke(g, m)
      g.restore()
    }
    if (pen && (pen.began || pen.rectTool || (!pen.entry && !tapTarget && !priorSelection)))
      stroke(g, pen, shape.x, pen.rectTool ? blend.x : 0, seams.get(pen)?.x)
    inkDirty = false
  }
  function obstructed(p) {
    if (trashPos && dist(p, trashPos) < 34) return true
    if (selected && grips(selected, bounds(markBounds(selected)), screen).some((q) => dist(q, p) < 25)) return true
    if (
      chosen &&
      dockPos &&
      p.x > dockPos.x - 18 &&
      p.x < dockPos.x + 164 &&
      p.y > dockPos.y - 18 &&
      p.y < dockPos.y + 54
    )
      return true
    return toolbar.contains(p)
  }
  function handleSpot() {
    if (!page.marks.length) return
    if (crops.list.length) return hoveredCrop && frameSpot(hoveredCrop)
    if (spotCache?.view !== view) {
      const hit = inside(mouse) && nearestInk(page.marks, toDoc(mouse), scale)
      const result =
        chosen && (!hit || hit.m === chosen)
          ? frameSpot()
          : inkSpot(base, page.marks, view, rect, screen, scale, hit, obstructed)
      spotCache = {view, result}
    }
    const spot = spotCache.result
    return draft && spot ? {...spot, checked: true} : spot
  }
  // Keep a clear path from the ink to the button. Moving towards the
  // button must not push it further along the line.
  function updateHover(p) {
    if (!crops.list.length) {
      hoveredCrop = null
      return
    }
    hoveredCrop = inside(p) ? cropAt(crops.list, toDoc(p), scale) : null
    if (hoveredCrop) lastCrop = hoveredCrop
  }
  function followMark(p) {
    if (crops.list.length) {
      updateHover(p)
      return
    }
    if (!page.marks.length || !inside(p) || tail.hit(p)) return
    const hit = nearestInk(page.marks, toDoc(p), scale)
    if (!hit) return
    const old = spotCache?.view === view && spotCache.result
    const a = screen(hit.anchor)
    if (old && old.mark === hit.m && (dist(a, old.a) < 9 || (hit.interior && dist(p, old.q) < 55))) return
    let result
    if (old && old.mark === hit.m) {
      const q = {x: a.x + old.q.x - old.a.x, y: a.y + old.q.y - old.a.y}
      if (
        q.x >= rect.left + 18 &&
        q.x <= rect.right - 18 &&
        q.y >= rect.top + 18 &&
        q.y <= rect.bottom - 18 &&
        !obstructed(q) &&
        !nearestInk(page.marks, toDoc(q), scale)
      )
        result = {...old, a, q, docked: false}
    }
    result ||= inkSpot(base, page.marks, view, rect, screen, scale, hit, obstructed)
    spotCache = {view, result}
  }
  function action() {
    return !!(pen || tail.busy || pan || adjust || slide || palette.current)
  }
  function cropBox() {
    return hoveredCrop || (crops.list.includes(lastCrop) && lastCrop) || (chosen?.crop && chosen) || crops.list.at(-1)
  }
  function selectMark(m) {
    if (m && selected !== m) {
      trashPos = null
      snap(reveal, 0)
      snap(liftTrash, 0)
    }
    selected = m
    if (!m?.box) m = null
    if (chosen !== m) {
      snap(showMode, 0)
      snap(corners, 0)
    }
    chosen = m
    if (m?.crop) lastCrop = m
    spotCache = null
    if (m) {
      snap(blend, +!!m.crop)
      snap(stretch, 0)
    }
  }
  function boxRect(a, b) {
    const x = clamp(Math.min(a.x, b.x), 0, page.w),
      y = clamp(Math.min(a.y, b.y), 0, page.h)
    return {x, y, w: clamp(Math.max(a.x, b.x), 0, page.w) - x, h: clamp(Math.max(a.y, b.y), 0, page.h) - y}
  }
  function placeBox(m, b) {
    m.box = b
    const {x, y, w, h} = b
    m.pts = [
      {x, y},
      {x: x + w, y},
      {x: x + w, y: y + h},
      {x, y: y + h},
      {x, y},
      {x: x + w, y: y + h}
    ]
    spotCache = null
  }
  function bounds(b) {
    const a = screen(b)
    return {x: a.x, y: a.y, w: b.w * scale, h: b.h * scale}
  }
  function arm(p) {
    p.crop = preferCrop
    snap(blend, +preferCrop)
    p.rectTool = true
    p.pts.length = 1
    placeBox(p, boxRect(p.pts[0], p.pts[0]))
  }
  function dragRect(m, q) {
    const from = m.pts[0]
    const orig = m.origin || from
    m.origin = orig
    placeBox(m, boxRect(orig, q))
  }
  function editHit(p, hit = nearestInk(page.marks, toDoc(p), scale)?.m) {
    if (!selected) return
    const b = bounds(markBounds(selected))
    const grip = grips(selected, b, screen).find((q) => dist(q, p) < (coarse ? 14 : 9))
    if (grip) return {m: selected, edge: grip.edge}
    if (hit === selected) return {m: selected, edge: 'move'}
  }
  function beginAdjust(hit, p) {
    const m = hit.m
    adjust = {...hit, orig: markBounds(m), source: {...m}, start: p}
    hoverReset()
  }
  function hoverReset() {
    spotCache = null
    tail.reset()
  }
  function adjustFrame(p) {
    const {m, orig: b, start, edge} = adjust
    const dx = (p.x - start.x) / scale,
      dy = (p.y - start.y) / scale
    if (!adjust.moved && dist(p, start) < 2) return
    if (!adjust.moved) {
      adjust.previous = snapshot()
      adjust.moved = true
    }
    let {x, y, w, h} = b
    if (edge === 'start' || edge === 'end') {
      adjustArrow(m, adjust.source, edge, dx, dy, page, scale)
      renderInk()
      return
    }
    if (edge === 'move') {
      x = clamp(x + dx, 0, page.w - w)
      y = clamp(y + dy, 0, page.h - h)
    } else {
      const minW = Math.min(16 / scale, w),
        minH = Math.min(16 / scale, h)
      if (edge.endsWith('e')) w = clamp(w + dx, minW, page.w - x)
      else {
        x = clamp(x + dx, 0, b.x + w - minW)
        w = b.x + w - x
      }
      if (edge.startsWith('s')) h = clamp(h + dy, minH, page.h - y)
      else {
        y = clamp(y + dy, 0, b.y + h - minH)
        h = b.y + h - y
      }
    }
    if (edge !== 'move') {
      if (!b.w) {
        x = b.x
        w = 0
      }
      if (!b.h) {
        y = b.y
        h = 0
      }
      if (!b.w && !b.h) {
        const growth = (edge.endsWith('e') ? dx : -dx) + (edge.startsWith('s') ? dy : -dy)
        m.width = clamp(adjust.source.width + growth, 1 / scale, 32 / scale)
      }
    }
    if (m.box && !m.form) placeBox(m, {x, y, w, h})
    else adjustInk(m, adjust.source, b, {x, y, w, h})
    renderInk()
    wake()
  }
  function finishAdjust(cancel) {
    if (adjust.moved) {
      if (cancel) Object.assign(adjust.m, adjust.source)
      else history(adjust.previous)
    }
    adjust = null
    renderInk()
    hoverReset()
    controls()
  }
  function switchCrop(crop) {
    if (!chosen) return
    rememberBox(crop)
    if (!!chosen.crop !== crop) {
      history()
      chosen.crop = crop
      if (crop) lastCrop = chosen
      stretch.v = 2.8
    }
    slide = null
    spotCache = null
    renderInk()
    controls()
  }
  function beginSlide(p) {
    if (!chosen || action()) return
    slide = {start: p, base: +!!chosen.crop, value: +!!chosen.crop}
    wake()
  }
  function moveSlide(p) {
    if (!slide) return
    const dx = p.x - slide.start.x
    if (Math.abs(dx) > 4) slide.moved = true
    const raw = slide.base + dx / 68,
      extra = raw - clamp(raw)
    slide.value = clamp(raw) + extra / (1 + 10 * Math.abs(extra))
    wake()
  }
  function endSlide(p) {
    if (!slide) return
    const want = slide.moved ? slide.value > 0.5 : p.x > dockPos.x + 73
    switchCrop(want)
  }
  mode.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    beginSlide(local(e))
    if (slide) mode.setPointerCapture(e.pointerId)
  }
  mode.onpointermove = (e) => {
    if (slide) moveSlide(local(e))
  }
  mode.onpointerup = (e) => {
    if (slide) endSlide(local(e))
  }
  mode.onlostpointercapture = () => {
    if (slide) {
      slide = null
      wake()
    }
  }
  function frameDock(m) {
    const b = bounds(m.box),
      pad = 12
    const l = Math.max(rect.left, b.x),
      r = Math.min(rect.right, b.x + b.w)
    const t = Math.max(rect.top, b.y),
      bot = Math.min(rect.bottom, b.y + b.h)
    if (l >= r || t >= bot) return
    const start = clamp(r - 177, rect.left + 5, Math.max(rect.left + 5, rect.right - 193))
    const lower = bot + 52 < rect.bottom && (dialog.classList.contains('side') || bot + 112 < origin.height)
    const y = lower ? bot + pad : t - 52 > rect.top ? t - pad - 36 : bot - 48
    return {
      x: start,
      y: clamp(y, rect.top + 2, rect.bottom - 38),
      q: {x: start + 169, y: clamp(y + 18, rect.top + 18, rect.bottom - 18)},
      a: {x: r, y: lower ? bot : t - 52 > rect.top ? t : bot}
    }
  }
  function frameSpot(mark = chosen) {
    const pos = frameDock(mark)
    if (!pos) return
    if (mark.crop) {
      const b = bounds(mark.box)
      const l = Math.max(rect.left, b.x),
        r = Math.min(rect.right, b.x + b.w)
      const t = Math.max(rect.top, b.y),
        bottom = Math.min(rect.bottom, b.y + b.h)
      const dx = Math.min(23, (r - l) / 2),
        dy = Math.min(23, (bottom - t) / 2)
      const candidates = [
        {x: r - dx, y: t + dy},
        {x: l + dx, y: t + dy},
        {x: r - dx, y: bottom - dy},
        {x: l + dx, y: bottom - dy}
      ]
      pos.q = candidates.find((p) => !obstructed(p) && cropAt(crops.list, toDoc(p), scale) === mark) || candidates[0]
      pos.a = {x: r, y: t}
    }
    const done = crops.added(mark),
      picked = mark.crop && crops.selected(mark)
    return {
      a: pos.a,
      q: pos.q,
      color: done ? '#16835e' : picked ? '#2563eb' : mark.color,
      mark,
      docked: true,
      checked: done || picked
    }
  }
  let sizeBadge
  function frameFX() {
    sizeBadge = null
    const current = pen?.rectTool ? pen : chosen
    const target = slide ? slide.value : +!!current?.crop
    const old = blend.x,
      amount = spring(blend, target, slide ? 47 : 25, slide ? 0.92 : 0.78)
    if (current && amount !== old) renderInk()
    const regions = crops.list.filter((m) => m !== current)
    const fade = spring(dim, regions.length ? 1 : current ? clamp(amount) : 0, 23, 0.91)
    if (current && amount > 0.002) regions.push(current)
    if (regions.length && fade > 0.002) {
      f.save()
      f.beginPath()
      f.rect(rect.x, rect.y, rect.width, rect.height)
      f.clip()
      // Cut holes out of the UI canvas only. Overlapping selections form a
      // union, never a dark intersection or a change to the original pixels.
      f.fillStyle = 'rgba(12,21,32,' + clamp(fade) * 0.43 + ')'
      f.fillRect(rect.x, rect.y, rect.width, rect.height)
      for (const mark of regions) {
        const r = bounds(mark.box)
        f.clearRect(r.x, r.y, r.w, r.h)
      }
      for (const mark of regions) {
        const r = bounds(mark.box)
        f.globalAlpha = clamp(fade) * (mark === current ? clamp(amount) : 1)
        f.strokeStyle = crops.added(mark) ? '#63eab8' : crops.selected(mark) ? '#66abff' : 'white'
        f.lineWidth = mark === hoveredCrop || crops.selected(mark) ? 2.2 : 1.35
        f.strokeRect(r.x, r.y, r.w, r.h)
        if (crops.list.length > 1 && r.w > 48 && r.h > 28) {
          const index = crops.list.indexOf(mark)
          if (index < 0) continue
          const done = crops.added(mark),
            picked = crops.selected(mark)
          const text = (done || picked ? '✓ ' : '') + (index + 1)
          f.font = '600 11px system-ui'
          const w = f.measureText(text).width + 14
          f.fillStyle = done ? '#16835e' : picked ? '#2563eb' : '#182132bf'
          f.beginPath()
          f.roundRect(r.x + 6, r.y + 6, w, 19, 9.5)
          f.fill()
          f.fillStyle = 'white'
          f.fillText(text, r.x + 13, r.y + 19)
        }
      }
      f.restore()
    }
    const visible = chosen && !pan && !pen && !tail.busy && !palette.current
    const s = spring(showMode, visible && !adjust ? 1 : 0, visible ? 25 : 38, 0.81)
    const k = spring(corners, visible || adjust ? 1 : 0, 26, 0.8)
    if (visible || adjust) frameHint = chosen
    if (frameHint && k > 0.003) {
      const r = bounds(frameHint.box)
      f.save()
      f.beginPath()
      f.rect(rect.x - 4, rect.y - 4, rect.width + 8, rect.height + 8)
      f.clip()
      paintCorners(r, 0.6 + 0.44 * clamp(amount), k * (0.34 + 0.66 * clamp(amount)))
      if ((amount > 0.02 || adjust) && r.w > 65) {
        const text = Math.round(frameHint.box.w) + ' × ' + Math.round(frameHint.box.h)
        f.font = '500 11px -apple-system,sans-serif'
        const w = f.measureText(text).width + 16,
          x = clamp(r.x, rect.left, rect.right - w - 4),
          y = clamp(r.y - 29, rect.top + 4, rect.bottom - 24)
        f.globalAlpha = clamp(k * (adjust ? 1 : amount))
        sizeBadge = {x, y, w}
        f.fillStyle = '#202832cf'
        f.beginPath()
        f.roundRect(x, y, w, 21, 7)
        f.fill()
        f.fillStyle = '#fff'
        f.fillText(text, x + 8, y + 14)
      }
      f.restore()
    }
    if (chosen) dockPos = frameDock(chosen)
    mode.hidden = !(dockPos && s > 0.01)
    if (!mode.hidden) {
      mode.style.pointerEvents = visible && !adjust ? 'auto' : 'none'
      mode.style.transform =
        'translate3d(' + dockPos.x + 'px,' + (dockPos.y - 7 * (1 - s)) + 'px,0) scale(' + (1 - 0.16 * (1 - s)) + ')'
      mode.style.opacity = clamp(s * 1.4)
      const pulse = spring(stretch, 0, 21, 0.79)
      mode.firstChild.style.transform =
        'translateX(' +
        amount * 69 +
        'px) scale(' +
        (1 + Math.min(0.13, Math.abs(blend.v) * 0.012) + pulse) +
        ',' +
        (1 - pulse * 0.45) +
        ')'
      asBox.setAttribute('aria-pressed', amount < 0.5)
      asCrop.setAttribute('aria-pressed', amount >= 0.5)
    }
  }
  function holdFX() {
    const k = spring(hold, pen?.rectTool ? 1 : 0, 31, 0.72)
    if (!pen?.rectTool) return
    const b = bounds(pen.box)
    if (b.w < 8 && b.h < 8) {
      const p = screen(pen.origin || pen.pts[0]),
        r = 11 * k
      paintCorners({x: p.x - r, y: p.y - r, w: r * 2, h: r * 2}, 0.5, k)
      disk(p.x, p.y, 3, brush.color)
    } else paintCorners(b, 0.64, k * 0.9)
  }
  function nearStroke(p) {
    return nearestInk(page.marks, toDoc(p), scale, false)?.m
  }
  let tapTarget, priorSelection
  function startInk(p, now) {
    tapTarget = nearestInk(page.marks, toDoc(p), scale)?.m
    priorSelection = selected
    snap(shape, 0)
    snap(magnet, 0)
    selectMark(null)
    pen = {
      fill: brush.fill,
      pts: [toDoc(p)],
      width: brush.width / scale,
      color: brush.color,
      still: now,
      from: p,
      start: p,
      created: now
    }
    renderInk()
    wake()
  }
  function trace(p, now) {
    const q = toDoc(p),
      m = pen
    checkHold(now)
    if (m.rectTool) {
      dragRect(m, q)
      renderInk()
      wake()
      return
    }
    if (!m.began && dist(p, m.start) > 4) {
      m.began = true
      entry?.stop()
    }
    // Once a straight stroke snaps, keep the original anchor. Only this
    // gesture becomes an arrow, even if the pointer reverses direction.
    if (m.form?.type === 'arrow') {
      if (!dist(m.pts.at(-1), q)) return
      m.pts = [m.pts[0], q]
      m.form = arrow(m.pts)
      renderInk()
      return
    }
    if (dist(q, m.pts.at(-1)) * scale < 0.65) return
    if (m.form && !m.resuming && dist(p, m.from) < 7) return
    if (m.form) {
      // Keep the unaltered samples. Resume the same stroke with no jump.
      if (!m.form.closed) m.form.pts.push(q)
      m.resuming = true
    }
    if (dist(p, m.from) > 2.4) {
      m.still = now
      m.from = p
      m.checked = false
    }
    const closed = !!m.closed
    trackClosure(m, q, scale)
    if (m.closed !== closed && !seams.has(m)) seams.set(m, S(+closed))
    m.pts.push(q)
    renderInk()
    wake()
  }
  function springCopy(o) {
    return {x: o.x, v: o.v}
  }
  function endInk(cancel = false) {
    if (!pen) return
    if (!cancel && (tapTarget || priorSelection) && (!pen.began || pen.rectTool) && dist(mouse, pen.start) < 4) {
      selectMark(tapTarget || null)
      cancel = true
    } else if (cancel) selectMark(priorSelection)
    tapTarget = priorSelection = null
    if (pen.entry && !pen.began && !pen.box) {
      if (!cancel) hint()
      cancel = true
    }
    if (!cancel && pen.form?.type === 'arrow' && pen.form.chord * scale < 3) cancel = true
    if (!cancel && pen.box && Math.min(pen.box.w, pen.box.h) * scale < 9) cancel = true
    if (!cancel) {
      history()
      if (pen.form && !pen.resuming) {
        pen.amount = 1
        pen.ease = {...springCopy(shape), start: pen.snappedAt, from: 0}
      } else if (pen.form && shape.x > 0.01) {
        pen.amount = 0
        pen.ease = springCopy(shape)
      } else delete pen.form
      if (pen.amount && pen.form?.type === 'rect') pen.box = pen.form.box
      if (pen.rectTool) rememberBox(!!pen.crop)
      if (pen.crop) lastCrop = pen
      page.marks.push(pen)
      if (pen.box) {
        selectMark(pen)
      }
    }

    pen = null
    snap(shape, 0)
    tail.reset(true)
    renderInk()
    controls()
    wake()
  }

  function checkHold(now) {
    if (!pen || pen.rectTool) return
    if (!pen.began && now - pen.created >= 260) {
      entry?.stop()
      arm(pen)
      renderInk()
    } else if (
      pen.began &&
      !pen.keep &&
      !pen.checked &&
      now - pen.still >= (brush.smooth ? brush.pause : 300) &&
      !pen.resuming
    ) {
      pen.form = infer(pen.pts, scale, brush.smooth)
      pen.checked = true
      if (!brush.smooth && pen.form?.type !== 'arrow') delete pen.form
      if (pen.form) {
        if (pen.form.type !== 'arrow') pen.snappedAt = now
        snap(flash, 1)
      }
    }
  }
  function thumb(mark) {
    const {x, y, w, h} = cropRegion(mark?.crop ? mark : cropBox()) || {x: 0, y: 0, w: page.w, h: page.h}
    const c = make('canvas'),
      ratio = Math.min(1, 228 / w, 172 / h)
    c.width = Math.max(1, Math.round(w * ratio))
    c.height = Math.max(1, Math.round(h * ratio))
    const ctx = c.getContext('2d')
    ctx.drawImage(base, x, y, w, h, 0, 0, c.width, c.height)
    ctx.scale(c.width / w, c.height / h)
    ctx.translate(-x, -y)
    for (const m of page.marks) stroke(ctx, m)
    return {c, ratio: h / w}
  }
  const reveal = S(0),
    liftTrash = S(0),
    magnet = S(0),
    glow = S(0)
  const paintGrips = gripPainter(f, fx)
  let hoverInk, lastGlow, trashPos, gripMark
  function selectionFX() {
    const ready = !returning && !action() && !space && inside(mouse)
    hoverInk = ready && !tail.hovered ? nearestInk(page.marks, toDoc(mouse), scale)?.m : null
    if (hoverInk && hoverInk !== lastGlow) {
      lastGlow = hoverInk
      snap(glow, 0)
    }
    const light = spring(glow, hoverInk ? 1 : 0, 30)
    if (lastGlow && !lastGlow.crop && light > 0.01 && page.marks.includes(lastGlow)) {
      f.save()
      f.beginPath()
      f.rect(rect.x, rect.y, rect.width, rect.height)
      f.clip()
      f.translate(view.x, view.y)
      f.scale(scale, scale)
      f.globalAlpha = 0.12 * clamp(light)
      stroke(f, {...lastGlow, width: lastGlow.width + 7 / scale, fill: false})
      f.restore()
    }
    const show = selected && (!action() || adjust || slide)
    const t = spring(reveal, show ? 1 : 0, 25, 0.73)
    if (show) gripMark = selected
    else if (t <= 0.003) gripMark = null
    if (gripMark && t > 0.003) {
      const b = bounds(markBounds(gripMark))
      const dots = grips(gripMark, b, screen)
      paintGrips(gripMark, b, dots, t, ready && mouse, adjust)
      if (show && !adjust) {
        const l = Math.max(b.x, rect.left),
          r = Math.min(b.x + b.w, rect.right)
        const top = Math.max(b.y, rect.top),
          bottom = Math.min(b.y + b.h, rect.bottom)
        trashPos = null
        if (l <= r && top <= bottom) {
          trashPos = deleteSpot(l, r, top, bottom, rect, obstructed, sizeBadge)
        }
      }
    }
    const visible = show && !adjust && !slide && trashPos
    const k = spring(liftTrash, visible ? 1 : 0, 24, 0.76)
    trash.hidden = !trashPos || k < 0.01
    if (!trash.hidden) {
      trash.style.pointerEvents = visible ? 'auto' : 'none'
      trash.style.opacity = clamp(k)
      trash.style.transform = `translate3d(${trashPos.x - 14}px,${trashPos.y - 14 + 5 * (1 - k)}px,0) scale(${0.6 + 0.4 * k})`
    } else if (!show) trashPos = null
  }
  function seamFX() {
    const t = spring(magnet, pen?.approach ? 1 : 0, 28, 0.76)
    if (!pen || t < 0.01) return
    const p = screen(pen.pts[0]),
      seal = seams.get(pen)?.x ?? +!!pen.closed
    f.save()
    f.globalAlpha = 0.18 * clamp(t)
    disk(p.x, p.y, (11 - 4 * seal) * t, pen.color)
    f.globalAlpha = clamp(t)
    disk(p.x, p.y, (4 + seal) * t, 'white')
    disk(p.x, p.y, (2.6 + seal) * t, pen.color)
    f.restore()
  }
  const returnTip = brushTip(dialog, signal, true, effect)
  let departing = false
  signal.addEventListener('abort', () => rememberColor(brush.color), {once: true})
  function updateReturnTip() {
    if (departing) return
    if (!returning || action() || !inside(mouse)) return returnTip.hide()
    returnTip.show({clientX: origin.left + mouse.x, clientY: origin.top + mouse.y}, layer, brush)
  }
  const cursorThreshold = 0.45
  let returning = false,
    nativeCursor = 'default',
    resuming = false
  function setNativeCursor(style) {
    if (!returning) return
    const next = style && style !== 'auto' && style !== 'none' ? style : 'default'
    if (nativeCursor !== next) {
      nativeCursor = next
      wake()
    }
  }
  function readCursor() {
    if (shot.target.matches('iframe.site')) {
      if (inside(mouse)) requestFrameCursor(shot.target, origin.left + mouse.x, origin.top + mouse.y)
    } else setNativeCursor(getComputedStyle(shot.target).cursor)
  }
  function nib() {
    const w = spring(
      tip,
      Number(
        inside(mouse) &&
          (!returning || pen) &&
          !palette.current &&
          !space &&
          !slide &&
          !adjust &&
          !pen?.rectTool &&
          !tail.busy &&
          !tail.hovered &&
          !hoverInk &&
          (pen || !editHit(mouse, hoverInk)) &&
          !pan
      ),
      38,
      0.72
    )
    if (resuming && (w >= cursorThreshold || hoverInk || action() || !inside(mouse))) resuming = false
    if (w < 0.02 || entry?.active || returnTip.animated || departing) return
    const p = pen?.approach ? between(mouse, screen(pen.pts[0]), seams.get(pen)?.x ?? +!!pen.closed) : mouse
    f.save()
    f.globalAlpha = clamp(w)
    if (pen) {
      disk(p.x, p.y, Math.max(1.8, brush.width * 0.5), brush.color)
      const dt = performance.now() - pen.still
      if (brush.smooth && !pen.keep && !pen.form && pen.pts.length > 3 && dt > 100 && dt < brush.pause) {
        f.beginPath()
        f.arc(p.x, p.y, 8, -Math.PI * 0.5, Math.PI * ((2 * (dt - 100)) / (brush.pause - 100) - 0.5))
        f.lineWidth = 1.6
        f.strokeStyle = brush.color
        f.stroke()
      }
    } else {
      shadow(0.19, 4, 1)
      disk(p.x, p.y, (Math.max(2, brush.width * 0.55) + 1.55) * w, '#fff')
      shadow(0, 0, 0)
      disk(p.x, p.y, Math.max(2, brush.width * 0.55) * w, brush.color)
    }
    f.restore()
  }
  function animateInk(map, m, target, speed) {
    const value = map.get(m)
    if (!value) return
    spring(value, target, speed, 0.84)
    if (value.x === target && !value.v) map.delete(m)
    renderInk()
  }
  function morph(value, start, now, from = 0, to = 1) {
    const t = fx.media.matches ? 1 : correction(now - start)
    snap(value, from + (to - from) * t)
    if (t !== 1) again()
    return value.x
  }
  function loop(now) {
    f.clearRect(0, 0, origin.width, origin.height)
    checkHold(now)
    if (pen && !pen.rectTool) {
      const prev = shape.x
      const t =
        pen.form && pen.snappedAt != null && !pen.resuming
          ? morph(shape, pen.snappedAt, now)
          : spring(shape, pen.form && !pen.resuming ? 1 : 0, pen.resuming ? 42 : 25, 0.78)
      if (pen.resuming && t < 0.001) {
        delete pen.form
        delete pen.snappedAt
        pen.resuming = false
        snap(shape, 0)
      }
      if (prev !== t) renderInk()
      if (!pen.checked && !pen.keep) again()
      const pulse = spring(flash, 0, 16, 0.82)
      if (pulse > 0.02) {
        f.beginPath()
        f.arc(mouse.x, mouse.y, Math.max(0, 16 - 10 * pulse), 0, Math.PI * 2)
        f.strokeStyle = pen.color
        f.lineWidth = 1.6
        f.globalAlpha = clamp(pulse)
        f.stroke()
        f.globalAlpha = 1
      }
    }
    for (const m of page.marks) {
      if (m.ease) {
        if (m.ease.start != null) morph(m.ease, m.ease.start, now, m.ease.from, m.amount)
        else spring(m.ease, m.amount, m.amount ? 25 : 42, 0.8)
        if (m.ease.x === m.amount && m.ease.v === 0) {
          delete m.ease
          if (!m.amount && !m.manual) delete m.form
        }
        renderInk()
      }
      animateInk(seams, m, +!!m.closed, 32)
      animateInk(washes, m, +!!m.fill, 21)
    }
    if (pen) animateInk(seams, pen, +!!pen.closed, 32)
    if (disappearance) {
      const target = +!!disappearance.restore
      spring(disappearance.amount, target, 26, 0.82)
      if (disappearance.amount.x === target && !disappearance.amount.v) disappearance = null
      renderInk()
    }
    toolbar.draw()
    frameFX()
    selectionFX()
    holdFX()
    tail.draw(mouse, !action() && !returning, now)
    if (inkDirty && !main.inert) paint()
    seamFX()
    nib()
    palette.paintSettings()
    let title = ''
    if (tail.hovered) {
      if (hoveredCrop && crops.added(hoveredCrop)) title = '这张截图已加入对话'
      else if (crops.picking) title = '点击切换选择，再点「加入所选」'
      else if (crops.list.length > 1) title = '点击加入此截图，Shift 点击多选'
      else if (draft && !crops.list.length) title = '点击保存到草稿，替换当前图片'
      else title = '点击加入对话，拖出预览，拉回取消'
    }
    if (layer.title !== title) layer.title = title
    layer.style.cursor = cursor()
  }
  function cursor() {
    if (departing || returnTip.animated) return 'none'
    if (returning && !action()) return tip.x < cursorThreshold ? nativeCursor : 'none'
    if (resuming) return nativeCursor
    if (palette.current) return 'default'
    if (adjust || tail.dragging || pan) return 'grabbing'
    if (tail.hovered) return 'pointer'
    if (space) return 'grab'
    const edge = !pen && editHit(mouse, hoverInk)?.edge
    if (edge === 'start' || edge === 'end') return 'crosshair'
    if (edge) return edge === 'move' ? edge : edge + '-resize'
    if (!pen && hoverInk) return 'pointer'
    return 'none'
  }
  function move(e, now = performance.now()) {
    if (pointerId != null && e.pointerId !== pointerId) return
    const p = local(e)
    mouse = p
    if (entry?.active) entry.move(e)
    if (returning) updateReturnTip()
    if (palette.current?.held) palette.dragMix(p)
    else if (adjust) adjustFrame(p)
    else if (pan) {
      viewport.pan(pan.x - p.x, pan.y - p.y)
      pan = p
      layout()
    } else if (pen) {
      for (const q of e.getCoalescedEvents?.() || []) trace(local(q), now)
      trace(p, now)
    } else if (tail.dragging) tail.dragPull(p)
    else if (!action() && !returning) followMark(p)
    else if (returning && !returnTip.animated && shot.target.matches('iframe.site')) readCursor()
    wake()
  }
  function down(e, forwarded = false, now = performance.now()) {
    if (action() || e.button > 2) return
    layout()
    mouse = local(e)
    if (!forwarded) {
      entry?.stop()
      e.preventDefault()
      layer.setPointerCapture(e.pointerId)
    }
    const hit = !forwarded && e.button === 0 && !space && tail.hit(mouse)
    const h = hit && (!crops.list.length || hit.mark === cropAt(crops.list, toDoc(mouse), scale)) && hit
    const edge = selected && editHit(mouse)
    pointerId = e.pointerId
    middle = e.button === 1
    if (forwarded) dialog.classList.add('first-stroke')
    dialog.classList.add('drawing')
    if (e.button === 2 || (e.button === 0 && e.ctrlKey)) palette.beginMix(mouse, true)
    else if (middle || space) {
      pan = mouse
      main.classList.add('pan')
    } else if (edge && edge.edge !== 'move') beginAdjust(edge, mouse)
    else if (h && h.mark?.crop && (crops.added(h.mark) || (crops.list.length > 1 && (e.shiftKey || crops.picking)))) {
      if (crops.added(h.mark)) say('这张截图已加入对话')
      else {
        crops.toggle(h.mark)
        controls()
      }
      finish()
    } else if (h) tail.startPull(mouse, h)
    else if (edge) beginAdjust(edge, mouse)
    else {
      startInk(mouse, now)
      pen.entry = forwarded
    }
  }
  function finish() {
    pointerId = null
    pan = null
    middle = false
    main.classList.toggle('pan', space)
    dialog.classList.remove('drawing')
    dialog.classList.remove('first-stroke')
    updateHover(mouse)
    wake()
  }
  function up(e, now = performance.now()) {
    if (e.pointerId !== pointerId) return
    move(e, now)
    if (palette.current?.held) palette.releaseMix()
    else if (adjust) finishAdjust(false)
    else if (tail.dragging) tail.release(now)
    else if (pen) endInk()
    finish()
  }
  function escape() {
    if (!action()) {
      if (!selected) return false
      selectMark(null)
      controls()
      wake()
      return true
    }
    if (palette.current) palette.finishMix(true)
    if (adjust) finishAdjust(true)
    if (slide) slide = null
    if (tail.dragging) tail.release(performance.now(), true)
    if (pen) endInk(true)
    finish()
    return true
  }
  layer.onpointerdown = (e) => down(e)
  layer.onpointermove = (e) => move(e)
  layer.onpointerleave = () => {
    if (!action()) {
      mouse = {x: -300, y: -300}
      entry?.stop()
      returnTip.hide()
      hoveredCrop = null
      wake()
    }
  }
  layer.onpointerup = (e) => up(e)
  layer.onpointercancel = layer.onlostpointercapture = (e) => {
    if (e.pointerId === pointerId) escape()
  }
  layer.onauxclick = (e) => e.preventDefault()
  dialog.addEventListener(
    'pointerdown',
    (e) => {
      if (!palette.current || palette.mixBox.contains(e.target) || swatch.contains(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      palette.finishMix()
      finish()
    },
    {capture: true, signal}
  )
  window.addEventListener(
    'blur',
    () => {
      space = false
      if (action()) escape()
      main.classList.remove('pan')
    },
    {signal}
  )
  function sample(e, now) {
    if (e.type === 'pointerdown') down(e, true, now)
    if (e.type === 'pointermove') move(e, now)
    if (e.type === 'pointerup') up(e, now)
    if (e.type === 'pointercancel') escape()
  }
  function hint() {
    if (dialog.querySelector('.hint')) return
    const text = make('span', 'hint', '拖动画笔　·　长按画框　·　右键调色')
    dialog.append(text)
    dialog.addEventListener('pointerdown', () => text.remove(), {once: true, signal})
    const timer = setTimeout(() => text.remove(), 2800)
    signal.addEventListener('abort', () => clearTimeout(timer), {once: true})
  }
  if (!initial) hint()
  layout()
  controls()
  if (initial) {
    mouse = local(initial)
    snap(tip, 1)
  }
  return {
    undo,
    redo,
    colors: {button: swatch, panel: palette.mixBox, show: showColors, close: () => palette.finishMix()},
    drawing: action,
    zoom,
    hasChanges: () => page.marks.length > 0,
    withdraw: toolbar.withdraw,
    resume: toolbar.resume,
    wake,
    depart(point, done) {
      entry?.stop()
      if (palette.current) palette.finishMix()
      toolbar.withdraw()
      departing = true
      dialog.classList.add('departing')
      wake()
      return returnTip.take(dialog, point, brush, signal, () => {
        departing = false
        dialog.classList.remove('departing')
        if (signal.aborted) return
        wake()
        done()
      })
    },
    nativeCursor: setNativeCursor,
    option(value) {
      if (returning === value) return
      if (value) entry?.stop()
      returning = value
      updateReturnTip()
      resuming = !value && fx.media.matches && tip.x < cursorThreshold
      if (value && !returnTip.animated) readCursor()
      wake()
    },
    pan(value) {
      space = value
      main.classList.toggle('pan', space || !!pan)
      wake()
    },
    sample,
    deleteSelected,
    escape,
    keepDrawing() {
      if (!pen?.began || pen.rectTool || pen.form?.type === 'arrow' || pen.keep) return false
      pen.keep = true
      if (pen.form) pen.resuming = true
      wake()
      return true
    },
    fly(parent, editor) {
      tail.fly(parent, editor, origin)
    },
    prepare(adding, requested) {
      paint(true)
      if (!crops.list.length) return [{region: undefined}]
      const current = cropBox()
      const targets = requested || (adding && crops.picking ? crops.batch : [current])
      return targets
        .filter((m) => m && crops.list.includes(m) && (!adding || !crops.added(m)))
        .map((mark) => ({
          mark,
          region: cropRegion(mark),
          number: crops.list.length > 1 ? crops.list.indexOf(mark) + 1 : 0
        }))
    },
    accepted(mark) {
      if (!mark) return 0
      crops.accept(mark)
      controls()
      return crops.pending.length
    },
    lock(value) {
      trash.inert = mode.inert = palette.mixBox.inert = value
      if (!value) {
        tail.resetFlight()
        renderInk()
      }
    }
  }
}
