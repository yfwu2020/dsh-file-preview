import {eligible,offer} from './promotion.js'

// Copy the visible pixels before DSH tears down the tab and revokes its
// blob URLs. Keep the original image mounted in case navigation is cancelled.
function freezePhoto(image,box,stage){
  if(!image?.complete||!image.naturalWidth||!image.naturalHeight)return false
  const rect=image.getBoundingClientRect()
  if(!rect.width||!rect.height)return false
  const canvas=document.createElement('canvas')
  canvas.dataset.frozenPhoto=''
  const style=getComputedStyle(image)
  Object.assign(canvas.style,{
    position:'absolute',left:rect.left-box.left+'px',top:rect.top-box.top+'px',
    width:rect.width+'px',height:rect.height+'px',
    borderRadius:style.borderRadius,boxShadow:style.boxShadow
  })
  // Bound temporary GPU memory even for manually enlarged images.
  const scale=Math.min(window.devicePixelRatio||1,4096/Math.max(rect.width,rect.height),
    Math.sqrt(8000000/(rect.width*rect.height)))
  canvas.width=Math.max(1,Math.round(rect.width*scale))
  canvas.height=Math.max(1,Math.round(rect.height*scale))
  const context=canvas.getContext('2d')
  if(!context)return false
  context.drawImage(image,0,0,canvas.width,canvas.height)
  stage.append(canvas)
  return true
}

