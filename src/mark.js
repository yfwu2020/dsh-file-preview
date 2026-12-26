import {make} from './content.js'
import {bindTheme,statusFor} from './theme.js'
import {addMarkedImage} from './mark-attachment.js'
import {captureMark,markSource} from './mark-capture.js'
import css from './mark.css'

const icons={
  pen:'M4 16 16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  arrow:'M4 20 20 4M7 4h13v13',
  rect:'M3 5h18v14H3z',
  undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  redo:'M15 5l6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  clear:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  close:'M5 5l14 14M19 5 5 19',
  download:'M12 3v12m-6-6 6 6 6-6M4 20h16',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14'
}
function button(parent,label,icon,click){
  const el=make('button')
  el.type='button'
  el.title=label
  el.setAttribute('aria-label',label)
  if(icon)el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg>'
  else el.textContent=label
  el.onclick=click
  parent.append(el)
  return el
}

function paint(g,{tool,color,width,points}){
  const [x,y]=points[0],[a,b]=points.at(-1)
  g.lineCap=g.lineJoin='round'
  g.strokeStyle=g.fillStyle=color
  g.lineWidth=width
  g.beginPath()
  if(tool==='rect')g.rect(x,y,a-x,b-y)
  else if(tool==='arrow'){
    const angle=Math.atan2(b-y,a-x)
    const size=Math.min(width*4.5,Math.hypot(b-y,a-x)*.45)
    g.moveTo(x,y)
    g.lineTo(a,b)
    for(const d of [-.52,.52]){
      g.moveTo(a,b)
      g.lineTo(a-size*Math.cos(angle+d),b-size*Math.sin(angle+d))
    }
  }else{
    g.moveTo(x,y)
    for(const [u,v] of points)g.lineTo(u,v)
  }
  g.stroke()
}

// Retain geometry in bitmap coordinates, independent of the current zoom.
// Clear is a single reversible edit, never a full-canvas undo snapshot.
function drawing(base,layer,main,bar,choice,signal){
  const {width,height}=base
  layer.width=width
  layer.height=height
  const g=layer.getContext('2d'),figure=layer.parentElement
  let tool='pen',color='#f03939',size=4,space=false,drag,zoom=1,frame
  const history=[],future=[]
  function pick(group,selected){
    for(const el of group)el.setAttribute('aria-pressed',String(el===selected))
  }
  const tools=[['pen','画笔'],['arrow','箭头'],['rect','矩形']].map(([key,label])=>
    button(bar,label,key,e=>{tool=key;pick(tools,e.currentTarget)}))
  pick(tools,tools[0])
  const palette=make('div','palette')
  const swatch=button(bar,'颜色与粗细',null,()=>showPalette(palette.hidden))
  swatch.replaceChildren(make('b'))
  function showPalette(show){
    palette.hidden=!show
    swatch.setAttribute('aria-expanded',String(show))
  }
  const colors=[['红','#f03939'],['黄','#ffb000'],['蓝','#2274ff'],['绿','#13af67'],['黑','#161618'],['白','#fff']].map(([name,value])=>{
    const el=button(palette,name+'色',null,()=>{
      color=value
      swatch.style.setProperty('--paint',color)
      pick(colors,el)
    })
    el.style.setProperty('--paint',value)
    el.replaceChildren(make('b'))
    return el
  })
  colors[0].click()
  const label=make('label','','粗细'),range=make('input')
  range.type='range';range.min=1;range.max=12;range.value=size
  range.oninput=()=>size=Number(range.value)
  label.append(range)
  palette.append(label)
  bar.append(palette,make('i'))
  showPalette(false)
  bar.closest('dialog').addEventListener('pointerdown',e=>{
    if(!palette.contains(e.target)&&!swatch.contains(e.target))showPalette(false)
  })
  const undo=button(bar,'撤销','undo',()=>move(history,future))
  const redo=button(bar,'重做','redo',()=>move(future,history))
  const clear=button(bar,'清空标记','clear',()=>commit(null))
  const dirty=()=>!!history.at(-1)
  function move(from,to){
    if(!drag&&from.length){to.push(from.pop());render()}
  }
  function commit(stroke){
    history.push(stroke)
    future.length=0
    render()
  }
  function render(){
    if(frame)cancelAnimationFrame(frame)
    frame=0
    g.clearRect(0,0,width,height)
    for(let i=history.lastIndexOf(null)+1;i<history.length;i++)paint(g,history[i])
    if(drag?.stroke)paint(g,drag.stroke)
    undo.disabled=!history.length
    redo.disabled=!future.length
    clear.disabled=!dirty()
  }
  button(choice,'缩小','minus',()=>scale(1/1.25))
  const percent=button(choice,'适应窗口',null,()=>scale(0))
  button(choice,'放大','plus',()=>scale(1.25))
  function scale(factor,e){
    if(drag)return
    const old=figure.getBoundingClientRect(),rect=main.getBoundingClientRect()
    const x=e?.clientX??rect.left+rect.width/2,y=e?.clientY??rect.top+rect.height/2
    const fit=Math.min((main.clientWidth-24)/width,(main.clientHeight-24)/height,1)
    zoom=factor?Math.max(fit,Math.min(8,zoom*factor)):fit
    figure.style.width=width*zoom+'px'
    figure.style.height=height*zoom+'px'
    percent.textContent=Math.round(zoom*100)+'%'
    if(!factor||!old.width)return
    const next=figure.getBoundingClientRect()
    main.scrollLeft+=next.left+(x-old.left)*next.width/old.width-x
    main.scrollTop+=next.top+(y-old.top)*next.height/old.height-y
  }
  const fit=new ResizeObserver(()=>scale(0))
  fit.observe(main)
  signal.addEventListener('abort',()=>{fit.disconnect();cancelAnimationFrame(frame)},{once:true})
  main.onwheel=e=>{
    if(!e.ctrlKey&&!e.metaKey)return
    e.preventDefault()
    scale(Math.exp(Math.max(-.4,Math.min(.4,-e.deltaY*.002))),e)
  }
  function point(e){
    const box=layer.getBoundingClientRect()
    return [(e.clientX-box.left)*width/box.width,(e.clientY-box.top)*height/box.height]
  }
  layer.onpointerdown=e=>{
    if(drag||e.button!==0)return
    e.preventDefault()
    layer.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX+main.scrollLeft,y:e.clientY+main.scrollTop}
    if(!space){
      drag.stroke={tool,color,width:size/zoom,points:[point(e)]}
      frame=requestAnimationFrame(render)
    }
  }
  layer.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    if(!drag.stroke){
      main.scrollLeft=drag.x-e.clientX
      main.scrollTop=drag.y-e.clientY
      return
    }
    const {points,tool}=drag.stroke
    if(tool!=='pen')points.length=1
    const batch=tool==='pen'&&e.getCoalescedEvents?.()
    if(batch?.length){
      for(const sample of batch)points.push(point(sample))
    }else points.push(point(e))
    frame||=requestAnimationFrame(render)
  }
  layer.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    layer.onpointermove(e)
    const {stroke}=drag
    drag=null
    if(stroke)commit(stroke)
  }
  layer.onpointercancel=layer.onlostpointercapture=e=>{if(drag?.id===e.pointerId){drag=null;render()}}
  function pan(value){space=value;main.classList.toggle('pan',value)}
  window.addEventListener('blur',()=>pan(false),{signal})
  scale(0);render()
  return {dirty,pan,undo,redo,last:()=>history.at(-1),drawing:()=>!!drag,hidePalette(){
    if(palette.hidden)return false
    showPalette(false);swatch.focus();return true
  }}
}

