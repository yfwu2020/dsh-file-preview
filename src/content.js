import {connectFrameGestures} from './mark-gestures.js'
import {workspaceRequest} from './workspace.js'
import {bindPhotoZoom} from './image-fit.js'
import {showPDF} from './pdf.js'
import {panelData} from './promotion.js'
import {showModel} from './model.js'
import {packPage,decorateMarkdown} from './resources.js'
import {deferredPage,interactivePage} from './interactive-html.js'
import {fitHTML} from './fit-html.js'
import {sidebarCode} from './sidebar-code.js'
import {renderText} from './render-text.js'

export const make=(tag,cls='',text='')=>{
  const node=document.createElement(tag)
  node.className=cls
  if(text) node.textContent=text
  return node
}
export function details(f){
  const bytes=f.size??f.attachment?.size??f.attachment?.bytes
  return [f.type,f.dimensions,Number.isFinite(bytes)?bytes>1048576?(bytes/1048576).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB':'',
    f.time?new Date(f.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):''].filter(Boolean).join('  ·  ')
}
const mimeMap={MP3:'audio/mpeg',M4A:'audio/mp4',MP4:'video/mp4',WEBM:'video/webm',SVG:'image/svg+xml',JPG:'image/jpeg',PDF:'application/pdf'}
export function createReader(ctx,id,signal){
  const cache=new Map()
  const urls=new Set()
  signal.addEventListener('abort',()=>{for(const url of urls)URL.revokeObjectURL(url);cache.clear()},{once:true})
  async function read(f,pageSignal){
    const lifetime=pageSignal||signal
    lifetime.throwIfAborted()
    const head=f.quickText
    let result,disk
    if(f.captureBytes)result={ok:true,value:{data:f.captureBytes}}
    else if(f.attachment){
      try{result=await ctx.get('sessions').binding(id).session.readAttachment(f.attachment)}
      catch(error){if(!f.path)throw error}
    }
    lifetime.throwIfAborted()
    if(!result?.ok&&f.path){
      try{result=await workspaceRequest(ctx,'readBytes',id,f.path,head?{range:{offset:0,length:16384}}:{},lifetime)}
      catch(error){if(!f.previewAttachment)throw error}
      if(result?.ok)disk=result.value
      lifetime.throwIfAborted()
      // A later edit can supersede the captured image. Prefer disk then,
      // but keep the earlier capture accessible if the file has vanished.
      if(!result?.ok&&!f.attachment&&f.previewAttachment){
        result=await ctx.get('sessions').binding(id).session.readAttachment(f.previewAttachment)
      }
    }
    lifetime.throwIfAborted()
    if(!result?.ok)throw Error('无法读取文件，请检查文件位置与访问权限')
    const bytes=result.value.data
    const identity=disk?.version?{version:disk.version,absolutePath:disk.absolutePath}:
      !disk&&f.kind==='图片'?{capture:f.attachment||f.previewAttachment,absolutePath:f.path}:{}
    // An inert hover is never a full document read or a download. Keep it
    // out of the URL/text cache so it cannot truncate a later open.
    if(head){
      const clipped=disk?.eof===false||bytes.length>16384||(disk?.eof!==true&&bytes.length===16384)
      return {...identity,head:bytes.subarray(0,16384),text:new TextDecoder().decode(bytes.subarray(0,16384),{stream:clipped}),clipped}
    }
    f.size=bytes.byteLength??bytes.size
    // Keep large standalone pages out of the viewer-wide text and URL cache.
    if(pageSignal&&['PDF','3D 模型'].includes(f.kind))return {...identity,bytes}
    if(pageSignal)return {...identity,html:await packPage(ctx,id,f,new TextDecoder().decode(bytes),lifetime)}
    const media=['图片','视频','音频'].includes(f.kind)
    const mime=mimeMap[f.type]||f.attachment?.mediaType||(media?({'图片':'image','视频':'video','音频':'audio'}[f.kind]+'/'+f.type.toLowerCase()):'application/octet-stream')
    const blob=new Blob([bytes],{type:mime})
    const url=URL.createObjectURL(blob)
    urls.add(url)
    const limit=f.kind==='网页'?bytes.length:2*1024*1024
    const text=media||['PDF','其他','3D 模型'].includes(f.kind)?'':new TextDecoder().decode(bytes.subarray(0,limit))
    // The confirmed image can outlive the tab that created the URL.
    function retain(){
      urls.delete(url)
      return ()=>{if(signal.aborted)URL.revokeObjectURL(url);else urls.add(url)}
    }
    return {...identity,url,text,partial:bytes.length>limit,retain,mime,blob:f.kind==='图片'?blob:undefined}
  }
  const reader=(f,{pageSignal}={})=>{
    if(f.quickText)return read(f,pageSignal)
    if(pageSignal&&['网页','PDF','3D 模型'].includes(f.kind))return read(f,pageSignal)
    const key=f.attachment||f.previewAttachment?f.id:(f.path||f.id)
    if(!cache.has(key))cache.set(key,read(f).catch(err=>{cache.delete(key);throw err}))
    return cache.get(key)
  }
  reader.markdown=(el,file,life,open)=>decorateMarkdown(el,ctx,id,file,life,open)
  return reader
}
export function staticPage(text,signal,onFit){
  const frame=make('iframe','site')
  // The host needs read access for layout measurement only. Scripts,
  // forms, popups and external loads stay disabled.
  frame.setAttribute('sandbox','allow-same-origin')
  frame.addEventListener('load',()=>{
    fitHTML(frame,signal,onFit)
  },{once:true,signal})
  frame.setAttribute('referrerpolicy','no-referrer')
  frame.title='网页静态预览'
  // A template is inert even for images. Remove navigations before rendering.
  const tpl=make('template')
  tpl.innerHTML=text
  tpl.content.querySelectorAll('script,base,meta,link,object,embed,iframe,frame,form').forEach(n=>n.remove())
  tpl.content.querySelectorAll('[href]').forEach(n=>n.removeAttribute('href'))
  frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:"><style>html{overscroll-behavior:contain}</style>'+tpl.innerHTML
  return frame
}
export function mountPanel(f,read,openNative,signal,ready,fullscreen=false){
  const wrap=make('div','panel')
  const note=make('div','notice')
  const message=make('span','','读取中…')
  note.append(message)
  wrap.append(note)
  function fallback(text){
    if(signal.aborted||note.dataset.failed)return
    note.dataset.failed='true'
    message.textContent=text
    if(openNative&&f.path){
      const button=make('button','','用 DSH 打开')
      button.onclick=()=>openNative(f)
      note.append(button)
    }
    wrap.replaceChildren(note)
    queueMicrotask(ready)
  }
  if(f.kind==='3D 模型'||f.kind==='PDF'){
    const pdf=f.kind==='PDF'
    const start=()=>read(f,{pageSignal:signal}).then(async ({bytes,...identity})=>{
      if(signal.aborted)return
      const surface=pdf?make('div','site pdf'):make('canvas','model')
      surface.setAttribute('aria-label',pdf?f.name:f.name+' · 拖动旋转，滚轮缩放，双击复位')
      wrap.replaceChildren(surface)
      // A confirmed PDF worker or WebGL context must outlive its source tab, but a
      // cancelled hover must still stop a worker immediately.
      const lifetime=new AbortController()
      let held=false
      signal.addEventListener('abort',()=>{if(!held)lifetime.abort()},{once:true})
      const fail=message=>{
        if(!signal.aborted)fallback(message)
        else if(held)wrap.replaceChildren(make('div','notice',message))
      }
      if(pdf)await showPDF(surface,bytes,lifetime.signal,fail)
      else await showModel(surface,bytes,f,lifetime.signal,fail)
      if(signal.aborted||note.dataset.failed)return
      if(identity.version)panelData.set(wrap,{...identity,retain(){
        held=true
        return ()=>{held=false;if(signal.aborted)lifetime.abort()}
      }})
      ready()
    }).catch(error=>fallback(pdf?'无法渲染 PDF，请用 DSH 打开':/^(当前|仅支持|模型|设备|没有可|无法启用)/.test(error.message)?error.message:'无法预览此模型，请检查文件格式'))
    // Don't start workers for PDFs/models crossed in a single pointer burst.
    if(!fullscreen&&f.transient){
      const timer=setTimeout(()=>{if(!signal.aborted)start()},40)
      signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
    }else start()
    return wrap
  }
  if(f.kind==='其他'&&f.path){
    fallback(f.name)
    return wrap
  }
  const deferred=!fullscreen&&!f.htmlMode&&f.kind==='网页'&&f.path&&!!wrap.moveBefore
  const scoped=f.quickText||((fullscreen||deferred||f.htmlMode==='interactive')&&f.kind==='网页')
  const load=()=>read(f,scoped?{pageSignal:signal}:undefined).then(result=>{
    const {url,text,partial,html,clipped}=result
    if(!fullscreen&&(result.version||result.capture))panelData.set(wrap,result)
    if(signal.aborted)return
    let el
    if(f.kind==='图片'){
      el=make('img','hero')
      if(fullscreen)bindPhotoZoom(el,wrap,signal)
      el.alt=f.name
      el.onload=()=>{f.dimensions=el.naturalWidth+' × '+el.naturalHeight}
      el.onerror=()=>fallback('此图片格式无法显示')
      el.src=url
    }else if(f.kind==='视频'||f.kind==='音频'){
      el=make(f.kind==='视频'?'video':'audio','hero')
      el.controls=true
      el.preload='metadata'
      el.onerror=()=>fallback('此媒体格式无法播放')
      el.src=url
    }else if(f.kind==='网页'){
      if(deferred){
        el=deferredPage(html)
        delete result.html
        let requested=false,activated=false
        result.activate=()=>{
          requested=true
          if(!activated&&result.frameReady){
            activated=true
            el.contentWindow?.postMessage('dsh:confirm-page','*')
          }
        }
        result.loaded=()=>{if(requested)result.activate()}
      }else el=html!==undefined?interactivePage(html,signal):staticPage(text,signal)
      el.addEventListener('load',()=>connectFrameGestures(el),{once:true})
    }else if(f.kind==='其他'){
      fallback(f.name+' · 此格式可下载查看')
      return
    }else{
      el=make('div','paper'+(f.kind==='代码'?' code':''))
      if(f.kind==='表格'){
        const table=make('table')
        for(const [i,line] of text.split(/\r?\n/).slice(0,1000).entries()){
          const tr=make('tr')
          for(const value of line.split(f.type==='TSV'?'\t':',').slice(0,80))tr.append(make(i?'td':'th','',value))
          table.append(tr)
        }
        el.append(table)
      }else if(!fullscreen&&f.kind==='代码'){
        wrap.replaceChildren(el)
        if(partial)el.append(make('p','','仅展示前 2 MB'))
        sidebarCode(el,f,text,signal,ready,clipped)
        return
      }else if(f.sidebarMarkdown&&f.quickText){
        // Keep parsing and node creation bounded, including for dense lists.
        const excerpt=text.slice(0,6144).split('\n',120).join('\n')
        renderText(el,f,excerpt)
        if(!clipped&&excerpt===text)el.dataset.complete=''
      }else renderText(el,f,text)
      if(el.classList.contains('markdown')){
        const decorate=()=>read.markdown?.(el,f,signal,openNative)
        if(!f.quickText)decorate()
        else{
          // Do not start a burst of image reads while crossing a card.
          const timer=setTimeout(decorate,150)
          signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
        }
      }
      if(partial)el.append(make('p','','仅展示前 2 MB'))
    }
    if(el.matches('iframe,video')){
      // Bound the wait for an embedded page or video.
      const done=()=>{
        clearTimeout(timer)
        if(deferred){result.frameReady=true;result.loaded()}
        if(!signal.aborted)ready()
      }
      const timer=setTimeout(()=>{if(!signal.aborted)ready()},1500)
      signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
      el.addEventListener(el.matches('iframe')?'load':'loadeddata',done,{once:true})
    }
    wrap.replaceChildren(el)
    if(el.matches('img')&&el.decode){
      el.decode().then(ready,()=>fallback('此图片格式无法显示'))
    }else if(!el.matches('iframe,video'))ready()
  }).catch(()=>fallback('无法读取该文件'))
  if(f.quickText){
    // Collapse multiple pointer/wheel updates in a single paint into one read.
    const frame=requestAnimationFrame(()=>{if(!signal.aborted)load()})
    signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true})
  }else load()
  return wrap
}
export function thumb(f,read){
  const cell=make('span','mini')
  const tag=make('span','doc',f.type.slice(0,5))
  tag.dataset.kind=f.kind
  cell.append(tag)
  if(f.kind==='图片'){
    const load=()=>read(f).then(({url})=>{
      const image=make('img')
      image.alt=''
      image.onload=()=>{
        f.dimensions=image.naturalWidth+' × '+image.naturalHeight
        cell.replaceChildren(image)
      }
      image.src=url
    }).catch(()=>{})
    cell.load=load
  }
  return cell
}
