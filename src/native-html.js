import {staticPage} from './content.js'

// DSH owns the live, opaque iframe. Measure a script-free copy, and size
// the original frame externally without changing its sandbox or reloading it.
export function watchNativeHTML(content){
  let active,stop
  function sync(records=[]){
    const frame=content.querySelector('iframe[data-html-preview]')
    if(frame===active&&!records.some(r=>r.target===frame&&r.type==='attributes'))return
    stop?.()
    stop=undefined
    active=frame
    if(!frame)return
    const body=frame.closest('[data-textpreview-body]')
    if(!body)return
    const controller=new AbortController(),{signal}=controller
    let probe,scaled=false
    frame.dataset.sessionFitting=''
    const done=()=>{delete frame.dataset.sessionFitting}
    const timeout=setTimeout(done,1500)
    const original=['width','height','min-height','transform','transform-origin'].map(k=>[k,frame.style.getPropertyValue(k)])
    const overflow=body.style.overflow
    function restore(){
      if(!scaled)return
      for(const [property,value] of original)frame.style.setProperty(property,value)
      body.style.overflow=overflow
      scaled=false
    }
    stop=()=>{controller.abort();clearTimeout(timeout);done();probe?.remove();restore()}
    const measure=text=>{
      if(signal.aborted)return
      if(!text)return done()
      probe=staticPage(text,signal,(width,available,height)=>{
        if(!height||signal.aborted)return
        done()
        if(width<=available)return restore()
        const scale=available/width
        scaled=true
        body.style.overflow='clip'
        Object.assign(frame.style,{width:width+'px',height:Math.ceil(height/scale)+'px',
          minHeight:'0',transformOrigin:'0 0',transform:'scale('+scale+')'})
      })
      probe.className=''
      probe.inert=true
      probe.setAttribute('aria-hidden','true')
      probe.style.cssText='position:absolute;inset:0;width:100%;height:100%;border:0;visibility:hidden;pointer-events:none'
      body.append(probe)
    }
    if(frame.hasAttribute('srcdoc'))measure(frame.srcdoc)
    else if(frame.src.startsWith('blob:')){
      // Interactive HTML is packed by DSH as a local Blob. Never fetch
      // arbitrary URLs from documents or grant their scripts host access.
      fetch(frame.src,{signal}).then(r=>r.ok?r.text():null).then(measure).catch(()=>{if(!signal.aborted)done()})
    }else done()
  }
  const observer=new MutationObserver(sync)
  observer.observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['src','srcdoc']})
  sync()
  return ()=>{observer.disconnect();stop?.()}
}
