import {mountPanel} from './content.js'

// Only the newest request may take over the stage. Keep the incoming panel
// connected so web documents can load before becoming visible.
export function createStage(container,read,openNative,signal,{cacheSize=0,fadeIn=false,fullscreen=false,onShow=()=>{}}={}){
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const positions=new Map(),cache=new Map()
  let current,pending,transition,lastRequest=-Infinity
  // A read-only first screen must never satisfy a request for a whole file.
  const key=file=>file.quickText?'head:'+file.id:file.htmlMode==='interactive'?'interactive:'+file.id:file.id
  const remember=({file,panel})=>{
    positions.set(key(file),[panel.querySelector('.paper,.site.pdf')?.scrollTop||0,panel.scrollLeft,panel.scrollTop])
    panel.querySelectorAll('video,audio').forEach(el=>el.pause())
  }
  // A quick A → B → A can request A while it is still fading out.
  // Reuse only detached panels, never the live outgoing layer.
  function retire({file,panel,controller}){
    controller.abort()
    panel.remove()
    if(signal.aborted||!cacheSize||panel.querySelector('iframe,canvas.model,.site.pdf,slot')||pending?.file.id===file.id)return
    cache.set(key(file),panel)
    if(cache.size>cacheSize)cache.delete(cache.keys().next().value)
  }
  function cancelPending(){
    if(!pending)return
    pending.controller.abort()
    pending.panel.remove()
    pending=null
    container.removeAttribute('aria-busy')
  }
  signal.addEventListener('abort',()=>{
    cancelPending()
    current?.controller.abort()
    transition?.finish()
    cache.clear()
  },{once:true})
  function commit(entry){
    if(signal.aborted||entry!==pending)return
    if(transition){
      // Don't hold a ready thumbnail behind a whole 112ms dissolve. Let
      // the visible blend complete quickly without snapping it to opaque.
      transition.hurry()
      return
    }
    const old=current
    if(old)remember(old)
    current=entry
    pending=null
    const {panel,file}=entry
    container.removeAttribute('aria-busy')
    panel.inert=false
    panel.className='panel current'
    onShow(file,panel)
    const [y,x0,y0]=positions.get(key(file))||[0,0,0]
    const paper=panel.querySelector('.paper,.site.pdf')
    if(paper)paper.scrollTop=y
    panel.scrollLeft=x0;panel.scrollTop=y0
    if(!old)return
    // Keep the outgoing model or projected code block alive through the sidebar fade.
    if(!old.panel.querySelector('canvas.model,.site.pdf,slot,iframe'))old.controller.abort()
    // Fullscreen swaps both panels in the same paint. Only the sidebar
    // opts into a fade, and only on its incoming opaque surface.
    if(!fadeIn||motion.matches){
      retire(old)
      return
    }
    old.panel.inert=true
    old.panel.classList.replace('current','leaving')
    panel.style.background='var(--surface)'
    const normal=file.quickText||old.file.quickText?64:112
    const timing={duration:entry.rapid?36:normal,easing:'linear',fill:'both'}
    const input=panel.animate([{opacity:0},{opacity:1}],timing)
    let resolve
    const done=new Promise(r=>{resolve=r})
    function finish(){
      if(transition?.finish!==finish)return
      transition=null
      retire(old)
      panel.style.removeProperty('background')
      input.cancel()
      resolve()
      if(pending?.ready)commit(pending)
    }
    function hurry(){
      const remaining=timing.duration-(input.currentTime??0)
      if(remaining>18)input.updatePlaybackRate?.(Math.min(6,remaining/18))
    }
    transition={finish,done,hurry}
    input.onfinish=input.oncancel=finish
  }
  const present=file=>{
    if(signal.aborted||(pending&&key(pending.file)===key(file)))return
    cancelPending()
    // A short attachment can stay in place when the user confirms it.
    const complete=current?.file.id===file.id&&file.sidebarMarkdown&&!file.quickText&&
      current.panel.querySelector('.markdown[data-complete]')
    if(current&&(key(current.file)===key(file)||complete)){onShow(file,current.panel);return}
    const controller=new AbortController()
    const saved=cache.get(key(file))
    cache.delete(key(file))
    let markReady
    const now=performance.now()
    const rapid=fadeIn&&now-lastRequest<140
    lastRequest=now
    const entry={file,controller,rapid,ready:false,loaded:new Promise(r=>{markReady=r})}
    controller.signal.addEventListener('abort',markReady,{once:true})
    const ready=()=>{
      if(entry!==pending)return
      entry.ready=true
      markReady()
      commit(entry)
    }
    const panel=saved||mountPanel(file,read,openNative,controller.signal,ready,fullscreen)
    entry.panel=panel
    pending=entry
    panel.inert=true
    panel.className='panel pending'
    container.setAttribute('aria-busy','true')
    container.append(panel)
    if(saved)ready()
  }
  // Do not jump to the last frame when a click lands mid-fade. A ready
  // selection queued behind an earlier fade can start as that fade ends.
  present.settle=async (id,request)=>{
    // A click can beat decoding or syntax highlighting. Give the frame a chance
    // to finish, without blocking native navigation on a stalled read.
    if(pending?.file.id===id&&!pending.ready&&(['图片','网页','PDF','3D 模型'].includes(pending.file.kind)||pending.file.quickText)){
      let timer
      try{await Promise.race([pending.loaded,new Promise(r=>{timer=setTimeout(r,300)})])}
      finally{clearTimeout(timer)}
    }
    while(transition&&!signal.aborted&&!request.aborted&&
          (current?.file.id===id||pending?.file.id===id)){
      await transition.done
    }
  }
  // Seed the stage before its first show(). The existing photo is also
  // the one we must restore after a later, cancelled hover.
  present.adopt=(file,panel)=>{
    if(current||pending)throw Error('stage already mounted')
    if(container.moveBefore){
      try{container.moveBefore(panel,null)}catch{container.append(panel)}
    }else container.append(panel)
    current={file,panel,controller:new AbortController()}
  }
  present.take=panel=>{
    if(current?.panel!==panel)return
    current.controller.abort()
    current=null
  }
  // Back on the actual document: retire the old hover surface now.
  // Otherwise it will reappear underneath the next file as it fades in.
  present.suspend=()=>{
    cancelPending()
    transition?.finish()
    // A confirmation may already have moved the live panel into the handoff.
    if(current?.panel.parentNode===container&&!current.panel.hasAttribute('data-frozen-source')){
      remember(current)
      retire(current)
      current=null
    }
  }
  return present
}
