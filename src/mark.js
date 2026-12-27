import {make} from './content.js'
import {bindTheme,statusFor} from './theme.js'
import {addMarkedImage} from './mark-attachment.js'
import {captureMark,markSource} from './mark-capture.js'
import {bindMarkGestures,receiveFrameGesture} from './mark-gestures.js'
import {drawing} from './mark-drawing.js'
import {button} from './mark-ui.js'
import css from './mark.css'

let active
const starts=new WeakMap()
export function marking(){return !!active}
export function bindMarkSurface(surface,mark,signal){
  bindMarkGestures(surface,mark,starts.get(mark),signal)
}
export function markButton(parent,options,surface,signal){
  const mark=button(parent,'画笔标记','pen',()=>start())
  function start(event,frame){
    if(active||mark.getAttribute('aria-disabled')==='true')return
    const target=options()
    if(frame&&markSource(target.container)!==frame)return
    if(event&&!frame&&!event.composedPath().includes(target.container))return
    return openMark(target,event)
  }
  starts.set(mark,start)
  mark.setAttribute('aria-disabled','true')
  mark.setAttribute('aria-description','Option + 滚轮切换工具，Option + 拖动直接标记')
  mark.onmousedown=e=>{if(e.button===0)e.preventDefault()}
  if(surface)bindMarkSurface(surface,mark,signal)
  return mark
}

async function exportPNG(base,layer,selection){
  const {x,y,w,h}=selection||{x:0,y:0,w:base.width,h:base.height}
  const out=make('canvas')
  out.width=w;out.height=h
  try{
    const g=out.getContext('2d')
    for(const canvas of [base,layer])g.drawImage(canvas,x,y,w,h,0,0,w,h)
    const blob=await new Promise(resolve=>out.toBlob(resolve,'image/png'))
    if(!blob)throw Error('图片导出失败')
    return blob
  }finally{out.width=0}
}