let active
export function marking(){return !!active}
export function markButton(parent,options){
  return button(parent,'画笔标记','pen',()=>openMark(options()))
}

function openMark({ctx,id,name,container,pane,signal,onAdded}){
  if(active||signal.aborted)return
  const host=make('div'),life=new AbortController()
  const root=host.attachShadow({mode:'open'})
  host.dataset.previewMark=''
  const dialog=make('dialog')
  dialog.setAttribute('aria-label','画笔标记')
  bindTheme(root,life.signal)
  root.append(make('style','',css),dialog)
  const header=make('header'),main=make('main'),footer=make('footer')
  const bar=make('div','bar'),choice=make('div','choice')
  dialog.append(header,main,footer)
  const status=statusFor(dialog,life.signal)
  let drawingState,shot,layer,busy=false,saved
  function close(){
    if(life.signal.aborted)return
    signal.removeEventListener('abort',close)
    life.abort()
    dialog.close()
    host.remove()
    if(shot)shot.canvas.width=layer.width=0
    active=null
  }
  const confirm=make('div','confirm'),box=make('div')
  confirm.hidden=true
  confirm.append(box)
  dialog.append(confirm)
  box.append(make('p','','放弃未导出的标记？'))
  function dismiss(){
    confirm.hidden=true
    header.inert=main.inert=footer.inert=false
    cancel.focus()
  }
  const keep=button(box,'继续标记',null,dismiss)
  button(box,'放弃标记',null,close).className='primary'
  function requestClose(){
    if(busy&&drawingState||drawingState?.drawing())return
    if(!confirm.hidden)return dismiss()
    if(drawingState?.hidePalette())return
    if(!drawingState?.dirty()||saved===drawingState.last())return close()
    header.inert=main.inert=footer.inert=true
    confirm.hidden=false
    keep.focus()
  }
  const cancel=button(header,'退出标记','close',requestClose)
  const title=make('strong','',name)
  header.append(title)
  const copy=button(header,'复制图片','copy',()=>output('copy'))
  const download=button(header,'下载标记图片','download',()=>output('download'))
  const add=button(header,'添加到对话',null,()=>output('add'))
  add.className='primary'
  function lock(value){
    busy=value
    copy.disabled=download.disabled=add.disabled=value
    cancel.disabled=value&&!!drawingState
    main.inert=footer.inert=value
  }
  async function output(action){
    if(!drawingState||busy||drawingState.drawing()||!confirm.hidden)return
    lock(true)
    try{
      const out=make('canvas')
      out.width=layer.width;out.height=layer.height
      const g=out.getContext('2d')
      g.drawImage(shot.canvas,0,0)
      g.drawImage(layer,0,0)
      const blob=await new Promise(resolve=>out.toBlob(resolve,'image/png'))
      out.width=0
      if(life.signal.aborted)return
      if(!blob)throw Error('图片导出失败')
      if(action==='add'){
        const editor=addMarkedImage(ctx,id,new File([blob],shot.name,{type:'image/png'}))
        close()
        onAdded?.()
        editor.focus({preventScroll:true})
      }else if(action==='copy'){
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
        status('已复制图片')
      }else{
        const link=make('a')
        link.href=URL.createObjectURL(blob)
        link.download=shot.name
        link.click()
        setTimeout(()=>URL.revokeObjectURL(link.href),30000)
        status('已导出 PNG')
      }
      saved=drawingState.last()
    }catch(error){
      if(!life.signal.aborted)status(action==='copy'?'复制失败，请下载图片':error.message)
    }finally{if(!life.signal.aborted)lock(false)}
  }
  function position(){
    if(!pane)return
    const {left,top,width,height}=pane.getBoundingClientRect()
    if(!width||!height)return close()
    Object.assign(dialog.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'})
  }
  dialog.oncancel=e=>{e.preventDefault();requestClose()}
  dialog.onkeydown=e=>{
    e.stopPropagation()
    const key=e.key.toLowerCase()
    if(key==='escape'){
      e.preventDefault()
      if(!e.repeat)requestClose()
    }else if(!busy&&confirm.hidden&&drawingState){
      if((e.metaKey||e.ctrlKey)&&['s','z','y'].includes(key)){
        e.preventDefault()
        if(key==='s')download.click()
        else (key==='y'||e.shiftKey?drawingState.redo:drawingState.undo).click()
      }else if(key===' '){
        e.preventDefault()
        drawingState.pan(true)
      }
    }
  }
  dialog.onkeyup=e=>{if(e.key===' ')drawingState?.pan(false)}
  active=host
  signal.addEventListener('abort',close,{once:true})
  document.body.append(host)
  if(pane){
    const resize=new ResizeObserver(position)
    resize.observe(pane)
    life.signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
    window.addEventListener('resize',position,{signal:life.signal})
    position()
    if(life.signal.aborted)return
  }
  lock(true)
  const capture=captureMark(markSource(container),name)
  dialog.showModal()
  main.textContent='正在准备画面…'
  capture.then(result=>{
    if(life.signal.aborted){result.canvas.width=0;return}
    shot=result
    title.textContent=title.title=shot.name
    layer=make('canvas')
    const figure=make('figure')
    figure.append(shot.canvas,layer)
    main.replaceChildren(figure)
    footer.append(bar,choice)
    drawingState=drawing(shot.canvas,layer,main,bar,choice,life.signal)
    lock(false)
  }).catch(error=>{
    if(!life.signal.aborted)main.textContent=error.name==='Error'?error.message:'无法获取当前画面，请退出后重试'
  })
}

// The native path bar also exists for files opened directly from the tree,
// outside the conversation file switcher. Resolve its actual renderer on click.
export function nativeMark(ctx,id,path,content,copy){
  const frame=content.closest('[data-textpreview-state]')
  const header=frame?.querySelector('[data-textpreview-path]')?.parentElement||frame?.querySelector('header')
  if(!header)return
  const life=new AbortController()
  const host=make('span')
  host.style.cssText='display:inline-flex;flex:none;margin-right:4px'
  const root=host.attachShadow({mode:'open'})
  bindTheme(root,life.signal)
  const current=()=>{
    const body=content.querySelector(copy?'[data-session-switcher]':'[data-session-document]')
    const panel=body?.shadowRoot?.querySelector('.panel.current')
    if(copy)return panel?.dataset.fileId===copy.id?panel:undefined
    return panel||content
  }
  const mark=markButton(root,()=>({
    ctx,id,name:path.split('/').pop(),container:current(),signal:life.signal,pane:frame
  }))
  mark.className='header-swap'
  const update=()=>{
    const visible=!!markSource(current())
    if(visible&&!host.isConnected)header.prepend(host)
    else if(!visible)host.remove()
  }
  const observer=new MutationObserver(update)
  observer.observe(content,{childList:true,subtree:true,attributes:true,attributeFilter:['data-shared-ready','data-copy-ready']})
  update()
  return ()=>{observer.disconnect();life.abort();host.remove()}
}
