import {markButton} from './mark.js'
import {markSource} from './mark-capture.js'
import {currentImage,claim,panelData} from './promotion.js'
import {fittedWidth,isZoomWheel} from './image-fit.js'
import {holdPanel} from './handoff.js'
import {navigation} from './navigation.js'
import {bindTheme,statusFor} from './theme.js'
import {createStage} from './stage.js'
import {make,createReader} from './content.js'
import {groupFiles,olderFiles} from './session.js'
import {sidebarFile} from './sidebar-code.js'
import reading from './reading.css'
import quickSource from './quick-source.css'
import {createFan} from './fan.js'
import base from './preview.css'
import css from './sidebar.css'
import html from './sidebar.html'

export function mountSidebar({host,ctx,id,files,state,onNative,onPreview,onNew,onChange,onSelect,onHistory,native=false,indexOnly=false}){
  const root=host.shadowRoot||host.attachShadow({mode:'open'})
  root.innerHTML=html
  root.prepend(make('style','',base+reading+css+quickSource))
  const $=key=>root.getElementById(key)
  const abort=new AbortController(), signal=abort.signal
  const reader=createReader(ctx,id,signal)
  let adopted
  const read=Object.assign((file,options)=>adopted&&file===adopted.file?Promise.resolve(adopted.data):reader(file,options),reader)
  const art=$('art'),work=$('work'),sheet=$('sheet'),map=$('map')
  let displayed=-1,fan
  bindTheme(root,signal,()=>fan?.refresh())
  const navigate=navigation(signal,statusFor(work,signal))
  const swap=$('swap')
  const nativeCopy=native&&files.some(f=>f.id===state.current&&f.savedCopy)
  if(native){
    // Keep DSH's path, toolbar and file tree intact. Move the original
    // switch button only, before the path in the native header.
    const frame=host.closest('[data-textpreview-state]')
    const header=frame?.querySelector('[data-textpreview-path]')?.parentElement||frame?.querySelector('header')
    if(header){
      const seat=make('span')
      seat.dataset.sessionSwap=''
      seat.style.cssText='display:inline-flex;flex:none;margin-right:4px'
      const shadow=seat.attachShadow({mode:'open'})
      bindTheme(shadow,signal)
      swap.className='header-swap'
      swap.type='button'
      shadow.append(swap)
      if(nativeCopy){
        const label=make('span','','会话副本')
        label.style.cssText='font-size:11px;color:var(--dim);white-space:nowrap;margin:0 5px'
        label.title='原文件暂不可用，显示会话中保留的内容'
        shadow.append(label)
        seat.style.alignItems='center'
      }
      header.prepend(seat)
      signal.addEventListener('abort',()=>seat.remove(),{once:true})
    }
    work.classList.add('native-tools')
    work.querySelector('header').hidden=true
    art.hidden=art.inert=!nativeCopy
    work.classList.toggle('session-copy',nativeCopy)
  }
  if(!native)host.dataset.filePreviewBody=''
  if(indexOnly)$('back').hidden=true
  const find=key=>files.findIndex(f=>f.id===key)
  let active=find(state.current)
  if(active<0)active=files.length-1
  const older=$('older')
  older.hidden=!ctx.get('sessions').binding(id)?.eventSource.getSnapshot().hasMore
  older.onclick=async()=>{
    older.disabled=true
    try{
      await olderFiles(ctx,id,signal)
      older.hidden=!ctx.get('sessions').binding(id)?.eventSource.getSnapshot().hasMore
    }catch{older.title='加载失败，点击重试'}
    finally{older.disabled=false}
  }
  if(active<0){
    art.append(make('p','notice','当前会话暂无文件'))
    $('dock').hidden=$('expand').hidden=true
    if(!older.hidden)art.firstChild.append(older)
    return ()=>abort.abort()
  }
  const tiles=[],loaded=new Set(),scales=new Map()
  function tile(i){
    if(tiles[i])return tiles[i]
    const f=files[i],c=make('canvas')
    c.width=240;c.height=154
    const pen=c.getContext('2d')
    pen.fillStyle=({'网页':'#eedcd8','代码':'#d2dbea','表格':'#d1e6de'})[f.kind]||'#efeeeb'
    pen.fillRect(0,0,240,154)
    pen.fillStyle='#46474c';pen.font='600 24px system-ui'
    pen.fillText(f.type,16,80,208)
    pen.font='16px system-ui';pen.fillText(f.name,16,119,208)
    tiles[i]=c
    return c
  }
  function copy(i){
    const c=make('canvas');c.width=240;c.height=154
    c.dataset.tile=i
    c.getContext('2d').drawImage(tile(i),0,0)
    return c
  }
  function load(i){
    if(!files[i]||loaded.has(i))return
    loaded.add(i)
    const c=tile(i)
    if(files[i].kind!=='图片')return
    const image=native&&i===active&&(nativeCopy?adopted?.panel.querySelector('img.hero'):currentImage(host,files[i].path))
    const paint=im=>{
      if(signal.aborted||!im.naturalWidth||!im.naturalHeight)return
      const w=im.naturalWidth,h=im.naturalHeight,k=Math.max(240/w,154/h)
      c.getContext('2d').drawImage(im,(240-w*k)/2,(154-h*k)/2,w*k,h*k)
      root.querySelectorAll('canvas[data-tile="'+i+'"]').forEach(el=>el.getContext('2d').drawImage(c,0,0))
      fan?.refresh(i)
    }
    if(image){
      if(image.naturalWidth)paint(image)
      else image.addEventListener('load',()=>paint(image),{once:true,signal})
      return
    }
    return read(files[i]).then(async ({url})=>{
      if(signal.aborted)return
      const im=new Image()
      im.decoding='async'
      if(!im.decode)im.onload=()=>paint(im)
      im.src=url
      if(im.decode){await im.decode();paint(im)}
    }).catch(()=>{})
  }
  const observer=new IntersectionObserver(items=>{
    for(const {target,isIntersecting} of items)if(isIntersecting){
      load(+target.dataset.tile);observer.unobserve(target)
    }
  },{root:sheet})
  function sync(){
    state.current=files[active].id
    $('total').textContent=files.length
    const n=files.length
    const ids=n===1?[active]:n===2?[1-active,active]:[(active+n-1)%n,(active+1)%n,active]
    $('mini').replaceChildren(...ids.map(copy))
    ids.forEach(load)
    setPrevious(state.previous)
    onChange(indexOnly?'文件预览':files[active].name+(files[active].from==='会话副本'?' · 会话副本':''))
  }
  function setPrevious(key){
    state.previous=key
    const i=find(key)
    swap.disabled=i<0||i===active
    swap.title=swap.disabled?'暂无上一份文件':'切回 '+files[i].name+'  ( ` )'
  }
  function zoom(delta,panel=art.querySelector('.current'),event){
    if(art.hidden||delta!==undefined&&art.hasAttribute('aria-busy'))return
    const im=panel?.querySelector('img.hero')
    const width=fittedWidth(im,art)
    if(!width)return
    const key=panel.dataset.fileId
    const fit=width/im.naturalWidth
    if(delta===0)scales.delete(key)
    if(delta)scales.set(key,Math.max(Math.min(.001,fit),Math.min(5,(scales.get(key)??fit)*delta)))
    const scale=scales.get(key)??fit
    const before=im.getBoundingClientRect()
    im.style.setProperty('--size',im.naturalWidth*scale+'px')
    $('percent').textContent=Math.round(scale*100)+'%'
    if(event&&delta&&before.width){
      const after=im.getBoundingClientRect()
      panel.scrollLeft+=after.left+(event.clientX-before.left)*after.width/before.width-event.clientX
      panel.scrollTop+=after.top+(event.clientY-before.top)*after.height/before.height-event.clientY
    }
  }
  art.addEventListener('wheel',e=>{
    if(!e.deltaY||!isZoomWheel(e))return
    const panel=art.querySelector('.current')
    if(!panel?.contains(e.target)||!panel.querySelector('img.hero'))return
    e.preventDefault()
    e.stopPropagation()
    zoom(Math.exp(Math.max(-.4,Math.min(.4,-e.deltaY*.002))),panel,e)
  },{passive:false,signal})
  art.addEventListener('load',event=>{
    const panel=event.target.closest('.current')
    if(panel)zoom(undefined,panel)
  },{capture:true,signal})
  const mark=markButton(work.querySelector('header'),()=>{
    fan.finish()
    return {ctx,id,name:files[active].name,container:art.querySelector('.current'),signal,pane:host}
  })
  $('expand').before(mark)
  mark.hidden=true
  const present=createStage(art,read,f=>navigate(request=>onNative(f,request)),signal,{cacheSize:8,fadeIn:true,onShow:(file,panel)=>{
    mark.hidden=file.id!==files[active].id||!markSource(panel)
    panel.dataset.fileId=file.id
    if(nativeCopy&&file.id===files[active].id)host.dataset.copyReady=''
    panel.classList.toggle('native-image',!!file.path&&file.kind==='图片')
    // The outgoing panel is also .current until this callback returns.
    zoom(undefined,panel)
  }})
  if(nativeCopy){
    const file=files[active]
    const address=host.closest('[data-textpreview-url]')?.dataset.textpreviewUrl
    const entry=claim(host,address,undefined,file.id)
    if(entry){
      adopted={file,data:entry.data,panel:entry.panel}
      if(entry.dispose)signal.addEventListener('abort',entry.dispose,{once:true})
      present.adopt(file,entry.panel)
      entry.release()
    }
  }
  // A main preview never waits behind thumbnail work. Limit speculative
  // image reads/decodes and discard queued lanes as the fan moves on.
  let queued=[],running=0
  function pump(){
    while(!signal.aborted&&running<2&&queued.length){
      const task=load(queued.shift())
      if(!task)continue
      running++
      task.finally(()=>{running--;pump()})
    }
  }
  function warm(center){
    queued=[]
    if(center===undefined)return
    for(let i=Math.max(0,Math.ceil(center-4));i<=Math.min(files.length-1,center+4);i++){
      if(loaded.has(i))continue
      tile(i)
      queued.push(i)
    }
    queued.sort((a,b)=>Math.abs(a-center)-Math.abs(b-center))
    pump()
  }
  function show(i){
    if(i===displayed||signal.aborted)return
    displayed=i
    mark.hidden=true
    const f=files[i],isImage=f.kind==='图片'
    $('filename').textContent=f.name+(f.from==='会话副本'?' · 会话副本':'')
    const zoomable=isImage&&(!native||nativeCopy&&i===active)
    $('scale').hidden=!zoomable
    $('dock').classList.toggle('empty',!zoomable)
    if(native){
      art.hidden=i===active&&!nativeCopy
      art.inert=i!==active||!nativeCopy
    }
    if(!indexOnly&&!art.hidden)present(sidebarFile(f,i!==active))
    else if(art.hidden)present.suspend()
  }
  function closeMap(){
    if(indexOnly)return
    map.hidden=true;state.grid=false
    $('stack').setAttribute('aria-expanded','false')
    work.focus({preventScroll:true})
  }
  async function visit(i,pin=false,returning){
    if(!files[i])return
    if(pin){navigate(request=>onNew(files[i],request,()=>returning),true);return}
    if(native||indexOnly||files[i].path){
      let release
      const photo=art.querySelector('.current')
      const preview=photo?.dataset.fileId===files[i].id?panelData.get(photo):undefined
      const ok=await navigate(request=>onSelect(files[i],request,async (address,stat)=>{
        if(!map.hidden||art.hidden||active===i||displayed!==i)return
        await Promise.all([present.settle(files[i].id,request),returning])
        if(signal.aborted||request.aborted||displayed!==i||art.hidden||!map.hidden)return
        release=holdPanel(art,files[i].id,address,signal,stat,present.take)
      },preview))
      if(!ok&&!signal.aborted)release?.()
      if(ok&&!signal.aborted&&!map.hidden)closeMap()
      return
    }
    if(active===i)navigate.cancel()
    else if(!await navigate(async request=>{
      await read(sidebarFile(files[i],false))
      return !request.aborted
    }))return
    if(!map.hidden)closeMap()
    if(active!==i){
      state.previous=files[active].id
      active=i;displayed=-1;sync();fan.setActive(i)
    }
    show(i)
  }
  function renderMap(){
    observer.disconnect();sheet.replaceChildren()
    for(const [label,ids] of groupFiles(files,$('groupBy').value)){
      const group=make('div','group')
      sheet.append(make('h3','',label+'　'+ids.length),group)
      for(const i of ids){
        const item=make('div','item'),button=make('button'),add=make('button','add','+')
        const c=copy(i);observer.observe(c)
        button.title=files[i].name
        if(i===active)button.setAttribute('aria-current','true')
        button.append(c,make('span','',files[i].name))
        button.onclick=e=>visit(i,e.metaKey||e.ctrlKey)
        add.title='在新标签打开'
        add.setAttribute('aria-label','在新标签打开 '+files[i].name)
        add.onclick=()=>visit(i,true)
        item.append(button,add);group.append(item)
      }
    }
    sheet.scrollTop=0
  }
  $('groupBy').value=state.group||'round'
  $('groupBy').onchange=()=>{state.group=$('groupBy').value;renderMap()}
  $('stack').onclick=()=>{
    fan.finish()
    map.hidden=false;state.grid=true
    $('stack').setAttribute('aria-expanded','true')
    renderMap()
    if(!indexOnly)$('back').focus({preventScroll:true})
  }
  $('back').onclick=closeMap
  swap.onclick=()=>{fan.finish();visit(find(state.previous))}
  $('expand').onclick=()=>onPreview(files[active],art.querySelector('.current > :first-child'))
  $('plus').onclick=()=>zoom(1.2)
  $('minus').onclick=()=>zoom(1/1.2)
  $('percent').onclick=()=>zoom(0)
  const resize=new ResizeObserver(()=>zoom())
  resize.observe(art)
  sync();show(active)
  if(onHistory&&!indexOnly){
    const detach=onHistory(key=>{if(key)setPrevious(key)})
    signal.addEventListener('abort',detach,{once:true})
  }
  fan=createFan({root,files,tiles,initial:active,show,warm,visit,cancelVisit:navigate.cancel,signal})
  if(state.grid)$('stack').click()
  if(native){
    const frame=host.closest('[data-textpreview-state]')
    frame?.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.target===host||e.target.closest?.('input,textarea,select,[contenteditable=true]'))return
      work.onkeydown(e)
    },{signal})
  }
  work.onkeydown=e=>{
    if(e.isComposing||e.target.tagName==='SELECT')return
    if(e.key==='Escape'&&!map.hidden)closeMap()
    else if(fan.keydown(e)){}
    else if(e.code==='Backquote'&&!e.repeat&&!e.metaKey&&!e.ctrlKey)swap.click()
    else return
    e.preventDefault();e.stopPropagation()
  }
  work.onpointerdown=e=>{if(!e.target.closest('button,select,iframe'))work.focus({preventScroll:true})}
  return ()=>{abort.abort();resize.disconnect();observer.disconnect();root.replaceChildren()}
}
