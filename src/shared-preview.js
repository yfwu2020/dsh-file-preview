import {createElement as h,useLayoutEffect,useRef,useState} from 'react'
import {documentStore,hideDuplicateViewers,useNativeViewer} from './picture-viewer.js'
import {panelData,claim,pendingCopy,publishImage,pictures,sources,markdown,pages,models} from './promotion.js'
import {decorateMarkdown} from './resources.js'
import {createReader,make,mountPanel} from './content.js'
import {classify,resolvePath,sessionDirectory} from './session.js'
import {bindTheme} from './theme.js'
import {fittedWidth,isZoomWheel} from './image-fit.js'
import {quickSource} from './quick-source.js'
import {renderText} from './render-text.js'
import base from './preview.css'
import sidebar from './sidebar.css'
import reading from './reading.css'
import syntax from './quick-source.css'
import live from './shared-preview.css'

const styles=base+reading+sidebar+syntax
function resource(ctx,address){
  const match=address.match(/^dsh-resource:\/\/file\/session\/([^/]+)\/(.+)$/)
  if(!match)return
  const id=decodeURIComponent(match[1])
  const path=resolvePath(decodeURIComponent(match[2]),sessionDirectory(ctx,id),true)
  if(!path)return
  const name=path.split('/').pop()
  return {id,path,name,...classify(name),sidebarMarkdown:true}
}

// Keep external drag on the original image without remounting it as a
// React child. The host prepares a local file only after pointer down.
function bindDrag(ctx,image,address,file,data,signal){
  const actions=ctx.get('fileDrag')?.actions
  if(!actions||!data.blob)return
  let request,drag
  function reset(){
    request?.abort()
    request=undefined
    drag?.release()
    drag=undefined
  }
  image.draggable=true
  image.addEventListener('pointerdown',event=>{
    if(event.defaultPrevented||event.button!==0)return
    reset()
    const job=request=new AbortController()
    actions.prepare({kind:'blob',blob:data.blob,name:file.name,mediaType:data.mime,resourceAddress:address},job.signal)
      .then(value=>{if(job.signal.aborted)value.release();else drag=value},()=>{})
  },{signal})
  image.addEventListener('dragstart',event=>{
    if(drag&&!drag.start(event.dataTransfer,image)){event.preventDefault();reset()}
  },{signal})
  image.addEventListener('dragend',reset,{signal})
  window.addEventListener('pointerup',reset,{signal})
  window.addEventListener('blur',reset,{signal})
  signal.addEventListener('abort',reset,{once:true})
}
function imageTools(root,panel,image,signal){
  const dock=make('div'),scale=make('div')
  dock.id='dock'
  scale.id='scale'
  const button=(label,title,delta)=>{
    const b=make('button','',label)
    b.title=title
    b.type='button'
    b.setAttribute('aria-label',title)
    b.onclick=()=>zoom(delta)
    scale.append(b)
    return b
  }
  let manual
  button('−','缩小',1/1.2)
  const percent=button('','适应窗口',0)
  percent.id='percent'
  button('+','放大',1.2)
  dock.append(scale)
  root.append(dock)
  const art=panel.parentNode
  function zoom(factor,event){
    const fit=fittedWidth(image,art)
    if(!fit)return
    const before=manual??fit
    if(factor===0)manual=undefined
    else if(factor)manual=Math.min(image.naturalWidth*8,Math.max(Math.min(fit,16),before*factor))
    const width=manual??fit
    const rect=image.getBoundingClientRect()
    const anchor=panel.getBoundingClientRect()
    const x=event?.clientX??(anchor.left+anchor.width/2)
    const y=event?.clientY??(anchor.top+anchor.height/2)
    image.style.setProperty('--size',width+'px')
    percent.textContent=Math.round(100*width/image.naturalWidth)+'%'
    if(!factor||!rect.width)return
    const after=image.getBoundingClientRect()
    panel.scrollLeft+=after.left+(x-rect.left)*width/rect.width-x
    panel.scrollTop+=after.top+(y-rect.top)*width/rect.width-y
  }
  const resize=new ResizeObserver(()=>zoom())
  resize.observe(art)
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
  image.addEventListener('load',()=>zoom(),{signal})
  panel.addEventListener('dblclick',()=>zoom(0),{signal})
  panel.addEventListener('wheel',e=>{
    if(!e.deltaY||!isZoomWheel(e))return
    e.preventDefault()
    zoom(Math.exp(Math.max(-.4,Math.min(.4,-e.deltaY*.002))),e)
  },{passive:false,signal})
  let pan
  image.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.altKey||!manual||
      (panel.scrollWidth<=panel.clientWidth&&panel.scrollHeight<=panel.clientHeight))return
    e.preventDefault()
    image.setPointerCapture(e.pointerId)
    pan=[panel.scrollLeft+e.clientX,panel.scrollTop+e.clientY]
  },{signal})
  image.addEventListener('pointermove',e=>{
    if(!pan||!image.hasPointerCapture(e.pointerId))return
    panel.scrollLeft=pan[0]-e.clientX
    panel.scrollTop=pan[1]-e.clientY
  },{signal})
  image.addEventListener('lostpointercapture',()=>{pan=null},{signal})
  zoom()
}

