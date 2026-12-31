import {liquidEngine} from './mark-liquid.js'
import {names, families, title, all, pref, save, pool, draw} from './mark-effect-prefs.js'
import html from './mark-gallery.html'
import css from './mark-gallery.css'

export function openGallery(dialog, brush, owner, onClose) {
  const host = document.createElement('div')
  host.className = 'mark-gallery'
  host.setAttribute('role', 'dialog')
  host.setAttribute('aria-label', '标记动效')
  const root = host.attachShadow({mode: 'open'})
  root.innerHTML = '<style>' + css + '</style>' + html
  const $ = (id) => root.getElementById(id)
  const life = new AbortController(),
    signal = life.signal
  let frame
  function close() {
    if (signal.aborted) return
    life.abort()
    owner.removeEventListener('abort', close)
    cancelAnimationFrame(frame)
    host.remove()
    onClose()
  }
  const {Fluid, idle, hit, duration, nib, breathMS, ramp} = liquidEngine(brush)
  const {cos, sin, max} = Math,
    TAU = Math.PI * 2
  root.querySelector('.logo').style.fill = brush.color
  host.classList.toggle('pale', ['#ffffff', '#ffda39', '#242629'].includes(brush.color))
  const help = ['每次从全部动效中随机选择', '只在收藏的动效中随机选择', '始终使用选中的动效']
  root.querySelectorAll('[data-mode]').forEach((button, i) => {
    button.title = help[i]
    button.setAttribute('aria-description', help[i])
  })
  $('close').onclick = close
  const heart = root.querySelector('[data-mode="1"] svg').outerHTML
  const check = '<svg viewBox="0 0 24 24"><path d="m5 12 4.3 4.4L19 7"/></svg>'
  const playIcon =
    '<svg viewBox="0 0 24 24"><path d="M7 4Q6 3.5 6 5v14q0 1.5 1 .9L20 12.8q1-.8 0-1.6Z" fill="currentColor" stroke="none"/></svg>'
  const motion = !matchMedia('(prefers-reduced-motion:reduce)').matches
  const field = $('field'),
    hero = new Fluid($('hero'), 570),
    pointer = new Fluid($('pointer'), 100)
  const cards = all.map((i) => {
    const el = document.createElement('div')
    el.className = 'item'
    el.innerHTML =
      '<button class="sample" aria-label="预览' +
      title(i) +
      '"><span class="specimen"><canvas></canvas></span><span class="name">' +
      names[i % 4] +
      '</span><span class="flag">' +
      check +
      '</span></button><button class="love">' +
      heart +
      '</button>'
    $(['fog', 'drops', 'cycle'][i >> 2]).append(el)
    const main = el.querySelector('.sample'),
      like = el.querySelector('.love'),
      canvas = el.querySelector('canvas')
    const card = {
      i,
      el,
      main,
      like,
      canvas,
      fluid: new Fluid(canvas, 314),
      hover: false,
      focus: false,
      now: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      tx: 0,
      ty: 0,
      zoom: 1,
      vz: 0,
      dirty: true
    }
    main.onpointerenter = (e) => {
      if (e.pointerType !== 'touch') card.hover = true
    }
    main.onpointerleave = () => {
      card.hover = false
      card.tx = card.ty = 0
    }
    main.onpointermove = (e) => {
      const r = main.getBoundingClientRect()
      card.tx = (e.clientX - r.left - r.width / 2) * 0.086
      card.ty = (e.clientY - r.top - r.height / 2) * 0.072
    }
    main.onfocus = () => (card.focus = main.matches(':focus-visible'))
    main.onblur = () => (card.focus = false)
    main.onclick = () => inspect(i)
    like.onclick = () => favorite(i)
    return card
  })
  $('bigHeart').innerHTML = heart
  function favorite(i) {
    const liked = pref.fav.includes(i)
    pref.fav = liked ? pref.fav.filter((id) => id !== i) : [...pref.fav, i]
    const btn = cards[i].like
    if (motion) {
      btn
        .querySelector('svg')
        .animate(
          [
            {transform: 'scale(1)'},
            {transform: 'scale(.66)'},
            {transform: 'scale(1.26)'},
            {transform: 'scale(.96)'},
            {transform: 'scale(1)'}
          ],
          {duration: 390, easing: 'ease-out'}
        )
      if (!liked)
        for (let a = 0; a < 6; a++) {
          const d = document.createElement('i'),
            angle = (a * TAU) / 6 - 0.28,
            r = 15 + 4 * (a % 2)
          d.style.cssText =
            'position:absolute;background:#fa563b;width:3.5px;height:3.5px;border-radius:50%;pointer-events:none'
          btn.append(d)
          d.animate(
            [
              {transform: 'scale(.1)'},
              {opacity: 1, offset: 0.4},
              {transform: 'translate(' + cos(angle) * r + 'px,' + sin(angle) * r + 'px) scale(.3)', opacity: 0}
            ],
            {duration: 470, easing: 'cubic-bezier(.2,.6,.3,1)'}
          ).onfinish = () => d.remove()
        }
    }
    save()
    if (pref.mode === 1 && !busy() && (!pool().includes(current) || pool().length === 1)) resetStage()
    else sync()
  }
  let current = draw(),
    state = 'idle',
    source = 'next',
    time = 0,
    rate = 1,
    ready = true
  let inside = false,
    holding = false,
    px = 0,
    py = 0,
    mx = 0,
    my = 0,
    manualStart = 0,
    manualOut = false
  let requiresRelease = false,
    pending = null,
    startFrom = 0,
    previousSelection = null
  let cycleLead = 0,
    phaseStamp = 0
  const restingTime = () => 760 + (motion ? time : 0)
  function busy() {
    return state === 'manual' || state === 'armed' || state === 'marked' || state === 'playing'
  }
  function locked() {
    return state === 'manual' || state === 'armed' || state === 'marked'
  }
  function sync() {
    const m = pref.mode,
      choices = pool(),
      empty = current == null
    host.style.setProperty('--i', m)
    root.querySelectorAll('[data-mode]').forEach((el, i) => el.setAttribute('aria-pressed', String(i === m)))
    for (const c of cards) {
      const liked = pref.fav.includes(c.i)
      c.like.setAttribute('aria-pressed', String(liked))
      c.like.title = (liked ? '取消收藏' : '收藏') + title(c.i)
      c.like.setAttribute('aria-label', c.like.title)
      c.el.classList.toggle('current', m === 2 ? pref.pin === c.i : current === c.i)
      c.main.setAttribute('aria-label', (m === 2 ? '固定并预览' : '预览') + title(c.i))
      c.main.title = (m === 2 ? '固定并预览' : '预览') + title(c.i)
    }
    $('hero').hidden = empty
    $('empty').hidden = !empty
    $('caption').innerHTML = empty ? '' : names[current % 4] + '<em>' + families[current >> 2] + '</em>'
    if (previousSelection !== current && !empty && motion) {
      $('caption').animate(
        [
          {opacity: 0.3, translate: '0 5px'},
          {opacity: 1, translate: '0 0'}
        ],
        {duration: 255, easing: 'ease-out'}
      )
    }
    previousSelection = current
    const action = $('try')
    action.disabled =
      (!choices.length && state !== 'marked') || state === 'playing' || state === 'manual' || state === 'armed'
    action.title = state === 'marked' ? '退出试用' : '播放进入和退出动效'
    action.innerHTML = state === 'marked' ? '退出' : playIcon + (state === 'playing' ? '播放中' : '播放')
    $('note').hidden = empty
    $('caption').hidden = empty
  }
  function resetStage() {
    state = 'idle'
    current = draw()
    source = 'next'
    ready = true
    time = 0
    pending = null
    hidePointer()
    sync()
  }
  function mode(m) {
    if (pref.mode === m) return
    pref.mode = m
    save()
    if (busy()) {
      pending = 'refresh'
      sync()
    } else resetStage()
  }
  root.querySelectorAll('[data-mode]').forEach((el, i) => (el.onclick = () => mode(i)))
  function inspect(i) {
    if (pref.mode === 2) {
      pref.pin = i
      save()
    }
    if (locked()) {
      pending = i
      sync()
      return
    }
    start(i, 'inspect')
  }
  function chooseTrial() {
    return ready && pool().includes(current) && (pool().length <= 1 || current !== pref.last) ? current : draw()
  }
  function start(i, kind) {
    if (i === null) return
    const card = cards[i]
    if (i >= 8) {
      // Continue the exact phase visible on the clicked surface. Only a newly
      // drawn random choice needs the 700 ms pre-roll from the A comparison.
      const inspect = kind === 'inspect'
      cycleLead = inspect || i === current ? 0 : 700
      startFrom = inspect ? still[i] + card.now : cycleLead ? breathMS / 2 - cycleLead : restingTime()
      phaseStamp = performance.now()
    } else startFrom = kind === 'inspect' && (card.hover || card.focus) && i !== 7 ? still[i] + card.now : 0
    current = i
    state = 'playing'
    time = 0
    source = kind
    pending = null
    ready = false
    if (kind === 'trial') {
      pref.last = i
      save()
    }
    sync()
  }
  function trial() {
    if (state === 'marked') {
      manualOut = true
      manualStart = 0
      commit()
      return
    }
    if (busy()) return
    start(chooseTrial(), 'trial')
  }
  $('try').onclick = trial
  $('rate').onclick = () => {
    rate = rate === 1 ? 0.5 : rate === 0.5 ? 0.25 : 1
    $('rate').querySelector('span').textContent = rate + '×'
  }
  function finish() {
    const next = pending
    pending = null
    state = 'idle'
    time = 0
    ready = false
    hidePointer()
    if (typeof next === 'number') {
      start(next, 'inspect')
      return
    }
    if (
      next === 'refresh' ||
      (source !== 'inspect' && !pool().includes(current)) ||
      (pref.mode === 1 && pool().length === 0)
    ) {
      resetStage()
      return
    }
    sync()
  }
  // One immutable choice runs through both halves of a preview.
  function sequence(i, t) {
    const a = i >= 8 ? cycleLead : 640,
      b = a + duration(i, false, a + startFrom),
      c = b + 370,
      d = c + (i >= 8 ? 875 : 475),
      e = d + duration(i, true, d - c)
    if (t < a) return [idle(i, t + startFrom, true), '待机']
    if (t < b) return [hit(i, a + startFrom, t - a, false), '进入']
    if (t < c) return [nib(), '标记中']
    if (t < d) return [idle(i, t - c, true, true), '准备退出']
    if (t < e) return [hit(i, d - c, t - d, true), '退出']
    return [[], t < e + 180 ? '已退出' : '完成']
  }
  function hidePointer() {
    field.classList.remove('mask')
    $('pointer').hidden = true
  }
  function place(parts) {
    if (!inside || !parts.length) {
      hidePointer()
      return
    }
    const anchored = manualOut && state === 'manual'
    field.classList.add('mask')
    $('pointer').hidden = false
    $('pointer').style.transform =
      'translate3d(' + ((anchored ? mx : px) - 25) + 'px,' + ((anchored ? my : py) - 25) + 'px,0)'
    pointer.render(parts)
  }
  function arm() {
    if (!inside || state === 'playing' || state === 'armed' || state === 'manual') return
    manualOut = state === 'marked'
    if (!manualOut) {
      const next = chooseTrial()
      if (next === null) return
      current = next
    }
    source = 'manual'
    state = 'armed'
    time = 0
    phaseStamp = performance.now()
    sync()
  }
  function commit() {
    if (state !== 'armed' && state !== 'marked') return
    const now = performance.now()
    manualStart = state === 'marked' ? 0 : current >= 8 ? max(0, now - phaseStamp) : time
    phaseStamp = now
    if (!manualOut) {
      pref.last = current
      save()
      ready = false
    }
    requiresRelease = true
    mx = px
    my = py
    state = 'manual'
    time = 0
    sync()
  }
  function release() {
    holding = false
    requiresRelease = false
    if (state !== 'armed') return
    if (manualOut) {
      state = 'marked'
      time = 0
      sync()
    } else finish()
  }
  function position(e) {
    const r = field.getBoundingClientRect()
    inside = true
    px = e.clientX - r.left
    py = e.clientY - r.top
    if (holding && (state === 'idle' || state === 'marked') && !requiresRelease) arm()
  }
  field.onpointerenter = field.onpointermove = position
  field.onpointerleave = () => {
    inside = false
    hidePointer()
  }
  field.onpointerdown = (e) => {
    if (e.button !== 0) return
    position(e)
    if (e.altKey && !holding) {
      holding = true
      arm()
    }
    if (state === 'armed') {
      e.preventDefault()
      commit()
    } else if (!busy()) trial()
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Alt' && !e.repeat) {
        requiresRelease = false
        holding = true
        if (inside) {
          e.preventDefault()
          arm()
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        holding = false
        if (busy()) finish()
        else close()
      }
    },
    {signal}
  )
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'Alt') release()
    },
    {signal}
  )
  window.addEventListener(
    'blur',
    () => {
      inside = false
      hidePointer()
      release()
    },
    {signal}
  )
  function paintStage(dt, now) {
    if (current >= 8 && (state === 'armed' || state === 'manual')) time = max(0, now - phaseStamp)
    else if (current >= 8 && state === 'playing') {
      time += max(0, now - phaseStamp) * rate
      phaseStamp = max(phaseStamp, now)
    } else time += dt * (locked() ? 1 : rate)
    let parts = null
    if (current === null) return null
    if (state === 'playing') {
      const [p, label] = sequence(current, time)
      if (label === '完成') {
        finish()
        return null
      }
      parts = p
    } else if (state === 'armed') {
      parts = idle(current, time, true, manualOut)
    } else if (state === 'manual') {
      parts = hit(current, manualStart, time, manualOut, true)
      if (time >= duration(current, manualOut, manualStart, true)) {
        if (manualOut) {
          finish()
          return null
        }
        state = 'marked'
        time = 0
        sync()
      }
    } else if (state === 'marked') {
      parts = nib()
    } else {
      parts = idle(current, restingTime())
    }
    if (locked()) place(parts)
    hero.render(parts)
    return parts
  }
  const still = [1020, 1480, 630, 1560, 290, 56, 335, 235, 905, 2730, 830, 1020]
  function paintCard(c, dt, parts) {
    const preview = c.i === current && busy() && parts
    const wake = c.hover || c.focus
    const scale = motion && wake && !preview ? 1.12 : 1
    let changed = c.dirty || preview || wake || c.moving
    if (!changed) return
    for (let ms = dt; ms > 0; ms -= 8) {
      const d = Math.min(ms, 8) * 0.001
      c.vx += (395 * ((wake ? c.tx : 0) - c.x) - 32 * c.vx) * d
      c.x += c.vx * d
      c.vy += (395 * ((wake ? c.ty : 0) - c.y) - 32 * c.vy) * d
      c.y += c.vy * d
      c.vz += (391 * (scale - c.zoom) - 29 * c.vz) * d
      c.zoom += c.vz * d
    }
    c.canvas.style.transform = 'translate(' + c.x + 'px,' + c.y + 'px) scale(' + c.zoom + ')'
    const active = Boolean(preview || wake)
    if (preview) c.fluid.render(parts)
    else {
      if (wake) c.now += rate * dt
      if (!wake && c.lastActive) {
        c.returned = 0
        if (motion) {
          const ghost = document.createElement('canvas')
          ghost.width = ghost.height = c.canvas.width
          ghost.getContext('2d').drawImage(c.canvas, 0, 0)
          ghost.style.cssText = c.canvas.style.cssText
          c.canvas.after(ghost)
          ghost.animate([{opacity: Number(ghost.style.opacity || 1)}, {opacity: 0}], {
            duration: 230,
            easing: 'ease-out'
          }).onfinish = () => ghost.remove()
        }
        c.now = 0
      }
      if (!wake) c.returned = Math.min((c.returned ?? 300) + dt, 300)
      let p = idle(c.i, still[c.i] + c.now)
      if (c.i === 7 && c.now < 320) {
        const q = hit(7, 3500, 224, false),
          u = ramp(c.now, 0, 320)
        if (u === 0) p = q
        else {
          for (const part of p) part[2] *= u
          for (const part of q) {
            part[0] *= 1 - u
            part[1] *= 1 - u
            part[2] *= 1 - u
            p.push(part)
          }
        }
      }
      if (!wake && motion && c.returned < 270) p.opacity = (p.opacity ?? 1) * ramp(c.returned, 0, 270)
      c.fluid.render(p)
    }
    c.moving = active || c.returned < 300 || Math.abs(c.zoom - 1) > 0.002 || Math.abs(c.x) + Math.abs(c.y) > 0.08
    c.lastActive = active
    c.dirty = false
  }
  let previous = performance.now()
  function tick(now) {
    const dt = Math.min(64, Math.max(0, now - previous))
    previous = now
    const parts = paintStage(dt, now)
    for (const c of cards) paintCard(c, dt, parts)
    frame = requestAnimationFrame(tick)
  }
  dialog.append(host)
  owner.addEventListener('abort', close, {once: true})
  if (motion)
    host.animate(
      [
        {opacity: 0, scale: '.975'},
        {opacity: 1, scale: '1'}
      ],
      {duration: 255, easing: 'cubic-bezier(.22,1.16,.38,1)'}
    )
  sync()
  frame = requestAnimationFrame(tick)
  return close
}
