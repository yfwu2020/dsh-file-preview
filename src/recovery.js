import {openFile,selectedCapture,onCaptureChange} from './navigation.js'
import {resolvePath,sessionDirectory,snapshot} from './session.js'

// When DSH cannot stat an old tab it omits the document actions slot.
// Offer recovery only on empty failures for files actually in this session.
export function watchPreviews(ctx,previous,connect,tools){
  const selector='div[data-textpreview-failed]'
  const attached=new Map()
  const unsubscribe=onCaptureChange((session,tab,file)=>{
    for(const [node,entry] of [...attached]){
      if(entry.session!==session||entry.tab!==tab||entry.path!==file.path||entry.id===file.id)continue
      entry.remove()
      attach(node)
    }
  })
  function attach(node){
    if(!node.isConnected||attached.has(node))return
    const frame=node.closest('[data-textpreview-url]')
    const address=frame?.dataset.textpreviewUrl
    const match=address?.match(/^dsh-resource:\/\/file\/session\/([^/]+)\/(.+)$/)
    const tab=node.closest('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
    if(!match||!tab)return
    let id,path
    try{
      id=decodeURIComponent(match[1])
      path=resolvePath(decodeURIComponent(match[2]),sessionDirectory(ctx,id),true)
      if(!path)return
    }catch{return}
    const files=snapshot(ctx,id)
    const session=ctx.get('sessions').binding(id)?.session
    const checked=selectedCapture(session,path)
    const file=files.find(f=>f.path===path&&f.id===checked?.id)||files.findLast(f=>f.path===path&&previous(id,f.id))||files.findLast(f=>f.path===path)
    if(!file)return
    const bar=document.createElement('div')
    bar.dataset.sessionRecovery=''
    bar.style.cssText='display:flex;gap:12px;align-items:center'
    const controller=new AbortController()
    function button(label,action){
      const el=document.createElement('button')
      el.type='button'
      el.textContent=label
      el.style.cssText='font:inherit;font-size:13px;color:inherit;border:0;border-radius:7px;padding:5px 9px;background:var(--dsw-alias-button-ghost-active-fill,#8882);cursor:pointer'
      el.onclick=async()=>{
        el.disabled=true
        try{
          if(!await action())el.textContent='暂时无法读取'
        }catch{el.textContent='暂时无法读取'}
        finally{el.disabled=false}
      }
      bar.append(el)
    }
    const open=f=>openFile(ctx,id,f,{replaceTab:tab},controller.signal)
    const last=files.find(f=>f.id===previous(id,file.id))
    if(last)button('切回上一份',()=>open(last))
    const attachment=file.attachment||file.previewAttachment
    let disconnect
    const original=node.style.visibility,wasInert=node.inert
    async function recover(){
      let data=file.id===checked?.id?checked?.bytes.deref():undefined
      if(!data){
        const captured=await session.readAttachment(attachment)
        if(!captured?.ok)return false
        data=captured.value?.data
      }
      if(!data||controller.signal.aborted||!node.isConnected||frame.dataset.textpreviewUrl!==address||
          ctx.get('sessions').binding(id)?.session!==session)return false
      disconnect=connect(frame,id,path,{id:file.id,data})
      if(!disconnect)return false
      node.style.visibility='hidden'
      node.inert=true
      return true
    }
    if(attachment&&frame.querySelector('[data-textpreview-content]')){
      button('重试会话副本',recover)
      recover().catch(()=>{})
    }
    button('文件预览',()=>{
      ctx.get('sidebarRight').openTab('session-preview',{replaceTab:tab})
      return true
    })
    node.append(bar)
    attached.set(node,{address,session,tab,path,id:file.id,remove(){
      controller.abort()
      if(disconnect){
        disconnect()
        node.style.visibility=original
        node.inert=wasInert
      }
      bar.remove()
      attached.delete(node)
    }})
  }
  // The native header can appear before the document actions slot.
  const controls='[data-textpreview-path],[data-textpreview-tool="reload"]'
  const targets=selector+','+controls
  function scan(el){
    if(el.nodeType!==1||!el.isConnected)return
    if(el.matches(targets))visit(el)
    el.querySelectorAll(targets).forEach(visit)
  }
  function visit(el){
    const toolbar=tools.attach(el.closest('[data-textpreview-state]'))
    if(el.matches(selector)){
      toolbar?.refreshApp()
      attach(el)
    }
  }
  const observer=new MutationObserver(records=>{
    for(const [node,entry] of attached){
      if(!node.isConnected||entry.address!==node.closest('[data-textpreview-url]')?.dataset.textpreviewUrl||!node.matches(selector))entry.remove()
    }
    for(const record of records){
      if(record.type==='attributes')scan(record.target)
      else record.addedNodes.forEach(scan)
    }
    tools.prune()
  })
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-textpreview-url','data-textpreview-failed']})
  scan(document.body)
  return ()=>{unsubscribe();observer.disconnect();for(const entry of attached.values())entry.remove();tools.prune(true)}
}