// Preserve the visible prefix. A clipped last line or an unfinished Markdown
// block can change once the rest of the file arrives.
function extend(target,full){
  let before=target.firstChild,after=full.firstChild
  while(before&&after&&before.isEqualNode(after)){
    before=before.nextSibling
    after=after.nextSibling
  }
  while(before){
    const next=before.nextSibling
    before.remove()
    before=next
  }
  const fragment=document.createDocumentFragment()
  while(after){
    const next=after.nextSibling
    fragment.append(after)
    after=next
  }
  target.append(fragment)
}
const limit=2*1024*1024
async function documentBytes(ctx,file,head,signal){
  const api=ctx.get('remote').workspaceFiles
  if(head&&!head.clipped)return head
  const parts=head?[head.head]:[]
  let version=head?.version,offset=head?.head.length||0,clipped=false
  do{
    const range={offset,length:Math.min(65536,limit-offset)}
    const result=await api.readBytes(file.id,file.path,{range},signal)
    signal.throwIfAborted()
    if(!result.ok)throw Error('read')
    const data=result.value
    if(version&&version!==data.version)throw Error('changed')
    version=data.version
    parts.push(data.data)
    offset+=data.data.length
    clipped=data.eof===false
    if(!data.data.length&&clipped)throw Error('empty range')
  }while(clipped&&offset<limit)
  const bytes=new Uint8Array(offset)
  let pos=0
  for(const part of parts){bytes.set(part,pos);pos+=part.length}
  return {version,text:new TextDecoder().decode(bytes),partial:clipped}
}
function finishText(panel,file,data,wrap){
  const paper=panel.querySelector('.paper')
  const code=file.kind==='代码'
  const full=make('div',code?'paper code':'paper')
  const text=data.text.replaceAll('\r\n','\n')
  // Limit highlighted rows while keeping the first screen in place.
  const huge=code&&(text.length>160000||text.split('\n',5001).length>5000)
  const prefix=huge?text.slice(0,6144).split('\n',120).join('\n'):text
  if(!code||!quickSource(full,file,prefix,paper?.querySelector('.source-label')?.textContent,wrap)){
    renderText(full,file,text)
  }
  if(!paper)panel.append(full)
  else if(paper.hasAttribute('data-quick-source')&&full.hasAttribute('data-quick-source')){
    extend(paper.querySelector('code'),full.querySelector('code'))
  }else{
    delete paper.dataset.quickSource
    extend(paper,full)
  }
  if(huge&&full.hasAttribute('data-quick-source')){
    const rows=(paper||full).querySelector('code')
    const rest=text.slice(prefix.length)
    const end=rest.indexOf('\n')
    rows.lastElementChild?.append(end<0?rest:rest.slice(0,end))
    if(end>=0)rows.append('\n',make('span','line',rest.slice(end+1)))
  }
  if(data.partial)(paper||full).append(make('p','','仅展示前 2 MB，可切换到内置查看器继续阅读'))
  return paper||full
}

