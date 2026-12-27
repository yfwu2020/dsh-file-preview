// DSH's image frame leaves 12 CSS pixels on each edge. Constrain the
// width by both dimensions before the browser computes the image height.
const gutter=24
export function fittedWidth(im,box){
  if(!im?.naturalWidth||!im.naturalHeight||box.clientWidth<=gutter||box.clientHeight<=gutter)return
  return Math.min(im.naturalWidth,box.clientWidth-gutter,
    (box.clientHeight-gutter)*im.naturalWidth/im.naturalHeight)
}

// Wheel zoom is an explicit gesture. Apple keyboards use Command, Windows
// (and other keyboards) use Control. Read this per event so tests and a
// platform switch never depend on a cached value.
export function zoomModifier(){
  const nav=globalThis.navigator
  const name=nav?.userAgentData?.platform||nav?.platform||nav?.userAgent||''
  return /mac|ios|iphone|ipad|ipod/i.test(name)?'metaKey':'ctrlKey'
}
export function isZoomWheel(event){
  return Boolean(event?.[zoomModifier()])&&!event.altKey&&!event.shiftKey
}
export function zoomWheelLabel(){
  return zoomModifier()==='metaKey'?'⌘':'Ctrl'
}

// Share middle-button panning across disk previews, uploads and session
// copies. Use the actual scrollport so both axes work even with hidden bars.
export function bindImagePan(container,signal,allowLeft){
  let drag
  container.addEventListener('pointerdown',e=>{
    if(e.button!==1&&!(e.button===0&&!e.altKey&&allowLeft?.()))return
    const image=e.target.closest('img.hero,[data-image-preview] img')
    const panel=image?.closest('.panel,[data-document-zoom-scrollport]')
    if(!panel||panel.scrollWidth<=panel.clientWidth&&panel.scrollHeight<=panel.clientHeight)return
    e.preventDefault()
    image.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,panel,x:e.clientX,y:e.clientY}
  },{signal,capture:true})
  container.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return
    drag.panel.scrollLeft+=drag.x-e.clientX
    drag.panel.scrollTop+=drag.y-e.clientY
    drag.x=e.clientX
    drag.y=e.clientY
  },{signal})
  const end=e=>{if(drag?.id===e.pointerId)drag=null}
  for(const type of ['pointerup','pointercancel','lostpointercapture'])container.addEventListener(type,end,{signal})
}

// The native viewer measures its scrollport for both layout and the zoom
// percentage. Constrain that same measurement only while auto-fit is on.
// Leave the native image, its drag handlers and manual zoom preferences alone.
export function watchNativeImage(content){
  const life=new AbortController()
  bindImagePan(content,life.signal)
  let image,frame,port,restore,restoreBar
  // DSH's built-in image viewer listens for Ctrl-wheel (including pinch).
  // Forward Command only to its image scrollport, keeping DSH's zoom state.
  content.addEventListener('wheel',e=>{
    if(e.defaultPrevented||!port?.contains(e.target)||!e.deltaY||!e.metaKey||e.ctrlKey||!isZoomWheel(e))return
    e.preventDefault()
    e.stopPropagation()
    port.dispatchEvent(new WheelEvent('wheel',{
      ctrlKey:true,cancelable:true,deltaMode:e.deltaMode,deltaY:e.deltaY,
      clientX:e.clientX,clientY:e.clientY
    }))
  },{passive:false,signal:life.signal})
  function fit(){
    if(!port)return
    const width=frame.dataset.documentZoomMode==='fit-width'&&!image.closest('[hidden]')
      ?fittedWidth(image,frame):undefined
    const limit=width!==undefined?width+gutter:0
    if(!limit||limit>=frame.clientWidth||width>=image.naturalWidth){
      restore?.()
      return
    }
    if(!restore){
      const el=port,{maxWidth,marginInline}=el.style
      restore=()=>{
        el.style.maxWidth=maxWidth
        el.style.marginInline=marginInline
        restore=null
      }
    }
    port.style.maxWidth=limit+'px'
    port.style.marginInline='auto'
  }
  const size=new ResizeObserver(fit)
  function sync(){
    const next=content.querySelector('[data-document-zoom-scrollport] [data-image-preview] [data-document-zoom-surface] img')
    const nextFrame=next?.closest('[data-document-zoom-frame]')
    const nextPort=next?.closest('[data-document-zoom-scrollport]')
    if(next!==image||nextFrame!==frame||nextPort!==port){
      restore?.()
      size.disconnect()
      image=next
      frame=nextFrame
      restoreBar?.()
      port=nextPort
      if(port){
        const old=port.style.overflowX
        port.style.overflowX='hidden'
        restoreBar=()=>{nextPort.style.overflowX=old}
      }else restoreBar=undefined
      if(frame)size.observe(frame)
    }
    if(frame)fit()
  }
  const changes=new MutationObserver(sync)
  changes.observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['data-document-zoom-mode','hidden','src']})
  content.addEventListener('load',sync,true)
  sync()
  return ()=>{
    life.abort()
    changes.disconnect()
    size.disconnect()
    content.removeEventListener('load',sync,true)
    restoreBar?.()
    restore?.()
  }
}

