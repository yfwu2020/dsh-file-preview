import {draftImages} from './draft-images.js'
import {marking} from './mark.js'
import {createNativeToolbar} from './native-toolbar.js'
import {watchNativeImage} from './image-fit.js'
import {registerShared} from './shared-preview.js'
import {sourceFor} from './origin.js'
import {watchNativeHTML} from './native-html.js'
import {watchPreviews} from './recovery.js'
import {openFile} from './navigation.js'
import {createElement as h,useLayoutEffect,useRef,useState} from 'react'
import {editable,matchFile,snapshot} from './session.js'
import {openViewer} from './viewer.js'
import {mountSidebar} from './sidebar.js'

const ID='@yfwu2020/dsh-file-preview'
const KIND='session-preview'
export const inject=['slots','sessions','configForms','conversation','uiConversation','remote','remote.workspaceFiles','sidebarRight','sidebarRightTabs','documentPreviews','fileDrag']

function Icon(){
  return h('svg',{viewBox:'0 0 24 24',width:17,height:17,fill:'none',stroke:'currentColor',strokeWidth:1.65,strokeLinejoin:'round'},
    h('rect',{x:7,y:3,width:14,height:14,rx:3}),h('path',{d:'M3 7v11a3 3 0 003 3h11M7 14l5-5 4 4 2-2 3 3'}))
}
function watchFiles(ctx,id,mount){
  const source=ctx.get('sessions').binding(id)?.eventSource
  let dispose,timer,signature
  const redraw=()=>{
    const files=snapshot(ctx,id)
    const latest=JSON.stringify(files.map(f=>[f.id,f.path,f.attachment?.attachmentId,f.previewAttachment?.attachmentId,f.revision,f.from]))
    if(latest===signature)return
    signature=latest
    dispose?.()
    dispose=mount(files)
  }
  redraw()
  const unsubscribe=source?.subscribe(()=>{
    const change=source.getSnapshot().change
    if(change?.kind==='append'&&change.entries.every(x=>!['user/message','assistant/message','tool/result','tool/ptc-dispatch','deliverables/presented'].includes(x.event?.type)))return
    clearTimeout(timer);timer=setTimeout(redraw,100)
  })
  return ()=>{clearTimeout(timer);unsubscribe?.();dispose?.()}
}
export function apply(ctx){
  registerShared(ctx,ID,connect)
  const pairs=new Map()
  const connections=new Set()
  function previous(id,file){
    return pairs.get(id)?.get(file)
  }
  function link(id,from,to){
    if(!from||from===to)return
    if(!pairs.has(id))pairs.set(id,new Map())
    const pair=pairs.get(id)
    pair.set(to,from)
    pair.set(from,to)
    for(const refresh of connections)refresh()
  }
  function actions(id,tabId,files,state,indexOnly=false){
    return {
      onChange:()=>{},
      onNative:(f,signal)=>openFile(ctx,id,f,undefined,signal),
      onPreview:(f,origin)=>preview(id,files,files.indexOf(f),origin),
      onNew:(f,signal,beforeOpen)=>openFile(ctx,id,f,{revealIfOpened:false},signal,{beforeOpen}),
      onSelect:async(f,signal,beforeOpen,preview)=>{
        if(!indexOnly&&f.id===state.current)return true
        const from=state.current
        const opened=await openFile(ctx,id,f,tabId?{replaceTab:tabId}:undefined,signal,{beforeOpen,preview})
        if(opened&&!indexOnly)link(id,from,f.id)
        return opened
      },
      onHistory:refresh=>{
        const sync=()=>refresh(previous(id,state.current))
        connections.add(sync)
        sync()
        return ()=>connections.delete(sync)
      }
    }
  }
  const records=new WeakMap()
  let close,hovered
  function record(tab){
    if(!records.has(tab.signal))records.set(tab.signal,{
      current:tab.navigation.params?.file,copy:tab.navigation.params?.copy,title:tab.navigation.params?.title||'文件预览',listeners:new Set()
    })
    return records.get(tab.signal)
  }
  function preview(id,files,initial,origin,draft){
    close?.()
    const open=(f,signal)=>openFile(ctx,id,f,undefined,signal)
    close=openViewer({ctx,id,files,initial,origin,draft,onClose:()=>{close=null},onNative:open,onSide:open})
  }
  // The toolbar slot may be absent when stat fails, or remain mounted
  // when stat succeeds but a byte read fails. Share one switcher per frame.
  const panes=new WeakMap()
  const nativeToolbar=createNativeToolbar(ctx)
  function connect(frame,id,path,copy){
    const content=frame?.querySelector('[data-textpreview-content]')
    const tabId=frame?.closest('[data-sidebar-right-tab]')?.dataset.sidebarRightTab
    if(!content||!path||!tabId)return
    const pane=panes.get(content)||{}
    panes.set(content,pane)
    const key=copy?'capture':'disk'
    const mount=()=>{
      const host=document.createElement('div')
      host.setAttribute('data-session-switcher','')
      const state={}
      const toolbar=nativeToolbar.attach(frame)
      const removeMark=toolbar?.bindMark(frame,id,path,content,copy)
      const stopFitting=copy?undefined:
        /\.x?html?$/i.test(path)?watchNativeHTML(content):
        /\.(?:png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i.test(path)?watchNativeImage(content):undefined
      const unwatch=watchFiles(ctx,id,files=>{
        const current=copy?files.find(f=>f.path===path&&f.id===copy.id):
          files.findLast(f=>f.path===path&&previous(id,f.id))||files.findLast(f=>f.path===path)
        if(!current)return
        if(copy){
          current.attachment=current.attachment||current.previewAttachment
          current.savedCopy=true
          current.from='会话副本'
          current.captureBytes=copy.data
        }
        state.current=current.id
        content.append(host)
        const body=content.firstElementChild
        const fit=new ResizeObserver(()=>{
          if(body?.clientWidth)host.style.width=body.clientWidth+'px'
        })
        if(body&&body!==host)fit.observe(body)
        const dispose=mountSidebar({host,ctx,id,files,state,native:true,toolbar,
          ...actions(id,tabId,files,state)
        })
        return ()=>{fit.disconnect();dispose();host.remove()}
      })
      return ()=>{removeMark?.();stopFitting?.();unwatch()}
    }
    function update(){
      const next=pane.capture||pane.disk
      if(pane.active===next)return
      pane.dispose?.()
      pane.active=next
      pane.dispose=next?.()
    }
    pane[key]=mount
    update()
    return ()=>{
      if(pane[key]===mount)delete pane[key]
      update()
    }
  }
  function DocumentTools({sessionId:id,absolutePath}){
    const ref=useRef(null)
    useLayoutEffect(()=>connect(ref.current?.closest('[data-textpreview-state]'),id,absolutePath?.replaceAll('\\','/')),[id,absolutePath])
    return h('span',{hidden:true,ref})
  }
  function Title({useTabInfo}){
    const state=record(useTabInfo().tab)
    const [title,setTitle]=useState(state.title)
    useLayoutEffect(()=>{
      setTitle(state.title)
      state.listeners.add(setTitle)
      return ()=>state.listeners.delete(setTitle)
    },[state])
    return h('span',{title},title)
  }
  function Body({sessionId:id,useTabInfo}){
    const ref=useRef(null)
    const {tab}=useTabInfo()
    const state=record(tab)
    useLayoutEffect(()=>{
      if(!tab.visible)return
      return watchFiles(ctx,id,files=>{
        // The guide is an index. Existing tabs from earlier builds also land
        // here instead of recreating a competing viewer for a disk file.
        const entry=files.find(f=>f.id===state.current)
        let migration
        if(state.copy&&entry?.path){
          // A restored legacy tab can be unmounted during the metadata read.
          migration=new AbortController()
          openFile(ctx,id,entry,{replaceTab:tab.id},migration.signal)
            .then(ok=>{if(ok)state.copy=false}).catch(()=>{})
        }
        if(!entry||entry.path)state.indexOnly=true
        if(state.indexOnly)state.grid=true
        const dispose=mountSidebar({host:ref.current,ctx,id,files,state,indexOnly:state.indexOnly,
          ...actions(id,tab.id,files,state,state.indexOnly),
          onChange:name=>{
            state.title=name
            state.listeners.forEach(send=>send(name))
          }
        })
        return ()=>{migration?.abort();dispose()}
      })
    },[state,id,tab.visible])
    return h('div',{ref,style:{position:'relative',flex:'1 1 auto',minWidth:0,minHeight:0,width:'100%',height:'100%'}})
  }
  ctx.effect(()=>ctx.get('sidebarRightTabs').register({
    id:ID,kind:KIND,multiple:true,title:()=>'文件预览',
    guide:[{order:42,title:()=>'文件预览',description:()=>'按会话顺序找回、预览和切换文件',icon:Icon}]
  }),'file-preview.tabs')
  ctx.effect(()=>watchPreviews(ctx,previous,connect,nativeToolbar),'file-preview.recovery')
  const tools='sidebar.right.tab.document.actions'
  ctx.effect(()=>ctx.slots.inject(tools,()=>ctx.slots.register({name:tools,id:ID},DocumentTools)),tools)
  for(const [name,component] of [['sidebar.right.pane.tab',Body],['sidebar.right.pane.tab.title',Title]]){
    ctx.effect(()=>ctx.slots.inject(name,()=>ctx.slots.register({
      name,key:ID,inject:sessionId=>({sessionId})
    },component)),name)
  }
  ctx.effect(()=>{
    const click=e=>{
      if(close||marking()||e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.button!==0)return
      const node=e.target
      if(!node.closest?.('[data-composer-card]'))return
      let group
      try{group=draftImages(ctx,node)}catch{return}
      if(!group)return
      const {id,files,initial,image,replace}=group
      preview(id,files,initial,sourceFor(image,files[initial]),replace)
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const track=e=>{hovered={target:e.target,x:e.clientX,y:e.clientY}}
    const leave=()=>{hovered=null}
    const key=e=>{
      if(close||marking()||e.defaultPrevented||e.isComposing||e.keyCode===229||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||
          (e.code!=='Space'&&e.key!==' ')||editable(e.target)||editable(document.activeElement))return
      // A streaming turn may reflow beneath a stationary pointer.
      const node=hovered&&document.elementFromPoint
        ?document.elementFromPoint(hovered.x,hovered.y)
        :hovered?.target.isConnected?hovered.target:e.target
      if(!node)return
      if(editable(node)||node.closest?.('[hidden],[inert],[aria-hidden=true]'))return
      const id=node.closest?.('[data-conversation-session]')?.dataset.conversationSession
      if(!id||!node.closest('img,button,a,[title],[data-ref-chip],[data-presented-file]'))return
      const files=snapshot(ctx,id)
      const i=matchFile(node,files,a=>ctx.get('uiConversation').peekImageUrl(id,a))
      if(i<0)return
      if(e.target.closest?.('button,a,video,audio,[role=button]')&&!e.target.contains(node))return
      e.preventDefault()
      e.stopImmediatePropagation()
      if(!e.repeat)preview(id,files,i,sourceFor(node,files[i]))
    }
    document.addEventListener('click',click,true)
    document.addEventListener('pointerover',track,true)
    document.addEventListener('pointermove',track,true)
    document.addEventListener('pointerleave',leave)
    window.addEventListener('blur',leave)
    window.addEventListener('keydown',key,true)
    return ()=>{
      close?.()
      document.removeEventListener('click',click,true)
      document.removeEventListener('pointerover',track,true)
      document.removeEventListener('pointermove',track,true)
      document.removeEventListener('pointerleave',leave)
      window.removeEventListener('blur',leave)
      window.removeEventListener('keydown',key,true)
    }
  },'file-preview.space')
}
