import {make} from './content.js'
import {markButton,bindMarkSurface} from './mark.js'
import {markSource} from './mark-capture.js'
import {bindTheme} from './theme.js'

// DSH keys its open-in-app control by path. Keep its decorative frame in
// the pane across tab replacements. Only the real DSH buttons handle input,
// focus, tooltips, application selection and file access.
function openInApp(host){
  let shell,main,actions,width=0
  function sync(){
    const group=actions?.querySelector('[data-open-path][data-size="compact"]')
    const primary=group?.querySelector('[data-open-path-open]')
    const more=group?.querySelector('[data-open-path-more]')
    const glyph=primary?.querySelector('img,svg')
    const unavailable=!group&&host.closest('[data-textpreview-state]')?.querySelector('[data-textpreview-failed]')
    if(unavailable||group&&(!primary||!more)){
      shell?.remove()
      shell=undefined
      width=0
    }else if(more){
      if(!shell){
        shell=make('span',group.className)
        shell.dataset.size='compact'
        shell.dataset.sessionOpen=''
        shell.setAttribute('aria-hidden','true')
        shell.style.cssText='position:absolute;pointer-events:none;z-index:1'
        // Keep the native hit areas and their hover/focus feedback underneath.
        const split='[data-session-mark]:has(> [data-session-open]) + * [data-open-path]'
        const style=make('style','',`
          ${split}{box-shadow:none}
          ${split} [data-open-path-more]{border-color:transparent}
          ${split} button > *{visibility:hidden}
        `)
        main=make('span',primary.className)
        const arrow=make('span',more.className)
        main.style.boxSizing=arrow.style.boxSizing='border-box'
        if(more.firstElementChild)arrow.append(more.firstElementChild.cloneNode(true))
        shell.append(main,arrow,style)
        host.append(shell)
      }
      // Ignore the host's loading skeleton. Replace only a ready, changed icon.
      if(glyph&&(!glyph.matches('img')||glyph.complete&&glyph.naturalWidth)&&
          !glyph.isEqualNode(main.firstChild))main.replaceChildren(glyph.cloneNode(true))
    }
    host.style.marginInlineEnd=actions?.offsetWidth?'0px':width+'px'
    if(shell&&group&&actions.offsetWidth){
      const style=getComputedStyle(actions)
      const gap=parseFloat(getComputedStyle(host.parentElement).columnGap)||0
      width=actions.offsetWidth+(parseFloat(style.marginLeft)||0)+(parseFloat(style.marginRight)||0)+gap
      shell.style.left=group.getBoundingClientRect().left-host.getBoundingClientRect().left+'px'
    }
  }
  const resize=new ResizeObserver(sync)
  const observer=new MutationObserver(sync)
  function detach(){
    resize.disconnect()
    observer.disconnect()
    actions?.removeEventListener('load',sync,true)
    actions=undefined
  }
  function attach(){
    if(actions===host.nextElementSibling)return
    detach()
    actions=host.nextElementSibling
    if(actions){
      resize.observe(actions)
      observer.observe(actions,{childList:true,subtree:true,attributes:true,attributeFilter:['src']})
      actions.addEventListener('load',sync,true)
    }
    sync()
  }
  return {attach,detach,sync}
}

function createControls(ctx){
  const life=new AbortController(),host=make('span')
  host.dataset.sessionMark=''
  host.style.cssText='display:inline-flex;flex:none;position:relative;align-items:center'
  const root=host.attachShadow({mode:'open'})
  bindTheme(root,life.signal)
  const mark=markButton(root,()=>seat.target())
  mark.className='header-swap'
  root.append(make('slot'))
  const app=openInApp(host)
  let swapHost,swap
  function bindSwap(button,copy,signal){
    if(!swapHost){
      swapHost=make('span')
      swapHost.dataset.sessionSwap=''
      swapHost.style.cssText='display:inline-flex;align-items:center;flex:none;margin-right:4px'
      const shadow=swapHost.attachShadow({mode:'open'})
      bindTheme(shadow,life.signal)
      swap=button
      swap.className='header-swap'
      swap.type='button'
      shadow.append(swap)
    }
    if(button!==swap)button.remove()
    if(!swapHost.parentNode)host.parentElement.prepend(swapHost)
    let label
    if(copy){
      label=make('span','','会话副本')
      label.style.cssText='font-size:11px;color:var(--dim);white-space:nowrap;margin:0 5px'
      label.title='原文件暂不可用，显示会话中保留的内容'
      swapHost.shadowRoot.append(label)
    }
    signal.addEventListener('abort',()=>{
      swap.onclick=null
      swap.disabled=true
      swap.title='暂无上一份文件'
      label?.remove()
      if(copy&&swapHost.isConnected)swapHost.remove()
    },{once:true})
    return swap
  }
  function place(header,path){
    let anchor=header.querySelector('[data-textpreview-tool="reload"]')||path
    while(anchor&&anchor.parentElement!==header)anchor=anchor.parentElement
    if(anchor&&anchor.nextElementSibling!==host)anchor.after(host)
    else if(!anchor&&host.parentElement!==header)header.append(host)
    if(swapHost?.parentElement&&swapHost.parentElement!==header)header.prepend(swapHost)
    app.attach()
  }
  function dispose(){
    app.detach()
    life.abort()
    host.remove()
    swapHost?.remove()
  }
  function bindMark(frame,id,path,content,copy){
    const binding=new AbortController()
    const current=()=>{
      const body=content.querySelector(copy?'[data-session-switcher]':'[data-session-document]')
      const panel=body?.shadowRoot?.querySelector('.panel.current')
      if(copy)return panel?.dataset.fileId===copy.id?panel:undefined
      return panel||content
    }
    seat.target=()=>({ctx,id,name:path.split('/').pop(),container:current(),signal:binding.signal,pane:content})
    bindMarkSurface(content,mark,binding.signal)
    const update=()=>mark.setAttribute('aria-disabled',String(!markSource(current())))
    const observer=new MutationObserver(update)
    observer.observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['data-shared-ready','data-copy-ready']})
    update()
    return ()=>{
      observer.disconnect()
      binding.abort()
      seat.target=undefined
      mark.setAttribute('aria-disabled','true')
    }
  }
  const seat={bindMark,bindSwap,place,dispose,refreshApp:app.sync}
  return seat
}

export function createNativeToolbar(ctx){
  const seats=new Map()
  function attach(frame){
    const path=frame?.querySelector('[data-textpreview-path]')
    const header=path?.parentElement||frame?.querySelector('header')
    if(!header)return
    let seat=seats.get(header)
    if(!seat){
      // A tab replacement also replaces the pane element. Its surface and
      // pane ID survive. Never borrow controls from a split or another session.
      const surface=frame.closest('[data-dockkit-surface]')
      const pane=frame.closest('[data-dockkit-pane]')?.dataset.dockkitPane
      if(surface&&pane){
        for(const [old,previous] of seats){
          if(!old.isConnected&&previous.surface===surface&&previous.pane===pane){
            seat=previous
            seats.delete(old)
            break
          }
        }
      }
      seat??=createControls(ctx)
      Object.assign(seat,{surface,pane})
      seats.set(header,seat)
    }
    seat.place(header,path)
    return seat
  }
  function prune(all=false){
    for(const [header,seat] of seats){
      if(!all&&header.isConnected)continue
      seat.dispose()
      seats.delete(header)
    }
  }
  return {attach,prune}
}