function mount(ctx,host,props,tab,version,setMenu,connect,manual){
  const {resourceAddress:address,content,scrollportRef}=props
  const lifetime=new AbortController(),{signal}=lifetime
  const root=host.shadowRoot||host.attachShadow({mode:'open'})
  const art=make('div')
  art.id='art'
  root.append(make('style','',styles),art)
  bindTheme(root,signal)
  root.append(make('style','',live))
  function ready(version,port){
    if(signal.aborted)return
    scrollportRef?.(port)
    host.dataset.sharedReady=''
    content.loaded(version)
  }
  let errorBox,documentPath
  async function display(){
    const file=resource(ctx,address)
    if(!file)throw Error('address')
    documentPath=file.path
    // stat already failed on confirmation. Bind the existing session-copy
    // surface immediately, without mounting a failed file and recovering later.
    const copy=pendingCopy(host,address)
    if(copy&&!version&&copy.data.absolutePath===file.path){
      const frame=host.closest('[data-textpreview-url]')
      const dispose=connect(frame,file.id,file.path,{id:copy.panel.dataset.fileId,data:copy.data.blob})
      if(dispose&&!pendingCopy(host,address)){
        signal.addEventListener('abort',dispose,{once:true})
        // There is no disk version to report. Keep the native retry and
        // file-change tracking enabled without presenting an error surface.
        content.failed()
        return
      }
      dispose?.()
    }
    const entry=claim(host,address,version)
    if(['网页','PDF','3D 模型'].includes(file.kind)){
      if(entry){
        signal.addEventListener('abort',entry.dispose||(()=>{}),{once:true})
        try{
          if(art.moveBefore)art.moveBefore(entry.panel,null)
          else if(file.kind!=='网页')art.append(entry.panel)
          else throw Error('frame move unsupported')
        }finally{entry.release()}
        entry.data.activate?.()
        ready(entry.data.version,entry.panel.querySelector('.pdf')||entry.panel)
        return
      }
      // Keep normal HTML/PDF opens and existing native tools under DSH.
      if(!manual&&file.kind!=='3D 模型'&&useNativeViewer(ctx,props,tab,file.path))return
      const reader=createReader(ctx,file.id,signal)
      const panel=mountPanel(file,reader,null,signal,()=>{
        if(signal.aborted)return
        const data=panelData.get(panel)
        if(!data?.version||panel.querySelector('.notice')){
          if(!useNativeViewer(ctx,props,tab,file.path))content.failed()
          return
        }
        data.activate?.()
        ready(data.version,panel.querySelector('.pdf')||panel)
      })
      panel.classList.add('current')
      art.append(panel)
      return
    }
    const panel=entry?.panel||make('div','panel current')
    if(entry?.dispose)signal.addEventListener('abort',entry.dispose,{once:true})
    if(entry&&art.moveBefore){
      try{art.moveBefore(panel,null)}catch{art.append(panel)}
    }else art.append(panel)
    entry?.release()
    if(file.kind==='图片'){
      const data=entry?.data||await createReader(ctx,file.id,signal)(file)
      if(signal.aborted)return
      let image=panel.querySelector('img.hero')
      if(!image){
        image=make('img','hero')
        image.alt=file.name
        image.src=data.url
        if(image.decode)await image.decode()
        if(signal.aborted)return
        panel.classList.add('native-image')
        panel.append(image)
      }
      publishImage(host,file.path,image,signal)
      imageTools(root,panel,image,signal)
      bindDrag(ctx,image,address,file,data,signal)
      setMenu({address,sessionId:file.id,path:file.path,url:data.url,mediaType:data.mime})
      ready(data.version,panel)
      return
    }
    let paper=panel.querySelector('.paper')
    function finishPaper(version){
      if(paper.classList.contains('markdown'))decorateMarkdown(paper,ctx,file.id,file,signal)
      ready(version,paper)
    }
    if(paper?.hasAttribute('data-complete'))return finishPaper(entry.data.version)
    const data=await documentBytes(ctx,file,entry?.data,signal)
    if(signal.aborted)return
    paper=finishText(panel,file,data,host.dataset.wrap!=='false')
    finishPaper(data.version)
  }
  display().catch(error=>{
    if(signal.aborted)return
    if(error.message==='changed'&&content.reload&&content.revision===0)return content.reload()
    if(tab.signal?.aborted)return
    if(useNativeViewer(ctx,props,tab,documentPath))return
    // Renderer-owned reads must provide their own error surface. Keep the
    // existing recovery hook in light DOM, including the session-copy action.
    root.replaceChildren(make('slot'))
    errorBox=make('div')
    errorBox.dataset.textpreviewFailed='read'
    errorBox.style.cssText='display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;height:100%;font-size:13px'
    const retry=make('button','','重试')
    retry.type='button'
    retry.onclick=()=>content.reload()
    errorBox.append(make('span','','暂时无法预览该文件'),retry)
    host.append(errorBox)
    content.failed()
  })
  return ()=>{
    lifetime.abort()
    errorBox?.remove()
    scrollportRef?.(null)
    delete host.dataset.sharedReady
    root.replaceChildren()
  }
}

