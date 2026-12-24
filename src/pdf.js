// These modules are packaged as text. PDF.js is parsed only on first use.
// Each PDF owns its worker. No remote imports or host-side PDF scripting.
import main from 'pdfjs-dist/build/pdf.min.mjs'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs'

let runtime
const moduleURL=text=>URL.createObjectURL(new Blob([text],{type:'text/javascript'}))
function library(){
  if(!runtime){
    const url=moduleURL(main)
    runtime=import(url).catch(err=>{runtime=undefined;throw err}).finally(()=>URL.revokeObjectURL(url))
  }
  return runtime
}

export async function showPDF(port,bytes,signal,fail){
  const {PDFWorker,getDocument}=await library()
  signal.throwIfAborted()
  const url=moduleURL(worker)
  let thread,bridge,task,observer,resize,timer,disposed=false
  const mounted=new Map()
  function remove(slot){
    const item=mounted.get(slot)
    if(!item)return
    mounted.delete(slot)
    item.render?.cancel()
    item.canvas.remove()
    item.canvas.width=item.canvas.height=0
    item.page?.cleanup()
  }
  function dispose(){
    if(disposed)return
    disposed=true
    clearTimeout(timer)
    observer?.disconnect()
    resize?.disconnect()
    for(const slot of mounted.keys())remove(slot)
    task?.destroy().catch(()=>{})
    bridge?.destroy()
    thread?.terminate()
    URL.revokeObjectURL(url)
  }
  signal.addEventListener('abort',dispose,{once:true})
  try{
    thread=new Worker(url,{type:'module'})
    const broken=new Promise((_,reject)=>{
      thread.onerror=e=>{e.preventDefault();reject(Error('PDF worker unavailable'))}
      timer=setTimeout(()=>reject(Error('PDF timeout')),15000)
    })
    bridge=new PDFWorker({port:thread})
    task=getDocument({data:bytes.slice(),worker:bridge,useSystemFonts:true,useWasm:false,isEvalSupported:false,
      maxImageSize:24000000,disableAutoFetch:true,disableStream:true})
    task.onPassword=()=>{dispose();fail('此 PDF 需要密码，请用 DSH 打开')}
    const pdf=await Promise.race([task.promise,broken])
    if(disposed)return
    const first=await pdf.getPage(1)
    const original=first.getViewport({scale:1})
    const active=(slot,item)=>!disposed&&mounted.get(slot)===item
    async function paint(slot){
      if(mounted.has(slot)||disposed)return
      const canvas=document.createElement('canvas')
      const item={canvas}
      mounted.set(slot,item)
      try{
        const page=slot.dataset.page==='1'?first:await pdf.getPage(Number(slot.dataset.page))
        if(!active(slot,item))return
        item.page=page
        const {width,height}=page.getViewport({scale:1})
        slot.style.aspectRatio=width+'/'+height
        const scale=Math.min((slot.clientWidth||port.clientWidth||700)*Math.min(devicePixelRatio||1,2)/width,
          4096/Math.max(width,height),Math.sqrt(4000000/(width*height)))
        const viewport=page.getViewport({scale})
        canvas.width=Math.ceil(viewport.width)
        canvas.height=Math.ceil(viewport.height)
        item.render=page.render({canvas,viewport})
        await item.render.promise
        if(active(slot,item))slot.replaceChildren(canvas)
      }catch(err){
        if(!active(slot,item))return
        if(slot.dataset.page==='1')throw err
        slot.textContent='此页无法显示'
      }
    }
    const list=document.createDocumentFragment()
    for(let i=1;i<=Math.min(pdf.numPages,5000);i++){
      const slot=document.createElement('div')
      slot.dataset.page=i
      slot.setAttribute('aria-label','第 '+i+' 页')
      slot.style.aspectRatio=original.width+'/'+original.height
      list.append(slot)
    }
    port.append(list)
    await paint(port.firstElementChild)
    if(disposed)return
    clearTimeout(timer)
    observer=new IntersectionObserver(entries=>{
      for(const e of entries){
        if(e.isIntersecting)paint(e.target).catch(()=>fail('PDF 页面渲染失败'))
        else remove(e.target)
      }
    },{root:port,rootMargin:'250px 0px'})
    for(const slot of port.children)observer.observe(slot)
    let width=port.clientWidth
    resize=new ResizeObserver(()=>{
      if(!port.clientWidth||Math.abs(port.clientWidth-width)<2)return
      width=port.clientWidth
      clearTimeout(timer)
      timer=setTimeout(()=>{
        for(const slot of [...mounted.keys()]){
          remove(slot)
          paint(slot).catch(()=>fail('PDF 页面渲染失败'))
        }
      },140)
    })
    resize.observe(port)
  }catch(err){dispose();throw err}
}