// React replaces the tab body when switching files. Keep its already-rendered
// preview in the enclosing DSH pane until the replacement has something to paint.
export function holdPanel(art,fileId,address,signal,stat,take){
  const root=art.getRootNode(),host=root.host
  const pane=host.closest('[data-sidebar-right-panel]')
  const current=art.querySelector('.current')
  if(!pane||!current||current.dataset.fileId!==fileId||art.hasAttribute('aria-busy')||
     current.querySelector('.notice')||(!art.moveBefore&&current.querySelector('iframe,video,audio')))return
  const box=art.getBoundingClientRect(),base=pane.getBoundingClientRect()
  if(!box.width||!box.height||box.left<base.left-1||box.right>base.right+1)return
  const cover=document.createElement('div')
  cover.dataset.sessionHandoff=''
  cover.inert=true
  cover.dataset.mode=host.dataset.mode
  const scheme=new MutationObserver(()=>{
    cover.dataset.mode=document.body.hasAttribute('data-ds-dark-theme')?'dark':'light'
  })
  cover.style.cssText=`position:absolute;pointer-events:none;overflow:hidden;z-index:calc(var(--dsh-dockkit-dock-layer,10) + 1);left:${box.left-base.left}px;top:${box.top-base.top}px;width:${box.width}px;height:${box.height}px`
  const shadow=cover.attachShadow({mode:'open'})
  for(const style of root.children)if(style.tagName==='STYLE')shadow.append(style.cloneNode(true))
  const stage=document.createElement('div')
  stage.id='art'
  stage.style.cssText='inset:0;background:var(--surface);pointer-events:none'
  shadow.append(stage)
  pane.append(cover)
  // A slot only projects children of its own host. Preserve a read-only
  // snapshot across tab disposal, leaving the live React tree with its owner.
  const code=current.querySelector('slot')?.assignedElements()[0]
  if(code)cover.append(code.cloneNode(true))
  // A state-preserving move keeps decoded pixels, iframe and scroll position.
  function transfer(parent){
    if(parent.moveBefore){
      try{parent.moveBefore(current,null);return}
      catch(error){if(current.querySelector('iframe,video,audio'))throw error}
    }
    // Same-document fallback for static images and text on older hosts.
    parent.append(current)
  }
  const live=eligible(current,address,stat)
  if(!live&&current.querySelector('canvas.model,iframe,.site.pdf')){cover.remove();return}
  let frozen=false,withdraw
  if(!live)try{frozen=freezePhoto(current.querySelector('img.hero'),box,stage)}catch{/* Fall back to the live panel. */}
  if(frozen)current.dataset.frozenSource=''
  else{
    try{transfer(stage)}catch{cover.remove();return}
  }
  scheme.observe(document.body,{attributes:true,attributeFilter:['data-ds-dark-theme']})
  let frame
  const stop=new AbortController()
  const release=()=>{
    if(stop.signal.aborted)return
    stop.abort()
    if(frozen)delete current.dataset.frozenSource
    withdraw?.()
    scheme.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(timeout)
    try{
      if(!frozen&&!signal.aborted&&art.isConnected&&current.parentNode===stage&&current.classList.contains('current')){
        transfer(art)
      }
    }finally{cover.remove()}
  }
  const timeout=setTimeout(release,5000)
  if(live)withdraw=offer(host,address,current,live,release,()=>take(current))
  // A tab replacement blurs the previously focused control. This happens
  // before the new file is painted and must not dismiss the displayed image.
  for(const type of ['pointerdown','keydown','resize']){
    window.addEventListener(type,release,{capture:true,passive:true,signal:stop.signal})
  }
  const oldTab=host.closest('[data-sidebar-right-tab]')
  const source=current.querySelector('[data-quick-source]')
  let painted,decoding,plainSince
  function readyImage(img,previous){
    if(!img?.complete||!img.naturalWidth)return false
    const src=img.currentSrc||img.src
    if(img.decode){
      if(decoding?.image!==img||decoding.src!==src){
        const job=decoding={image:img,src,done:false}
        img.decode().then(()=>{job.done=true},()=>{if(decoding===job)decoding=null})
      }
      if(!decoding.done)return false
    }
    const box=img.getBoundingClientRect()
    if(!box.width||!box.height)return false
    // ResizeObserver can still constrain the native scrollport after load.
    // Require matching bounds on consecutive paints, even for the same img.
    const next=[box.left,box.top,box.width,box.height]
    painted={img,src,box:next}
    return previous?.img===img&&previous.src===src&&
      previous.box.every((n,i)=>Math.abs(n-next[i])<.25)
  }
  const check=()=>{
    if(!pane.isConnected||pane.getAttribute('aria-hidden')==='true')return release()
    // The pane can move during a tab change. Hit-test the live rectangle.
    const rect=cover.getBoundingClientRect()
    const tab=document.elementFromPoint?.(rect.left+rect.width/2,rect.top+rect.height/2)?.closest('[data-sidebar-right-tab]')
    const previous=painted
    painted=null
    if(tab&&pane.contains(tab)){
      const target=tab.querySelector('[data-textpreview-url]')
      if(target?.dataset.textpreviewUrl===address&&address){
        const body=target.querySelector('[data-textpreview-body]')
        if(body?.querySelector('[data-shared-ready],[data-textpreview-failed],[role=alert]'))return release()
        const surface=body?.querySelector('[data-image-preview] [data-document-zoom-surface]:not([hidden])')
        const img=surface?.querySelector('img')
        // Do not uncover the native placeholder between two colored surfaces.
        // Plain-only viewers must remain accessible if a grammar never loads.
        const plain=source&&body?.querySelector('[data-code-preview] pre:not(.shiki)')
        if(plain&&performance.now()-(plainSince??=performance.now())<450){
          frame=requestAnimationFrame(check)
          return
        }
        if(body?.childElementCount&&!body.querySelector('[data-document-loading],[data-session-fitting]')){
          if(body.querySelector('[data-image-preview]')){
            if(readyImage(img,previous))return release()
          }else if((!frozen&&!current.querySelector('img'))||body.querySelector('[data-code-preview],[data-textpreview-plain]')){
            if(previous===body)return release()
            painted=body
          }
        }
      }else if(!address){
        const next=tab.querySelector('[data-file-preview-body]')
        const panel=next?.shadowRoot?.querySelector('#art .current')
        if(panel?.dataset.fileId===fileId&&panel===previous)return release()
        painted=panel
      }else if(tab!==oldTab&&target&&!frozen)return release()
    }
    frame=requestAnimationFrame(check)
  }
  frame=requestAnimationFrame(check)
  return release
}