export function registerShared(ctx,id,connect){
  const name='sidebar.right.tab.document'
  function SharedBody(props){
    const host=useRef(null)
    const {tab}=props.useTabInfo()
    const {resourceAddress:address,content}=props
    const meta=props.useResource?.(address)
    const manual=props.useStore?.(s=>s?.byTab?.[tab.id]?.rendererId)?.startsWith(id+'/')
    const visible=!/\.(?:stl|obj|glb)$/i.test(address)||tab.visible!==false
    const menu=props.useContextMenu?.()
    const [image,setImage]=useState(null)
    useLayoutEffect(()=>{
      if(content.kind!=='renderer'||!visible)return
      return mount(ctx,host.current,props,tab,meta?.value?.version,setImage,connect,manual)
    },[address,tab.signal,content.kind,content.revision,visible])
    const trigger=image&&image.address===address?menu?.getTriggerProps({kind:'image',value:{
      sessionId:image.sessionId,path:image.path,url:image.url,mediaType:image.mediaType
    }}):{}
    return h('div',{...trigger,ref:host,'data-session-document':'','data-wrap':String(props.wrap!==false)})
  }
  const types=[['model',models],['picture',pictures],['markdown',markdown],['source',sources],['pdf',['pdf']]]
  // Loading a moved iframe again loses the document state. Leave those
  // suffixes entirely to the builtins on engines without atomic moves.
  if(Element.prototype.moveBefore)types.push(['page',pages])
  for(const [kind,extensions] of types){
    const key=id+'/'+kind
    ctx.effect(()=>ctx.slots.inject(name,()=>{
      const store=documentStore(ctx)
      const unregister=ctx.slots.register({name,key,store},SharedBody)
      const restore=store&&hideDuplicateViewers(ctx.get('documentPreviews'),key,extensions)
      return ()=>{if(restore)restore();unregister()}
    }),'file-preview.'+kind+'-body')
    ctx.effect(()=>ctx.get('documentPreviews').register({
      id:key,extensions,binaryExtensions:kind==='picture'?pictures.filter(ext=>ext!=='svg'):['model','pdf'].includes(kind)?extensions:[],
      priority:'extension',loading:'renderer',wrap:kind==='source',title:()=>kind==='model'?'3D 模型':'文件预览'
    }),'file-preview.'+kind)
  }
}
