import {createElement} from 'react'
import {quickSource} from './quick-source.js'
import {isMarkdown} from './session.js'
import {renderText} from './render-text.js'
import styles from './sidebar-code.css'

// Use the modules provided by DSH, without shipping another React or Shiki.
// Older installations can still render source with the plugin's highlighter.
let modules,serial=0
function nativeCode(){
  if(modules===undefined){
    try{
      const {CodeBlock,languageForPath}=require('@deepseek-ai/dsh-client-ui-primitives/client')
      const {createRoot}=require('react-dom/client')
      modules=CodeBlock&&languageForPath&&createRoot?{CodeBlock,languageForPath,createRoot}:null
    }catch{modules=null}
  }
  return modules
}

export function sidebarFile(file,hover){
  // Keep dedicated renderers (HTML, Markdown, media, tables) ahead of code.
  if(file.kind==='其他'&&nativeCode()?.languageForPath(file.name))file={...file,kind:'代码'}
  if(file.kind==='文档'&&isMarkdown(file.type,file.attachment?.mediaType)){
    return {...file,sidebarMarkdown:true,quickText:hover}
  }
  if(hover&&['PDF','3D 模型'].includes(file.kind))return {...file,transient:true}
  if(hover&&file.kind==='代码')return {...file,quickText:true}
  return file
}

export function sidebarCode(paper,file,text,signal,ready,clipped){
  const host=paper.getRootNode().host
  const api=nativeCode()
  const lang=api?.languageForPath(file.name)
  const body=host?.closest('[data-textpreview-content]')?.querySelector('[data-textpreview-body]')
  const wrap=body?.querySelector('[data-code-preview],[data-session-document]')?.dataset.wrap!=='false'
  if(file.quickText){
    const full=text.replaceAll("\r\n","\n")
    const rows=Math.max(40,Math.ceil((host?.clientHeight||window.innerHeight)/16)+6)
    text=text.slice(0,6144).split(/\r?\n/,rows).join('\n')
    if(quickSource(paper,file,text,lang,wrap)){
      if(!clipped&&text===full)paper.dataset.complete=""
      ready()
      return
    }
  }
  if(!host||!lang||text.length>160000){
    renderText(paper,file,text)
    ready()
    return
  }
  // DSH's component styles live in the document. Project the component into
  // this panel so the shadow boundary doesn't strip the toolbar or Shiki CSS.
  const slot=document.createElement('slot')
  slot.name='session-code-'+(++serial)
  const mount=document.createElement('div')
  mount.slot=slot.name
  mount.dataset.sessionCode=''
  mount.dataset.wrap=String(wrap)
  const style=document.createElement('style')
  style.textContent=styles
  const target=document.createElement('div')
  mount.append(style,target)
  paper.prepend(slot)
  host.append(mount)
  // Native-only grammars can mount plain rows one paint before Shiki.
  // Keep the previous surface until those rows have their final colors.
  let root,observer,timer,done=false
  function stopWaiting(){
    observer?.disconnect()
    clearTimeout(timer)
  }
  function reveal(){
    if(done||signal.aborted)return
    done=true
    stopWaiting()
    queueMicrotask(ready)
  }
  function dispose(){
    stopWaiting()
    mount.remove()
    if(root){
      const previous=root
      root=null
      queueMicrotask(()=>previous.unmount())
    }
  }
  function fallback(){
    if(signal.aborted||!slot.isConnected)return
    dispose()
    slot.remove()
    renderText(paper,file,text)
    reveal()
  }
  signal.addEventListener('abort',dispose,{once:true})
  try{
    root=api.createRoot(target,{onUncaughtError:fallback})
    root.render(createElement(api.CodeBlock,{
      code:text,lang,lineNumbers:true,wrap,streaming:false,
      copyLabel:'复制',copiedLabel:'已复制',
      toolbarLabels:{codeLabel:'代码',wrapLabel:'自动换行',unwrapLabel:'取消自动换行'},
      contentRef:node=>{
        if(!node||done||signal.aborted)return
        if(!node.querySelector('pre:not(.shiki)')||!text.trim())return reveal()
        stopWaiting()
        observer=new MutationObserver(()=>{
          if(node.querySelector('pre.shiki,code span[style]'))reveal()
        })
        observer.observe(node,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style']})
        timer=setTimeout(reveal,350)
      }
    }))
  }catch{fallback()}
}
