const relayEvent='file-preview-mark-gesture'
export function bindMarkGestures(surface,mark,start,signal,preview){
  // Option is a reversible preview. Don't capture a page or steal focus
  // until a pointer press starts the editor.
  let point,tip
  function hide(){tip?.remove();tip=null}
  function leave(){point=null;hide()}
  function hover(e){
    if(!point||!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey||e.buttons||
      mark.getAttribute('aria-disabled')!=='false')return hide()
    const brush=preview()
    if(!brush)return hide()
    if(!tip){
      tip=document.createElement('span')
      tip.setAttribute('aria-hidden','true')
      const d=Math.max(6,brush.width)
      tip.style.cssText='position:fixed;left:0;top:0;z-index:2147483600;pointer-events:none;box-sizing:content-box;border:1.5px solid white;box-shadow:0 1px 5px #0004;border-radius:50%;width:'+d+'px;height:'+d+'px;background:'+brush.color
      ;(surface.closest('dialog')||document.body).append(tip)
      if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
        tip.animate?.([{scale:'.25',opacity:0},{scale:'1',opacity:1}],{duration:220,easing:'cubic-bezier(.2,.9,.3,1.2)'})
    }
    tip.style.transform='translate('+(point.clientX+9)+'px,'+(point.clientY+12)+'px)'
  }
  surface.addEventListener('pointermove',e=>{
    point={clientX:e.clientX,clientY:e.clientY}
    hover(e)
  },{signal,capture:true})
  surface.addEventListener('pointerleave',leave,{signal})
  window.addEventListener('keydown',hover,{signal})
  window.addEventListener('keyup',hover,{signal})
  window.addEventListener('blur',leave,{signal})
  signal.addEventListener('abort',leave,{once:true})
  function gesture(e){
    if(mark.getAttribute('aria-disabled')!=='false'||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    if(e.button!==0&&e.button!==2)return
    leave()
    if(!start(e))return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  surface.addEventListener('pointerdown',gesture,{signal,capture:true})
  surface.addEventListener(relayEvent,e=>{
    const {frame,sample}=e.detail
    if(mark.getAttribute('aria-disabled')!=='false'||!frame.closest('.panel.current')||
        !frame.getBoundingClientRect().width)return
    if(sample.type==='tip'){point=sample;hover(sample);return}
    if(sample.type!=='pointerdown')return
    leave()
    start(sample,frame)
  },{signal})
}

// Runs inside both kinds of iframe. Capture the very first Option gesture
// before the page can scroll, follow a link, focus a field or begin a drag.
export function optionRelay(win,send){
  let pointer,blockClick=false,blockContext=false,editing=false,point,showing=false
  const setEditing=value=>{editing=value}
  function input(e){
    if(!e.isTrusted||!send)return
    const {type,button,pointerId,clientX,clientY}=e
    if(type==='pointermove')point={clientX,clientY}
    if(!editing&&pointer===undefined&&point&&(type==='pointermove'||type==='keydown'||type==='keyup'||type==='blur')){
      const altKey=type!=='blur'&&e.altKey&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey
      if(altKey||showing)send({type:'tip',...point,altKey})
      showing=altKey
    }
    if(type==='blur')return
    if(type==='contextmenu'){
      // The browser can dispatch this before the parent acknowledges entry.
      if(!blockContext)return
      blockContext=false
    }else if(type==='click'){
      if(!blockClick)return
      blockClick=false
    }else if(type==='keydown'||type==='keyup'){
      if(!editing)return
      if(e.key===' ')send({type:'pan',held:type==='keydown'})
      else if(type==='keydown'&&!e.repeat){
        if(e.key==='Escape')send({type:'escape'})
        if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z')send({type:e.shiftKey?'redo':'undo'})
      }
    }else{
      if(type==='pointerdown'){
        blockClick=blockContext=false
        if(!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey||button!==0&&button!==2)return
        pointer=pointerId
        blockClick=button===0
        blockContext=button===2
        e.target.setPointerCapture(pointer)
      }else{
        if(pointer===undefined||pointerId!==pointer)return
        if(type!=='pointermove')pointer=undefined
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
    port.onmessage=e=>setEditing(e.data===true)
    win.addEventListener('pagehide',()=>port.close(),{once:true})
  },true)
  for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click','contextmenu','keydown','keyup','blur']){
    win.addEventListener(type,input,{capture:true,passive:false})
  }
  return setEditing
}

const receivers=new WeakMap(),modes=new WeakMap()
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
    if(['escape','pan','undo','redo'].includes(data.type)){receivers.get(frame)?.(data);return}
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
