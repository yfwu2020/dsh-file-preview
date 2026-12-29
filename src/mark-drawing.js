import {make} from './content.js'
import {button} from './mark-ui.js'
import {markViewport} from './mark-viewport.js'
import {clamp, dist, stroke, infer, nearestInk, handleSpot as inkSpot} from './mark-ink.js'
import {markToolbar} from './mark-toolbar.js'
import {cropAt, cropRegion, cropSet} from './mark-crops.js'
import {pullHandle} from './mark-pull.js'
import {motion, S, snap} from './mark-motion.js'
import {inkColors, mixer} from './mark-mixer.js'

const prefs = {width: 4, color: inkColors[0], fill: false}

export function brushPreview() {
  return {color: prefs.color, width: prefs.width}
}

export function drawing({shot, layer, main, bar, choice, signal, historyChanged, add, say, initial}) {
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
    boxTool = false,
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
  let chosen, adjust, slide, frameHint, dockPos, hoveredCrop, lastCrop
  const crops = cropSet()
  function send(mark) {
    if (mark?.crop && crops.added(mark)) return say('这张截图已加入对话')
    add(mark?.crop ? [mark] : undefined)
  }
  const tail = pullHandle({fx, f, coarse, signal, thumb, handleSpot, add: send})
  const palette = mixer(dialog, {...fx, f}, brush, {nearStroke, inside, renderInk, controls, history, onClose: hoverReset})
  const swatch = button(bar, '颜色和粗细', null, () => {
    if (action()) return
    const r = swatch.getBoundingClientRect()
    palette.beginMix({x: r.left + r.width / 2 - origin.left, y: r.top + r.height / 2 - origin.top})
  })
  swatch.className = 'swatch'
  const weight = make('small')
  swatch.replaceChildren(make('b'), weight)
  const freehand = button(bar, '画笔', 'pen', () => selectBoxTool(false))
  const boxButton = button(bar, '方框', 'rect', () => selectBoxTool(true))
  const fill = button(bar, '填充方框', 'fill', () => {
    brush.fill = !brush.fill
    controls()
  })
  fill.className = 'fill'
  function extra(label, icon, run) {
    const menu = choice.parentElement
    const el = button(menu, label, icon, () => {
      menu.hidden = true
      run()
    })
    el.setAttribute('role', 'menuitem')
    el.append(label)
    choice.before(el)
    return el
  }
  const remove = extra('取消选区', 'crop', () => {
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
  const clear = extra('清空标记', 'clear', () => {
    if (action()) return
    history()
    page.marks = []
    refresh()
  })
  button(choice, '缩小', 'minus', () => zoom(1 / 1.25))
  const percent = button(choice, '适应窗口', null, () => zoom(0))
  button(choice, '放大', 'plus', () => zoom(1.25))
  const batch = button(bar, '全部加入', null, () => {
    if (!action()) add(crops.batch)
  })
  batch.className = 'batch'
  const toolbar = markToolbar(bar, freehand, boxButton, fill, fx, signal)
  const viewport = markViewport(shot, main, figure, percent, signal)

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
    historyChanged(undo.disabled, redo.disabled)
    clear.disabled = !page.marks.length
    swatch.style.setProperty('--paint', brush.color)
    weight.textContent = brush.width + ' px'
    fill.inert = !boxTool
    fill.setAttribute('aria-pressed', brush.fill)
    crops.sync(page.marks)
    if (!crops.list.includes(hoveredCrop)) hoveredCrop = null
    if (!action()) updateHover(mouse)
    batch.hidden = crops.list.length < 2
    batch.disabled = !crops.pending.length
    const label = crops.picking ? '加入所选' : crops.pending.length < crops.list.length ? '加入剩余' : '全部加入'
    batch.textContent = label + ' ' + crops.batch.length
    batch.setAttribute('aria-label', batch.textContent + ' 张截图')
    batch.title = '加入多张截图（按住 Shift 点击＋可多选）'
    const crop = cropBox()?.box
    remove.hidden = selection.hidden = !crop
    measure.textContent = crop ? Math.round(crop.w) + ' × ' + Math.round(crop.h) : ''
    if (!palette.current) Object.assign(prefs, {width: brush.width, color: brush.color, fill: brush.fill})
  }
  function selectBoxTool(value) {
    if (action()) return
    boxTool = value
    freehand.setAttribute('aria-pressed', !boxTool)
    boxButton.setAttribute('aria-pressed', boxTool)
    controls()
    wake()
  }
  function snapshot() {
    return page.marks.map((m) => ({...m, box: m.box && {...m.box}}))
  }
  function history(previous = snapshot()) {
    page.steps.push(previous)
    future.length = 0
    if (page.steps.length > 80) page.steps.shift()
  }
  function moveHistory(from, to) {
    if (action() || !from.length) return
    to.push(snapshot())
    page.marks = from.pop()
    refresh()
  }
  function refresh() {
    const m = page.marks.at(-1)
    selectBox(m?.box ? m : page.marks.findLast((item) => item.crop))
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
      stroke(g, m, final ? m.amount : (m.ease?.x ?? m.amount), !final && m === chosen ? blend.x : +!!m.crop)
    }
    if (pen) stroke(g, pen, shape.x, pen.rectTool ? blend.x : 0)
    inkDirty = false
  }
  function obstructed(p) {
    if (chosen && dockPos && p.x > dockPos.x - 18 && p.x < dockPos.x + 164 && p.y > dockPos.y - 18 && p.y < dockPos.y + 54)
      return true
    return toolbar.contains(p)
  }
  function handleSpot() {
    if (!page.marks.length) return
    if (crops.list.length) return hoveredCrop && frameSpot(hoveredCrop)
    if (spotCache?.view !== view) {
      const result = chosen ? frameSpot() : inkSpot(base, page.marks, view, rect, screen, scale, null, obstructed)
      spotCache = {view, result}
    }
    return spotCache.result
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
    if (old && old.mark === hit.m && dist(a, old.a) < 9) return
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
  function selectBox(m) {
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
    snap(blend, 0)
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
  function getEdge(m, p) {
    const {x, y, w, h} = bounds(m.box)
    const gap = coarse ? 14 : 9
    if (p.x < x - gap || p.x > x + w + gap || p.y < y - gap || p.y > y + h + gap) return ''
    const a = Math.abs(p.x - x) < gap ? 'w' : Math.abs(p.x - x - w) < gap ? 'e' : ''
    const b = Math.abs(p.y - y) < gap ? 'n' : Math.abs(p.y - y - h) < gap ? 's' : ''
    if (a && b) return b + a
    if (a || b) return 'move'
    return ''
  }
  function nearBox(p) {
    const selectedEdge = chosen && getEdge(chosen, p)
    if (selectedEdge) return {m: chosen, edge: selectedEdge}
    for (let i = page.marks.length - 1; i >= 0; i--) {
      const m = page.marks[i]
      if (!m.box || m === chosen) continue
      const edge = getEdge(m, p)
      if (edge) return {m, edge}
    }
  }
  function beginAdjust(hit, p) {
    selectBox(hit.m)
    adjust = {...hit, orig: {...hit.m.box}, start: p}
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
    if (edge === 'move') {
      x = clamp(x + dx, 0, page.w - w)
      y = clamp(y + dy, 0, page.h - h)
    } else {
      const min = Math.min(16 / scale, w, h)
      if (edge.endsWith('e')) w = clamp(w + dx, min, page.w - x)
      else {
        x = clamp(x + dx, 0, b.x + w - min)
        w = b.x + w - x
      }
      if (edge.startsWith('s')) h = clamp(h + dy, min, page.h - y)
      else {
        y = clamp(y + dy, 0, b.y + h - min)
        h = b.y + h - y
      }
    }
    placeBox(m, {x, y, w, h})
    renderInk()
    wake()
  }
  function finishAdjust(cancel) {
    if (adjust.moved) {
      if (cancel) placeBox(adjust.m, adjust.orig)
      else history(adjust.previous)
    }
    adjust = null
    renderInk()
    hoverReset()
    controls()
  }
  function switchCrop(crop) {
    if (!chosen) return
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
  function frameFX() {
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
  function startInk(p, now) {
    snap(shape, 0)
    selectBox(null)
    pen = {pts: [toDoc(p)], width: brush.width / scale, color: brush.color, still: now, from: p, start: p, created: now}
    if (boxTool) {
      arm(pen)
      pen.fill = brush.fill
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
    if (dist(p, m.start) > 4) m.began = true
    if (dist(q, m.pts.at(-1)) * scale < 0.65) return
    if (m.form && dist(p, m.from) < 6) return
    if (m.form) {
      // Keep the unaltered samples. Resume the same stroke with no jump.
      m.form.pts.push(q)
      m.resuming = true
    }
    if (dist(p, m.from) > 2.4) {
      m.still = now
      m.from = p
      m.checked = false
    }
    m.pts.push(q)
    renderInk()
    wake()
  }
  function springCopy(o) {
    return {x: o.x, v: o.v}
  }
  function endInk(cancel = false) {
    if (!pen) return
    if (pen.entry && !pen.began && !pen.box) {
      if (!cancel) hint()
      cancel = true
    }
    if (!cancel && pen.box && Math.min(pen.box.w, pen.box.h) * scale < 9) cancel = true
    if (!cancel) {
      history()
      if (pen.form && !pen.resuming) {
        pen.amount = 1
        pen.ease = springCopy(shape)
      } else if (pen.form && shape.x > 0.01) {
        pen.amount = 0
        pen.ease = springCopy(shape)
      } else delete pen.form
      if (pen.amount && pen.form?.type === 'rect') {
        placeBox(pen, pen.form.box)
        delete pen.form
        delete pen.amount
        delete pen.ease
      }
      if (pen.crop) lastCrop = pen
      page.marks.push(pen)
      if (pen.box) {
        selectBox(pen)
      }
    }
    if (cancel) selectBox(cropBox())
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
      arm(pen)
      renderInk()
    } else if (!pen.checked && now - pen.still >= 300 && !pen.resuming) {
      pen.form = infer(pen.pts, scale)
      pen.checked = true
      if (pen.form) snap(flash, 1)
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
  function nib() {
    const w = spring(
      tip,
      Number(
        inside(mouse) &&
          !boxTool &&
          !palette.current &&
          !space &&
          !slide &&
          !adjust &&
          !pen?.rectTool &&
          !tail.busy &&
          !tail.hovered &&
          !pan
      ),
      38,
      0.72
    )
    if (w < 0.02) return
    const p = mouse
    f.save()
    f.globalAlpha = clamp(w)
    if (pen) {
      disk(p.x, p.y, Math.max(1.8, brush.width * 0.5), brush.color)
      const dt = performance.now() - pen.still
      if (!pen.form && pen.pts.length > 3 && dt > 100 && dt < 305) {
        f.beginPath()
        f.arc(p.x, p.y, 8, -Math.PI * 0.5, Math.PI * ((2 * (dt - 100)) / 205 - 0.5))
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
  function loop(now) {
    f.clearRect(0, 0, origin.width, origin.height)
    checkHold(now)
    if (pen && !pen.rectTool) {
      const prev = shape.x
      const t = spring(shape, pen.form && !pen.resuming ? 1 : 0, pen.resuming ? 42 : 25, 0.78)
      if (pen.resuming && t < 0.001) {
        delete pen.form
        pen.resuming = false
        snap(shape, 0)
      }
      if (prev !== t) renderInk()
      if (!pen.checked) again()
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
    let repaint = false
    for (const m of page.marks)
      if (m.ease) {
        repaint = true
        spring(m.ease, m.amount, m.amount ? 25 : 42, 0.8)
        if (m.ease.x === m.amount && m.ease.v === 0) {
          delete m.ease
          if (!m.amount) delete m.form
        }
      }
    if (repaint) renderInk()
    toolbar.draw(boxTool)
    frameFX()
    holdFX()
    tail.draw(mouse, !action(), now)
    if (inkDirty && !main.inert) paint()
    nib()
    palette.paintSettings()
    let title = ''
    if (tail.hovered) {
      if (hoveredCrop && crops.added(hoveredCrop)) title = '这张截图已加入对话'
      else if (crops.picking) title = '点击切换选择，再点「加入所选」'
      else if (crops.list.length > 1) title = '点击加入此截图，Shift 点击多选'
      else title = '点击加入对话，拖出预览，拉回取消'
    }
    if (layer.title !== title) layer.title = title
    layer.style.cursor = cursor()
  }
  function cursor() {
    if (palette.current) return 'default'
    if (adjust || tail.dragging || pan) return 'grabbing'
    if (tail.hovered) return 'pointer'
    if (space) return 'grab'
    const edge = !pen && nearBox(mouse)?.edge
    if (edge) return edge === 'move' ? edge : edge + '-resize'
    return boxTool ? 'crosshair' : 'none'
  }
  function move(e, now = performance.now()) {
    if (pointerId != null && e.pointerId !== pointerId) return
    const p = local(e)
    mouse = p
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
    else if (!action()) followMark(p)
    wake()
  }
  function down(e, forwarded = false, now = performance.now()) {
    if (action() || e.button > 2) return
    layout()
    mouse = local(e)
    if (!forwarded) {
      e.preventDefault()
      layer.setPointerCapture(e.pointerId)
    }
    const hit = !forwarded && e.button === 0 && !space && tail.hit(mouse)
    const h = hit && (!crops.list.length || hit.mark === cropAt(crops.list, toDoc(mouse), scale)) && hit
    const edge = nearBox(mouse)
    pointerId = e.pointerId
    middle = e.button === 1
    if (forwarded) dialog.classList.add('first-stroke')
    dialog.classList.add('drawing')
    if (e.button === 2 || (e.button === 0 && e.ctrlKey)) palette.beginMix(mouse, true)
    else if (middle || space) {
      pan = mouse
      main.classList.add('pan')
    } else if (h && h.mark?.crop && (crops.added(h.mark) || (crops.list.length > 1 && (e.shiftKey || crops.picking)))) {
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
    if (!action()) return false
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
      if (!palette.current || palette.mixBox.contains(e.target)) return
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
      escape()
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
  selectBoxTool(false)
  if (initial) mouse = local(initial)
  return {
    undo,
    redo,
    drawing: action,
    pan(value) {
      space = value
      main.classList.toggle('pan', space || !!pan)
      wake()
    },
    sample,
    escape,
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
      mode.inert = palette.mixBox.inert = value
      if (!value) {
        tail.resetFlight()
        renderInk()
      }
    }
  }
}
