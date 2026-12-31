// Keep the hit area open along diagonal paths to either end of the panel.
// Only the gap is covered. A press on the canvas still starts a stroke.
function bridgeGap(bridge, {side, anchor, gap, x, y, w, h}) {
  if (gap <= 0) return
  const c = side ? anchor.y - y : anchor.x - x
  Object.assign(bridge.style, {
    left: (side ? anchor.x - 6 : x) + 'px',
    top: (side ? y : y + h) + 'px',
    width: (side ? gap + 7 : w) + 'px',
    height: (side ? h : gap + 7) + 'px',
    clipPath: side
      ? `polygon(0 ${c - 28}px,100% 0,100% 100%,0 ${c + 28}px)`
      : `polygon(0 0,100% 0,${c + 32}px 100%,${c - 32}px 100%)`
  })
  bridge.hidden = false
}

export function hoverMenus(dialog, menus, available, signal) {
  const bridge = document.createElement('div')
  bridge.className = 'menu-bridge'
  bridge.hidden = true
  dialog.append(bridge)
  let active,
    intent,
    dismiss,
    last,
    velocity = 0,
    follow
  const side = dialog.classList.contains('side')
  dialog.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      if (last)
        velocity =
          (side ? e.clientY - last.clientY : e.clientX - last.clientX) / Math.max(1, e.timeStamp - last.timeStamp)
      last = e
      if (active && (bridge === e.target || active.panel.contains(e.target) || active.button.contains(e.target)))
        follow(e)
    },
    {signal}
  )
  function reset() {
    clearTimeout(intent)
    clearTimeout(dismiss)
    bridge.hidden = true
    active = follow = null
  }
  function close() {
    const current = active
    reset()
    current?.close()
  }
  function leave() {
    clearTimeout(dismiss)
    dismiss = setTimeout(close, 115)
  }
  function stay() {
    clearTimeout(dismiss)
  }
  function reveal(menu, e) {
    if (active === menu) return stay()
    close()
    if (!available()) return
    const layout = menu.show()
    if (!layout) return
    dialog.querySelector('.hint')?.remove()
    active = menu
    follow = layout.follow
    follow(e, velocity)
    bridgeGap(bridge, layout)
  }
  for (const menu of menus) {
    const {button, panel} = menu
    button.addEventListener(
      'pointerenter',
      (e) => {
        if (e.pointerType !== 'mouse' || e.buttons || e.altKey) return
        stay()
        if (active === menu) return
        clearTimeout(intent)
        last = e
        intent = setTimeout(() => reveal(menu, last), 16)
      },
      {signal}
    )
    button.addEventListener(
      'pointerleave',
      () => {
        clearTimeout(intent)
        if (active) leave()
      },
      {signal}
    )
    // A mouse click during the dwell may accelerate opening, never toggle
    // it shut. Keep the native click fallback for touch and keyboard.
    button.addEventListener(
      'click',
      (e) => {
        if (!e.detail || (e.pointerType && e.pointerType !== 'mouse')) {
          if (active === menu) reset()
          else close()
          return
        }
        e.stopImmediatePropagation()
        reveal(menu, e)
      },
      {signal, capture: true}
    )
    panel.addEventListener(
      'pointerenter',
      () => {
        if (active === menu) stay()
      },
      {signal}
    )
    panel.addEventListener(
      'pointerleave',
      () => {
        if (active === menu) leave()
      },
      {signal}
    )
  }
  bridge.addEventListener('pointerenter', stay, {signal})
  bridge.addEventListener('pointerleave', leave, {signal})
  window.addEventListener('blur', close, {signal})
  signal.addEventListener('abort', reset, {once: true})
  return {
    reset,
    close,
    outside(e) {
      clearTimeout(intent)
      if (active && !active.button.contains(e.target) && !active.panel.contains(e.target)) close()
    }
  }
}