// Measure against the stage, never the already cropped photo panel.
// A small photo grows at its own aspect ratio until it reaches the same
// fit rectangle a large photo would have. Further zoom only moves pixels inside.
export function bindPhotoZoom(image,panel,signal){
  const stage=panel.parentElement
  let scale=1,x=0,y=0,drag,bounds
  const clamp=(value,limit)=>Math.max(-limit,Math.min(limit,value))
  function measure(){
    const box=stage.getBoundingClientRect()
    const w=image.naturalWidth,h=image.naturalHeight
    if(!w||!h||!box.width||!box.height)return
    const fit=Math.min(box.width/w,box.height/h)
    bounds={width:w*fit,height:h*fit,limit:Math.max(1,fit)}
    panel.style.setProperty('--photo-width',bounds.width+'px')
    panel.style.setProperty('--photo-height',bounds.height+'px')
  }
  function paint(){
    if(!bounds)measure()
    if(!bounds)return
    const extra=Math.max(0,scale/bounds.limit-1)
    x=clamp(x,bounds.width*extra/2)
    y=clamp(y,bounds.height*extra/2)
    panel.classList.toggle('photo-zoom',extra>0)
    image.style.transform=scale===1?'':'translate3d('+x+'px,'+y+'px,0) scale('+scale+')'
  }
  image.addEventListener('wheel',event=>{
    const {deltaY,deltaX,deltaMode}=event
    if(!deltaY||Math.abs(deltaX)>Math.abs(deltaY)||!isZoomWheel(event))return
    event.preventDefault()
    const pixels=deltaY*(deltaMode===1?32:deltaMode===2?160:1)
    const next=Math.max(.25,Math.min(16,scale*Math.exp(clamp(-pixels*.002,.4))))
    if(next===scale)return
    const box=panel.getBoundingClientRect()
    if(!bounds)measure()
    if(!bounds)return
    // While the frame itself is growing, the photo stays centered.
    const ratio=Math.max(next,bounds.limit)/Math.max(scale,bounds.limit)
    x+=(event.clientX-box.left-box.width/2-x)*(1-ratio)
    y+=(event.clientY-box.top-box.height/2-y)*(1-ratio)
    scale=Math.abs(1-next)<.00001?1:next
    paint()
  },{signal,passive:false})
  image.addEventListener('dblclick',()=>{
    scale=1
    paint()
  },{signal})
  image.addEventListener('pointerdown',e=>{
    if((e.button!==0&&e.button!==1)||!panel.classList.contains('photo-zoom'))return
    e.preventDefault()
    image.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY}
  },{signal})
  image.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return
    x+=e.clientX-drag.x
    y+=e.clientY-drag.y
    drag.x=e.clientX;drag.y=e.clientY
    paint()
  },{signal})
  image.addEventListener('lostpointercapture',()=>{drag=null},{signal})
  const resize=new ResizeObserver(()=>{
    bounds=undefined
    if(scale>1)paint()
  })
  resize.observe(stage)
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
}
