const relayEvent='file-preview-mark-gesture'
export function bindMarkGestures(surface,mark,start,signal){
  function gesture(e){
    if(mark.getAttribute('aria-disabled')!=='false'||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    if(e.type==='wheel'?!e.deltaY:e.button!==0)return
    if(!start(e))return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  surface.addEventListener('pointerdown',gesture,{signal,capture:true})
  surface.addEventListener('wheel',gesture,{signal,capture:true,passive:false})
  surface.addEventListener(relayEvent,e=>{
    const {frame,sample}=e.detail
    if(mark.getAttribute('aria-disabled')==='false'&&frame.closest('.panel.current')&&
        frame.getBoundingClientRect().width)start(sample,frame)
  },{signal})
}

// Runs inside both kinds of iframe. Capture the very first Option gesture
// before the page can scroll, follow a link, focus a field or begin a drag.
export function optionRelay(win,send){
  let pointer,blockClick=false,editing=false
  const setEditing=value=>{editing=value}
  function input(e){
    if(!e.isTrusted||!send)return
    const {type,button,pointerId,clientX,clientY,deltaY,deltaMode}=e
    if(type==='click'){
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
      if(type==='wheel'||type==='pointerdown'){
        if(type==='pointerdown')blockClick=false
        if(!e.altKey||e.shiftKey||e.ctrlKey||e.metaKey)return
        if(type==='wheel'?!deltaY:button!==0)return
        if(type==='pointerdown'){
          pointer=pointerId
          blockClick=true
          e.target.setPointerCapture(pointer)
        }
      }else{
        if(pointer===undefined||pointerId!==pointer)return
        if(type!=='pointermove')pointer=undefined
      }
      send({type,button,pointerId,clientX,clientY,deltaY,deltaMode})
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
  for(const type of ['wheel','pointerdown','pointermove','pointerup','pointercancel','click','keydown','keyup']){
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
    if(!['wheel','pointerdown','pointermove','pointerup','pointercancel'].includes(type)||
      !Number.isFinite(clientX)||!Number.isFinite(clientY))return
    const r=frame.getBoundingClientRect()
    const sample={...data,clientX:r.left+clientX,clientY:r.top+clientY}
    if(receivers.has(frame))receivers.get(frame)(sample)
    else if(type==='wheel'||type==='pointerdown'){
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