// In fullscreen, mount inside the existing top-layer preview. A second
// modal would make the underlying document inert and blur its active input.
function openMark({ctx,id,name,container,pane,signal,modal},initial){
  if(signal.aborted)return
  const source=markSource(container)
  if(!source)return
  const host=make('div'),life=new AbortController()
  const root=host.attachShadow({mode:'open'})
  host.dataset.previewMark=''
  const dialog=make('dialog')
  dialog.open=true
  dialog.classList.toggle('side',!!pane)
  dialog.setAttribute('aria-label','画笔标记')
  bindTheme(root,life.signal)
  root.append(make('style','',css),dialog)
  const main=make('main'),footer=make('footer'),menu=make('div','menu')
  const bar=make('div','bar'),choice=make('div','choice'),actions=make('div','actions')
  const title=make('strong','',name)
  title.hidden=menu.hidden=true
  menu.setAttribute('role','menu')
  dialog.append(title,main,footer,menu)
  footer.append(bar,choice,actions)
  const status=statusFor(dialog,life.signal)
  let drawingState,shot,layer,busy=false,saved
  function close(){
    if(life.signal.aborted)return
    signal.removeEventListener('abort',close)
    life.abort()
    host.remove()
    if(shot)shot.canvas.width=layer.width=0
    active=null
  }
  const confirm=make('div','confirm'),box=make('div')
  confirm.hidden=true
  dialog.append(confirm)
  confirm.append(box)
  box.append(make('p','','放弃未导出的标记？'))
  function dismiss(){
    confirm.hidden=true
    main.inert=footer.inert=false
  }
  button(box,'继续标记',null,dismiss)
  button(box,'放弃标记',null,close).className='primary'
  function requestClose(){
    if(busy&&drawingState||drawingState?.drawing())return
    if(!menu.hidden){menu.hidden=true;return}
    if(!confirm.hidden)return dismiss()
    if(!drawingState?.dirty()||saved===drawingState.last())return close()
    main.inert=footer.inert=true
    confirm.hidden=false
  }

  function showMenu(x,y){
    if(!drawingState||busy||drawingState.drawing()||!confirm.hidden)return
    menu.hidden=false
    const r=dialog.getBoundingClientRect()
    menu.style.left=Math.max(6,Math.min(x-r.left,r.width-menu.offsetWidth-6))+'px'
    menu.style.top=Math.max(6,Math.min(y-r.top,r.height-menu.offsetHeight-6))+'px'
  }
  const more=button(actions,'更多操作','more',()=>{
    const r=more.getBoundingClientRect()
    showMenu(r.right,r.top)
  })
  const cancel=button(actions,'退出标记','close',requestClose)
  function item(label,icon,action,shortcut=''){
    const el=button(menu,label,icon,()=>{menu.hidden=true;action()})
    el.setAttribute('role','menuitem')
    el.append(make('span','',label),make('kbd','',shortcut))
    return el
  }
  const mod=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl+'
  const add=item('加入到对话','add',()=>output('add'),mod+'↵')
  add.title='添加到对话'
  const copy=item('复制','copy',()=>output('copy'),mod+'C')
  const download=item('下载','download',()=>output('download'),mod+'S')
  // A focused sandbox can relay edits but never trigger host output.
  if(source.matches('iframe')&&source.getRootNode().activeElement===source){
    for(const el of [add,copy,download])el.querySelector('kbd').hidden=true
  }
  menu.append(make('hr'))
  const undo=item('撤销','undo',()=>drawingState.undo.click(),mod+'Z')
  const redo=item('重做','redo',()=>drawingState.redo.click(),mod+'⇧Z')
  menu.append(make('hr'))
  item('取消','close',close)
  dialog.oncontextmenu=e=>{
    e.preventDefault()
    e.stopPropagation()
    showMenu(e.clientX,e.clientY)
  }
  dialog.addEventListener('pointerdown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)){
      menu.hidden=true
      e.preventDefault()
      e.stopPropagation()
    }
  },true)
  // Don't dismiss a focused web control by interacting with our tools.
  dialog.onmousedown=e=>e.preventDefault()
  function lock(value){
    busy=value
    more.disabled=copy.disabled=download.disabled=add.disabled=value
    cancel.disabled=value&&!!drawingState
    main.inert=bar.inert=choice.inert=value
  }
  async function output(action){
    if(!drawingState||busy||drawingState.drawing()||!confirm.hidden)return
    menu.hidden=true
    lock(true)
    try{
      const blob=await exportPNG(shot.canvas,layer,drawingState.crop())
      if(life.signal.aborted)return
      if(action==='add'){
        addMarkedImage(ctx,id,new File([blob],shot.name,{type:'image/png'}))
        close()
        const notice=make('div','mark-notice','已加入对话')
        const parent=modal||document.body
        notice.style.cssText='position:fixed;z-index:2147483647;bottom:24px;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:12px;background:#25262aeb;color:white;font:13px system-ui;pointer-events:none'
        notice.setAttribute('role','status')
        parent.append(notice)
        setTimeout(()=>notice.remove(),1400)
        return
      }
      if(action==='copy'){
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
        status('已复制图片')
      }else{
        const link=make('a')
        link.href=URL.createObjectURL(blob)
        link.download=shot.name
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
        status('已导出 PNG')
      }
      saved=drawingState.last()
    }catch(error){
      if(!life.signal.aborted)status(action==='copy'?'复制失败，请下载图片':error.message)
    }finally{if(!life.signal.aborted)lock(false)}
  }

  function position(){
    if(!pane)return
    const {left,top,width,height}=pane.getBoundingClientRect()
    if(!width||!height)return close()
    Object.assign(dialog.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'})
  }
  function keydown(e){
    if(e.isComposing||e.target.closest?.('input,textarea,[contenteditable=true]'))return
    const key=e.key.toLowerCase()
    if(key==='escape'){
      if(!e.repeat)requestClose()
    }else if(!busy&&confirm.hidden&&drawingState){
      const cmd=e.metaKey||e.ctrlKey
      if(cmd&&key==='s')download.click()
      else if(cmd&&key==='c')copy.click()
      else if(cmd&&key==='enter')add.click()
      else if(cmd&&(key==='z'||key==='y'))(key==='y'||e.shiftKey?redo:undo).click()
      else if(key===' ')drawingState.pan(true)
      else return
    }else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const listen={signal:life.signal,capture:true}
  window.addEventListener('keydown',keydown,listen)
  window.addEventListener('keyup',e=>{if(e.key===' ')drawingState?.pan(false)},listen)
  dialog.onkeydown=e=>{if(!e.bubbles)keydown(e)}
  active=host
  signal.addEventListener('abort',close,{once:true})
  ;(modal||document.body).append(host)
  const watch=new MutationObserver(()=>{
    if(!source.isConnected||!container.contains(source))close()
  })
  watch.observe(container,{childList:true,subtree:true})
  life.signal.addEventListener('abort',()=>watch.disconnect(),{once:true})
  if(pane){
    const resize=new ResizeObserver(position)
    resize.observe(pane)
    life.signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
    window.addEventListener('resize',position,{signal:life.signal})
    position()
    if(life.signal.aborted)return
  }

  // The first gesture may finish before a document snapshot is ready.
  // Retain its pointer samples, including the press and release.
  let last=-Infinity,direction=0,pointer
  const pending=[]
  function cycle(e){
    const sign=Math.sign(e.deltaY),now=performance.now()
    if(!sign||!confirm.hidden||pointer!==undefined||drawingState?.drawing()||busy&&drawingState)return
    if(!e.deltaMode&&Math.abs(e.deltaY)<50&&direction===sign&&now-last<110)return
    direction=sign;last=now
    sample({type:'wheel',sign})
  }
  dialog.addEventListener('wheel',e=>{
    e.stopPropagation()
    if(!e.altKey||e.metaKey||e.ctrlKey)return
    e.preventDefault()
    menu.hidden=true
    cycle(e)
  },{passive:false})
  function sample(e){
    if(!drawingState){pending.push(e);return}
    if(e.type==='wheel')drawingState.cycle(e.sign)
    else if(e.type==='pointerdown')drawingState.down(e)
    else layer['on'+e.type](e)
  }
  function press(e){
    pointer=e.pointerId
    sample(e)
    if(dialog.hasPointerCapture&&e.isTrusted)dialog.setPointerCapture(pointer)
  }
  function forward(e){
    if(pointer===undefined||e.pointerId!==pointer)return
    e.stopImmediatePropagation?.()
    if(e.type!=='pointermove')pointer=undefined
    sample(e)
  }
  for(const type of ['pointermove','pointerup','pointercancel'])window.addEventListener(type,forward,listen)
  // A wheel gesture can be followed immediately by a stroke while the page
  // bitmap is still in transit. The dialog owns the pointer until release.
  dialog.addEventListener('pointerdown',e=>{
    if(drawingState||!busy||pointer!==undefined||e.target!==dialog||e.button!==0)return
    const r=source.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return
    e.preventDefault()
    press(e)
  })
  if(source.matches('iframe.site'))receiveFrameGesture(source,e=>{
    if(e.type==='escape')requestClose()
    else if(e.type==='pan')drawingState?.pan(e.held)
    else if(e.type==='undo'||e.type==='redo'){
      if(!busy&&confirm.hidden)drawingState?.[e.type].click()
    }
    else if(e.type==='wheel')cycle(e)
    else if(e.type!=='pointerdown')forward(e)
  },life.signal)
  if(initial?.type==='wheel')cycle(initial)
  if(initial?.type==='pointerdown')press(initial)
  lock(true)
  const capture=captureMark(source,name,life.signal,initial)
  capture.then(result=>{
    if(life.signal.aborted){result.canvas.width=0;return}
    if(!source.isConnected){result.canvas.width=0;close();return}
    shot=result
    title.textContent=title.title=shot.name
    layer=make('canvas')
    const figure=make('figure')
    figure.append(shot.canvas,layer)
    main.replaceChildren(figure)
    drawingState=drawing(shot,layer,main,bar,choice,life.signal,(a,b)=>{undo.disabled=a;redo.disabled=b})
    lock(false)
    pending.splice(0).forEach(sample)
    if(shot.partial)status('部分画布或媒体可能未显示，请核对后再导出')
  }).catch(error=>{
    if(!source.isConnected)return close()
    if(!life.signal.aborted){
      busy=false
      pending.length=0
      main.className='failed'
      main.textContent=error.name==='Error'?error.message:'无法获取当前画面，请退出后重试'
    }
  })
  return true
}
