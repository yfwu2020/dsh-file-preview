import {workspaceRequest} from './workspace.js'
// A file-backed selection always targets DSH's document tab. If the path
// disappeared, let the native failure surface recover the exact occurrence.
// Keep only weak references to checked bytes, never a permanent byte cache.
const selections=new WeakMap()
const listeners=new Set()
export function onCaptureChange(fn){
  listeners.add(fn)
  return ()=>listeners.delete(fn)
}
export function selectedCapture(session,path){
  return selections.get(session)?.get(path)
}
export async function openFile(ctx,id,file,placement,signal,{beforeOpen,preview}={}){
  const sidebar=ctx.get('sidebarRight')
  const session=ctx.get('sessions').binding(id)?.session
  const cancelled=()=>signal?.aborted||!session||ctx.get('sessions').binding(id)?.session!==session
  if(cancelled())return false
  let disk,captured
  if(file.path){
    try{disk=await workspaceRequest(ctx,'stat',id,file.path,signal)}catch{}
    if(cancelled())return false
  }
  if(!disk?.ok){
    const copy=file.attachment||file.previewAttachment
    if(!copy)return false
    // The displayed photo already proved that this exact attachment
    // can be read. Its Blob remains usable even after the old URL expires.
    if(file.path&&preview?.capture===copy&&preview.absolutePath===file.path&&preview.blob){
      captured={ok:true,value:{data:preview.blob}}
    }else try{captured=await session.readAttachment(copy)}catch{}
    if(cancelled()||!captured?.ok||!captured.value?.data)return false
  }
  if(file.path){
    const encode=s=>encodeURIComponent(s).replace(/%3A/gi,':')
    const path=file.path.replaceAll('\\','/').replace(/^(?:\.\/)+/,'')
    const address='dsh-resource://file/session/'+encode(id)+'/'+path.split('/').map(encode).join('/')
    await beforeOpen?.(address,disk?.ok?disk.value:{capture:file.attachment||file.previewAttachment})
    if(cancelled())return false
    if(!selections.has(session))selections.set(session,new Map())
    const recent=selections.get(session)
    recent.delete(file.path)
    if(captured){
      recent.set(file.path,{id:file.id,bytes:new WeakRef(captured.value.data)})
      if(recent.size>64)recent.delete(recent.keys().next().value)
    }
    if(placement)sidebar.openResource(address,placement)
    else sidebar.openResource(address)
    // DSH may reuse the same document and leave its failure node mounted.
    if(captured&&placement?.replaceTab){
      for(const refresh of listeners)refresh(session,placement.replaceTab,file)
    }
    return true
  }
  // An upload with no path has no native file resource. Never guess a path.
  await beforeOpen?.()
  if(cancelled())return false
  sidebar.openTab('session-preview',{...placement,params:{file:file.id,title:file.name}})
  return true
}

// One replace request per surface. A new-tab request is independent and
// may finish later, but not after the source panel is disposed.
export function navigation(signal,notify){
  let pending
  signal.addEventListener('abort',()=>pending?.abort(),{once:true})
  const navigate=async (open,independent=false)=>{
    if(signal.aborted)return false
    if(!independent){
      pending?.abort()
      pending=new AbortController()
    }
    const request=independent?signal:pending.signal
    let ok=false
    try{ok=await open(request)}catch{}
    if(request.aborted||signal.aborted)return false
    if(!ok)notify('无法读取文件，已保留当前画面')
    return ok
  }
  navigate.cancel=()=>pending?.abort()
  return navigate
}
