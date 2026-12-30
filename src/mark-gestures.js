const relayEvent='file-preview-mark-gesture'
// The modifier may still be down as the preview is uncovered. Wait for a
// release or a fresh key press before offering the pen again.
const finishing=new WeakSet()
export function finishOption(mark,source,e){
  const relay=modes.get(source)
  if(!relay){
    if(e.altKey)finishing.add(mark)
    return
  }
  // The iframe didn't receive pointer moves while the editor covered it.
  const r=source.getBoundingClientRect()
  relay({type:'return-point',x:e.clientX-r.left,y:e.clientY-r.top,held:e.altKey})
}
export function bindMarkGestures(surface,mark,start,signal,tip,preview){
  // Option is a reversible preview. Don't capture a page or steal focus
  // until a pointer press starts the editor.
  let point,node,frame,requested=false
  function hide(immediate){
    const release=frame&&requested&&modes.get(frame)
    tip.hide(immediate,point,node,release?()=>release('cursor-off'):null)
    requested=false
  }
  function leave(){
    hide(true)
    point=node=frame=null
  }
  function hover(e){
    if(!e.altKey||e.key==='Alt'&&e.type==='keydown'&&!e.repeat)finishing.delete(mark)
    if(finishing.has(mark)||!point||!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey||e.buttons||
      mark.getAttribute('aria-disabled')!=='false')return hide()
    const brush=preview()
    if(!brush)return hide(true)
    if(frame&&e.type==='keydown'){
      requested=true
      if(!e.repeat)modes.get(frame)?.('cursor-on')
      return
    }
    tip.show(point,node,brush,frame&&modes.get(frame))
  }
  function track(e){
    const target=e.composedPath()[0]
    if(frame&&frame!==target)leave()
    node=target
    frame=node.matches?.('iframe.site')?node:null
    point={clientX:e.clientX,clientY:e.clientY}
    if(!frame)hover(e)
  }
  for(const type of ['pointerover','pointermove'])surface.addEventListener(type,track,{signal,capture:true})
  surface.addEventListener('pointerleave',leave,{signal})
  window.addEventListener('keydown',hover,{signal})
  window.addEventListener('keyup',hover,{signal})
  window.addEventListener('blur',leave,{signal})
  signal.addEventListener('abort',leave,{once:true})
  function gesture(e){
    if(mark.getAttribute('aria-disabled')!=='false'||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    if(e.button!==0&&e.button!==2)return
    const started=start(e,null,tip)
    leave()
    if(!started)return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  surface.addEventListener('pointerdown',gesture,{signal,capture:true})
  surface.addEventListener(relayEvent,e=>{
    const {frame:source,sample}=e.detail
    if(mark.getAttribute('aria-disabled')!=='false'||!source.closest('.panel.current')||
        !source.getBoundingClientRect().width)return
    if(sample.type==='tip'){
      if(sample.left){if(frame===source)leave();return}
      if(sample.request&&!requested)return
      frame=source
      node=null
      point=sample
      requested=requested||!!sample.altKey
      hover(sample)
      return
    }
    if(sample.type!=='pointerdown')return
    start(sample,source,tip)
    leave()
  },{signal})
}

// Runs inside both kinds of iframe. Capture the very first Option gesture
// before the page can scroll, follow a link, focus a field or begin a drag.
export function optionRelay(win,send){
  let pointer,blockClick=false,blockContext=false,editing=false,point,showing=false
  let node,cursor,finishing=false,masked=false
  function hideCursor(target){
    if(node===target)return
    cursor?.cancel()
    node=target
    cursor=node?.animate?.({cursor:['none','none']},{duration:1,fill:'both'})
  }
  function setEditing(value){
    if(value?.type==='cursor-at'){
      if(editing&&send){
        const target=win.document.elementFromPoint(value.x,value.y)
        const cursor=target&&win.getComputedStyle(target).cursor
        // Only pass a built-in cursor keyword, never a page-provided URL.
        send({type:'cursor',cursor:/^[a-z-]+$/.test(cursor||'')?cursor:'default'})
      }
      return
    }
    if(value==='cursor-mask'){
      if(!editing&&showing&&point){
        masked=true
        hideCursor(point.target)
      }
      return
    }
    if(value?.type==='return-point'){
      finishing=value.held
      hideCursor(null)
      const target=win.document.elementFromPoint(value.x,value.y)
      point=target?{clientX:value.x,clientY:value.y,target}:null
      return
    }
    if(value==='cursor-on'){
      finishing=false
      if(!editing&&point&&send){
        showing=true
        send({type:'tip',clientX:point.clientX,clientY:point.clientY,altKey:true,request:true})
      }
      return
    }
    if(value!=='cursor-off')editing=value===true
    // A captured first stroke still uses the iframe element's cursor
    // even after the outer editor is visible.
    if(pointer!==undefined&&value!==false)return
    masked=showing=false
    hideCursor(null)
  }
  function input(e){
    if(!e.isTrusted||!send)return
    const {type,button,pointerId,clientX,clientY}=e
    if(type==='blur'||type==='pointerleave'){
      if(e.target!==win.document&&e.target!==win)return
      if(point)send({type:'tip',left:true,clientX:point.clientX,clientY:point.clientY})
      point=null
      masked=showing=false
      hideCursor(null)
      return
    }
    if(!e.altKey||e.key==='Alt'&&type==='keydown'&&!e.repeat)finishing=false
    const entered=type==='pointermove'&&!point
    if(type==='pointermove')point={clientX,clientY,target:e.composedPath()[0]}
    if(!editing&&pointer===undefined&&point&&(type==='pointermove'||type==='keydown'||type==='keyup')){
      const altKey=!finishing&&e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.buttons
      if(masked)hideCursor(point.target)
      if(entered||altKey||showing)send({type:'tip',clientX:point.clientX,clientY:point.clientY,altKey})
      if(altKey)showing=true
    }
    if(type==='contextmenu'){
      // The browser can dispatch this before the parent acknowledges entry.
      if(!blockContext)return
      blockContext=false
    }else if(type==='click'){
      if(!blockClick)return
      blockClick=false
    }else if(type==='keydown'||type==='keyup'){
      if(!editing)return
      if(!e.repeat&&(e.key==='Alt'||e.altKey))send({type:'option',held:e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey})
      if(e.key===' ')send({type:'pan',held:type==='keydown'})
      else if(type==='keydown'&&!e.repeat){
        if(e.key==='Delete'||e.key==='Backspace')send({type:'delete'})
        if(e.key==='Escape')send({type:'escape'})
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z')send({type:e.shiftKey?'redo':'undo'})
      }
    }else{
      if(type==='pointerdown'){
        blockClick=blockContext=false
        if(!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey||button!==0&&button!==2)return
        masked=true
        hideCursor(e.composedPath()[0])
        pointer=pointerId
        blockClick=button===0
        blockContext=button===2
        e.target.setPointerCapture(pointer)
      }else{
        if(pointer===undefined||pointerId!==pointer)return
        if(type!=='pointermove'){
          pointer=undefined
          masked=showing=false
          hideCursor(null)
        }
      }
      send({type,button,pointerId,clientX,clientY})
    }
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  if(!send)win.addEventListener('message',e=>{
    if(!e.isTrusted||e.source!==win.parent||e.data!=='dsh:mark-port'||!e.ports[0])return
    e.stopImmediatePropagation()
    const port=e.ports[0]
    send=port.postMessage.bind(port)
    port.onmessage=e=>setEditing(e.data)
    win.addEventListener('pagehide',()=>port.close(),{once:true})
  },true)
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click','contextmenu','keydown','keyup','blur','pointerleave']){
    win.addEventListener(type,input,{capture:true,passive:false})
  }
  return setEditing
}

const receivers=new WeakMap(),modes=new WeakMap()
export function requestFrameCursor(frame,clientX,clientY){
  const r=frame.getBoundingClientRect()
  modes.get(frame)?.({type:'cursor-at',x:clientX-r.left,y:clientY-r.top})
}
export function receiveFrameGesture(frame,receive,signal){
  receivers.set(frame,receive)
  modes.get(frame)?.(true)
  signal.addEventListener('abort',()=>{
    modes.get(frame)?.(false)
    receivers.delete(frame)
  },{once:true})
}

// Each frame owns its port, including when a live thumbnail is adopted.
// Never accept commands from a page or route to another preview.
export function connectFrameGestures(frame){
  function receive(data){
    if(!frame.isConnected||!data)return
    if(data.type==='cursor'){
      if(typeof data.cursor==='string'&&/^[a-z-]+$/.test(data.cursor))receivers.get(frame)?.(data)
      return
    }
    if(['escape','pan','undo','redo','delete','option'].includes(data.type)){receivers.get(frame)?.(data);return}
    const {type,clientX,clientY}=data
    if(!['tip','pointerdown','pointermove','pointerup','pointercancel'].includes(type)||
      !Number.isFinite(clientX)||!Number.isFinite(clientY))return
    const r=frame.getBoundingClientRect()
    const sample={...data,clientX:r.left+clientX,clientY:r.top+clientY}
    if(receivers.has(frame)){
      if(type!=='tip')receivers.get(frame)(sample)
    }else if(type==='tip'||type==='pointerdown'){
      frame.dispatchEvent(new CustomEvent(relayEvent,{bubbles:true,composed:true,detail:{frame,sample}}))
    }
  }
  if(!frame.contentWindow)return
  if(frame.getAttribute('sandbox')==='allow-same-origin')modes.set(frame,optionRelay(frame.contentWindow,receive))
  else if(typeof MessageChannel==='function'){
    const {port1,port2}=new MessageChannel()
    port1.onmessage=e=>receive(e.data)
    modes.set(frame,value=>port1.postMessage(value))
    frame.contentWindow.postMessage('dsh:mark-port','*',[port2])
  }
  if(receivers.has(frame))modes.get(frame)?.(true)
}
