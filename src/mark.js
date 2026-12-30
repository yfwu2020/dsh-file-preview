import {make} from './content.js'
import {bindTheme,statusFor} from './theme.js'
import {addMarkedImage} from './mark-attachment.js'
import {captureMark,markSource} from './mark-capture.js'
import {bindMarkGestures,receiveFrameGesture,finishOption} from './mark-gestures.js'
import {drawing,brushPreview} from './mark-drawing.js'
import {button} from './mark-ui.js'
import {popup} from './mark-popup.js'
import {confirmDraft} from './mark-confirm.js'
import {brushTip,ripple} from './mark-tip.js'
import css from './mark.css'

let active
const starts=new WeakMap()
export function marking(){return !!active}
export function bindMarkSurface(surface,mark,signal){
  bindMarkGestures(surface,mark,starts.get(mark),signal,brushTip(surface,signal),()=>!active&&brushPreview())
}
export function markButton(parent,options,surface,signal){
  const mark=button(parent,'画笔标记','pen',()=>start())
  function start(event,frame,tip){
    if(active||mark.getAttribute('aria-disabled')==='true')return
    const target=options()
    if(frame&&markSource(target.container)!==frame)return
    if(event&&!frame&&!event.composedPath().includes(target.container))return
    return openMark(target,event,tip,mark)
  }
  starts.set(mark,start)
  mark.setAttribute('aria-disabled','true')
  mark.setAttribute('aria-description','Option 拖动画笔，按住片刻再拖出方框，右键调色')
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
function openMark({ctx,id,name,container,pane,signal,modal,save},initial,tip,mark){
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
  const bar=make('div','bar'),actions=make('div','actions')
  const title=make('strong','',name)
  title.hidden=menu.hidden=true
  menu.setAttribute('role','menu')
  dialog.append(title,main,footer,menu)
  footer.append(bar,actions)
  const status=statusFor(dialog,life.signal)
  let drawingState,shot,layer,busy=false
  function close(){
    if(life.signal.aborted)return
    signal.removeEventListener('abort',close)
    life.abort()
    host.remove()
    if(shot)shot.canvas.width=layer.width=0
    active=null
  }
  let dismiss
  function exit(){
    if(!save||!drawingState)return close()
    if(busy||dismiss)return
    if(drawingState.drawing())drawingState.escape()
    const changes=drawingState.changes()
    if(!changes.ink&&!changes.region)return close()
    popupMenu.close()
    dismiss=confirmDraft(dialog,changes,result=>{
      dismiss=null
      if(result==='discard')close()
      else if(result!=='back')output(result,result==='crop'?changes.region:undefined)
    })
  }
  function requestClose(){
    if(busy&&drawingState)return
    if(popupMenu.open){popupMenu.close();return}
    if(drawingState?.escape())return
    exit()
  }

  const more=button(actions,'更多操作','more',()=>{
    if(!drawingState||busy||drawingState.drawing())return
    popupMenu.toggle()
  })
  const popupMenu=popup(dialog,more,menu,life.signal)
  const confirm=save&&button(actions,'保存到草稿','check',exit)
  if(confirm)confirm.className='save'
  const cancel=button(actions,'退出标记','close',exit)
  function item(label,icon,action,shortcut=''){
    const el=button(menu,label,icon,()=>{popupMenu.close();action()})
    el.setAttribute('role','menuitem')
    el.append(make('span','',label),make('kbd','',shortcut))
    return el
  }
  const mod=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘':'Ctrl+'
  const add=save?item('保存到草稿','check',exit,mod+'↵'):item('加入到对话','add',()=>output('add'),mod+'↵')
  if(!save)add.title='添加到对话'
  const copy=item('复制','copy',()=>output('copy'),mod+'C')
  const download=item('下载','download',()=>output('download'),mod+'S')
  // A focused sandbox can relay edits but never trigger host output.
  if(source.matches('iframe')&&source.getRootNode().activeElement===source){
    for(const el of [add,copy,download])el.querySelector('kbd').hidden=true
  }
  menu.append(make('hr'))
  const undo=item('撤销','undo',()=>drawingState.undo.click(),mod+'Z')
  const redo=item('重做','redo',()=>drawingState.redo.click(),mod+'⇧Z')
  dialog.oncontextmenu=e=>{
    e.preventDefault()
    e.stopPropagation()
  }
  // Consume the whole click in the overlay. Closing on the press alone
  // would let the release reach a link or control in the live preview.
  let exitPress,exitHeld=false
  function option(held){
    exitHeld=held
    drawingState?.option(held)
  }
  function plainOption(e){return e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey}
  dialog.addEventListener('pointerdown',e=>{
    if(dismiss)return
    if(e.button===0&&plainOption(e)&&pointer===undefined&&!(busy&&drawingState)){
      e.preventDefault()
      e.stopImmediatePropagation()
      exitPress={id:e.pointerId,x:e.clientX,y:e.clientY}
      if(e.isTrusted)dialog.setPointerCapture?.(e.pointerId)
      return
    }
    if(popupMenu.open&&!menu.contains(e.target)&&!more.contains(e.target)){
      popupMenu.close()
      e.preventDefault()
      e.stopPropagation()
    }
  },true)
  function exitDrag(e){
    if(!exitPress||exitPress.id!==e.pointerId)return
    if(Math.hypot(e.clientX-exitPress.x,e.clientY-exitPress.y)>6)exitPress.dragged=true
  }
  dialog.addEventListener('pointermove',exitDrag,true)
  dialog.addEventListener('pointerup',e=>{
    if(!exitPress||e.pointerId!==exitPress.id)return
    e.preventDefault()
    e.stopImmediatePropagation()
    exitDrag(e)
    const {dragged}=exitPress
    exitPress=null
    if(dragged)return
    ripple(modal||document.body,e,brushPreview().color)
    finishOption(mark,source,e)
    exit()
  },true)
  dialog.addEventListener('pointercancel',()=>{exitPress=null},true)
  // Don't dismiss a focused web control by interacting with our tools.
  dialog.onmousedown=e=>e.preventDefault()
  function lock(value){
    busy=value
    drawingState?.lock(value)
    more.disabled=copy.disabled=download.disabled=add.disabled=value
    cancel.disabled=value&&!!drawingState
    if(confirm)confirm.disabled=add.disabled=value||!drawingState?.hasChanges()
    main.inert=bar.inert=value
  }
  async function output(action,marks){
    if(!drawingState||busy||drawingState.drawing())return
    popupMenu.close()
    lock(true)
    let count=0
    try{
      if(save&&(action==='save'||action==='crop')){
        drawingState.finishInk()
        const blob=await exportPNG(shot.canvas,layer,marks)
        if(life.signal.aborted)return
        const filename=name.replace(/\.[^.]+$/,'')+'.png'
        save(new File([blob],filename,{type:'image/png'}),marks)
        close()
        return
      }
      const targets=drawingState.prepare(action==='add',marks)
      if(!targets.length){status('截图已加入对话');return}
      if(action==='add'){
        let editor,remaining
        // Encode one region at a time. Only mark it as accepted after DSH
        // has appended the attachment to this conversation's draft.
        for(const {mark,region,number} of targets){
          const blob=await exportPNG(shot.canvas,layer,region)
          if(life.signal.aborted)return
          const filename=number?shot.name.replace(/\.png$/i,'-'+number+'.png'):shot.name
          editor=addMarkedImage(ctx,id,new File([blob],filename,{type:'image/png'}))
          count++
          remaining=drawingState.accepted(mark)
        }
        const parent=modal||document.body
        try{drawingState.fly(parent,editor)}catch{}
        if(remaining){
          status('已加入 '+count+' 张，还可添加 '+remaining+' 张')
          return
        }
        const notice=make('div','mark-notice',count>1?'已加入 '+count+' 张截图':'已加入对话')
        notice.style.cssText='position:fixed;z-index:2147483647;bottom:24px;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:12px;background:#25262aeb;color:white;font:13px system-ui;pointer-events:none'
        notice.setAttribute('role','status')
        close()
        parent.append(notice)
        setTimeout(()=>notice.remove(),1400)
        return
      }
      const blob=await exportPNG(shot.canvas,layer,targets[0].region)
      if(life.signal.aborted)return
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
    }catch(error){
      if(!life.signal.aborted)status(action==='copy'?'复制失败，请下载图片':(count?'已加入 '+count+' 张。':'')+error.message)
    }finally{if(!life.signal.aborted)lock(false)}
  }

  function position(){
    if(!pane)return
    const {left,top,width,height}=pane.getBoundingClientRect()
    if(!width||!height)return close()
    Object.assign(dialog.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'})
  }
  function keydown(e){
    if(dismiss){
      if(e.key==='Escape'){
        e.preventDefault()
        e.stopImmediatePropagation()
        if(!e.repeat)dismiss()
      }
      return
    }
    if(!e.repeat&&(e.key==='Alt'||e.altKey))option(plainOption(e))
    if(e.isComposing||e.target.closest?.('input,textarea,[contenteditable=true]'))return
    const key=e.key.toLowerCase()
    if(key==='escape'){
      if(!e.repeat)requestClose()
    }else if(!busy&&drawingState){
      const cmd=e.metaKey||e.ctrlKey
      if(cmd&&['0','-','=','+'].includes(key))drawingState.zoom(key==='0'?0:key==='-'?0.8:1.25)
      else if(cmd&&key==='s')download.click()
      else if(cmd&&key==='c')copy.click()
      else if(cmd&&key==='enter')add.click()
      else if(cmd&&(key==='z'||key==='y'))(key==='y'||e.shiftKey?redo:undo).click()
      else if(key==='delete'||key==='backspace'){
        if(!e.repeat)drawingState.deleteSelected()
      }
      else if(key===' ')drawingState.pan(true)
      else return
    }else return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const listen={signal:life.signal,capture:true}
  window.addEventListener('keydown',keydown,listen)
  window.addEventListener('keyup',e=>{
    if(e.key==='Alt'||e.altKey)option(plainOption(e))
    if(e.key===' ')drawingState?.pan(false)
  },listen)
  window.addEventListener('blur',()=>{exitPress=null;option(false)},listen)
  dialog.onkeydown=e=>{if(!e.bubbles)keydown(e)}
  active=host
  signal.addEventListener('abort',close,{once:true})
  ;(modal||document.body).append(host)
  if(save){
    // Tab must not reach a background thumbnail or Close while there is
    // unconfirmed ink. The image stays mounted at its original transform.
    const viewer=modal.querySelector('#viewer')
    viewer.inert=true
    life.signal.addEventListener('abort',()=>{viewer.inert=false},{once:true})
  }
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
  let pointer
  const pending=[]
  // Only release the preview cursor after the overlay can take over.
  let dot=tip?.take()
  if(dot)dialog.append(dot)
  if(initial?.button===0)ripple(modal||document.body,initial,brushPreview().color)
  function handoff(){
    dot?.remove()
    dot=null
  }
  // Keep scrolling within the overlay, including while the snapshot is loading.
  dialog.addEventListener('wheel',e=>e.stopPropagation(),{passive:true})
  function sample(e,now=performance.now()){
    if(!drawingState){
      if(dot){dot.style.left=e.clientX+'px';dot.style.top=e.clientY+'px'}
      pending.push({e,now})
      return
    }
    drawingState.sample(e,now)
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
  // After button entry, capture an immediate stroke even before the bitmap arrives.
  dialog.addEventListener('pointerdown',e=>{
    if(drawingState||!busy||pointer!==undefined||e.target!==dialog||e.button!==0)return
    const r=source.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return
    e.preventDefault()
    press(e)
  })
  if(source.matches('iframe.site'))receiveFrameGesture(source,e=>{
    if(e.type==='option')option(e.held===true)
    else if(e.type==='cursor')drawingState?.nativeCursor(e.cursor)
    else if(e.type==='escape')requestClose()
    else if(e.type==='pan')drawingState?.pan(e.held)
    else if(e.type==='delete'){if(!busy)drawingState?.deleteSelected()}
    else if(e.type==='undo'||e.type==='redo'){
      if(!busy)drawingState?.[e.type].click()
    }
    else if(e.type!=='pointerdown')forward(e)
  },life.signal)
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
    drawingState=drawing({shot,layer,main,bar,item,draft:!!save,signal:life.signal,initial,
      historyChanged(a,b,empty){
        undo.disabled=a;redo.disabled=b
        if(save)confirm.disabled=add.disabled=empty
      },add:save?exit:marks=>output('add',marks),say:status})
    drawingState.option(exitHeld)
    handoff()
    lock(false)
    pending.splice(0).forEach(({e,now})=>sample(e,now))
    dialog.classList.add('ready')
    if(shot.partial)status('部分画布或媒体可能未显示，请核对后再导出')
  }).catch(error=>{
    if(!source.isConnected)return close()
    if(!life.signal.aborted){
      handoff()
      busy=false
      pending.length=0
      dialog.classList.add('ready')
      main.className='failed'
      main.textContent=error.name==='Error'?error.message:'无法获取当前画面，请退出后重试'
    }
  })
  return true
}
