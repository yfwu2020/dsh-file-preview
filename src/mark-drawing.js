import {make} from './content.js'
import {button,icons} from './mark-ui.js'
import {markViewport} from './mark-viewport.js'

function paint(g,{tool,color,width,points,fill}){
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
  if(fill){g.globalAlpha=.2;g.fill();g.globalAlpha=1}
  g.stroke()
}

// Only preferences survive closing an editor. Bitmaps, selection and history
// belong to one preview and never follow the user into a different file.
const tools=[['pen','画笔'],['rect','方框'],['arrow','箭头'],['crop','截图']]
const prefs=tools.map(()=>({color:'#f03939',size:4,fill:false}))
let selected=0
function cursor(key){
  const path=icons[key],hot=key==='pen'||key==='arrow'?'3 20':'3 4'
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round">'+
    '<path stroke="white" stroke-width="4" d="'+path+'"/><path stroke="#202126" stroke-width="1.8" d="'+path+'"/></svg>'
  return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'") '+hot+', crosshair'
}

export function drawing(shot,layer,main,bar,choice,signal,historyChanged){
  const {width,height}=shot.canvas
  layer.width=width
  layer.height=height
  const g=layer.getContext('2d'),figure=layer.parentElement
  const history=[],future=[]
  let space=false,drag,frame,crop,tool,pref
  const scale=(factor,e)=>{if(!drag?.stroke&&!drag?.crop)view.scale(factor,e)}
  button(choice,'缩小','minus',()=>scale(1/1.25))
  const percent=button(choice,'适应窗口',null,()=>scale(0))
  button(choice,'放大','plus',()=>scale(1.25))
  const view=markViewport(shot,main,figure,percent,signal)
  const selection=make('div','selection')
  selection.hidden=true
  for(const corner of ['nw','ne','se','sw'])selection.append(make('i',corner))
  figure.append(selection)
  const buttons=tools.map(([,label],i)=>button(bar,label,tools[i][0],()=>select(i)))
  const settings=make('div','settings'),measure=make('span','measure')
  const colors=[['红','#f03939'],['黄','#ffb000'],['蓝','#2274ff'],['绿','#13af67'],['黑','#161618'],['白','#fff']].map(([name,color])=>{
    const el=button(settings,name+'色',null,()=>{pref.color=color;sync()})
    el.style.setProperty('--paint',color)
    el.dataset.color=color
    el.replaceChildren(make('b'))
    return el
  })
  const range=make('input'),value=make('output')
  range.type='range';range.min=1;range.max=12;range.setAttribute('aria-label','粗细')
  range.oninput=()=>{pref.size=Number(range.value);sync()}
  // The default mouse interaction would focus the range and blur a live
  // webpage. Track the pointer here and keep native keyboard support.
  range.onpointerdown=e=>{
    if(e.button!==0)return
    e.preventDefault()
    range.setPointerCapture(e.pointerId)
    range.onpointermove(e)
  }
  range.onpointermove=e=>{
    if(!range.hasPointerCapture(e.pointerId))return
    const r=range.getBoundingClientRect()
    const vertical=getComputedStyle(range).writingMode.startsWith('vertical')
    const amount=vertical?(r.bottom-e.clientY-7)/(r.height-14):(e.clientX-r.left-7)/(r.width-14)
    range.value=String(Math.round(1+amount*11))
    range.oninput()
  }
  settings.append(range,value)
  const fill=button(settings,'填充方框','fill',()=>{pref.fill=!pref.fill;sync()})
  const remove=button(bar,'取消选区','close',()=>commit({crop:null}))
  bar.append(settings,measure,remove,make('i'))
  const undo=button(bar,'撤销','undo',()=>move(history,future))
  const redo=button(bar,'重做','redo',()=>move(future,history))
  const clear=button(bar,'清空标记','clear',()=>commit(null))
  function sync(){
    for(const el of colors)el.setAttribute('aria-pressed',String(pref.color===el.dataset.color))
    value.textContent=range.value=String(pref.size)
    fill.hidden=tool!=='rect'
    fill.setAttribute('aria-pressed',String(pref.fill))
    settings.style.setProperty('--paint',pref.color)
  }
  function select(i){
    if(drag)return
    selected=(i+tools.length)%tools.length
    pref=prefs[selected]
    tool=tools[selected][0]
    layer.style.cursor=''
    main.style.setProperty('--cursor',cursor(tool))
    buttons.forEach((el,index)=>el.setAttribute('aria-pressed',String(index===selected)))
    settings.hidden=tool==='crop'
    measure.hidden=tool!=='crop'
    sync()
    region(crop)
  }
  function move(from,to){
    if(!drag&&from.length){to.push(from.pop());render()}
  }
  function commit(entry){
    history.push(entry)
    future.length=0
    render()
  }
  function region(r){
    selection.hidden=!r
    remove.hidden=tool!=='crop'||!r
    measure.textContent=r?r.w+' × '+r.h:'拖动框选'
    if(!r)return
    Object.assign(selection.style,{left:r.x/width*100+'%',top:r.y/height*100+'%',
      width:r.w/width*100+'%',height:r.h/height*100+'%'})
  }
  let dirty=false
  function render(){
    if(frame)cancelAnimationFrame(frame)
    frame=0
    crop=null;dirty=false
    g.clearRect(0,0,width,height)
    for(let i=history.lastIndexOf(null)+1;i<history.length;i++){
      const entry=history[i]
      if('crop' in entry)crop=entry.crop
      else{paint(g,entry);dirty=true}
    }
    if(drag?.stroke)paint(g,drag.stroke)
    region(drag?.crop||crop)
    undo.disabled=!history.length
    redo.disabled=!future.length
    clear.disabled=!dirty&&!crop
    historyChanged(undo.disabled,redo.disabled)
  }
  signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true})
  main.addEventListener('wheel',e=>{
    if(e.altKey||!e.deltaY||!e.ctrlKey&&!e.metaKey&&!drag?.middle)return
    e.preventDefault()
    e.stopPropagation()
    scale(Math.exp(Math.max(-.4,Math.min(.4,-e.deltaY*.002))),e)
  },{passive:false,signal})
  const clamp=(n,max)=>Math.max(0,Math.min(max,n))
  function point(e){
    const box=layer.getBoundingClientRect()
    return [clamp((e.clientX-box.left)*width/box.width,width),clamp((e.clientY-box.top)*height/box.height,height)]
  }
  function handle(x,y){
    if(!crop)return ''
    const left=x-crop.x,top=y-crop.y,right=left-crop.w,bottom=top-crop.h
    const d=8/view.zoom
    if(left < -d||top < -d||right>d||bottom>d)return ''
    const edge=(Math.abs(top)<d?'n':Math.abs(bottom)<d?'s':'')+
      (Math.abs(left)<d?'w':Math.abs(right)<d?'e':'')
    return edge||'move'
  }
  function adjust(x,y){
    const {edge,start:[a,b]}=drag
    if(edge==='move')return {...crop,x:clamp(crop.x+x-a,width-crop.w),y:clamp(crop.y+y-b,height-crop.h)}
    const l=edge&&!edge.includes('w')?crop.x:x,t=edge&&!edge.includes('n')?crop.y:y
    const r=edge?edge.includes('e')?x:crop.x+crop.w:a
    const bottom=edge?edge.includes('s')?y:crop.y+crop.h:b
    return {x:Math.min(l,r),y:Math.min(t,bottom),w:Math.abs(r-l),h:Math.abs(bottom-t)}
  }
  function down(e,forwarded=false){
    if(drag||e.button!==0&&e.button!==1)return
    if(!forwarded){e.preventDefault();layer.setPointerCapture(e.pointerId)}
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,middle:e.button===1}
    main.closest('dialog').classList.add('drawing')
    if(space||drag.middle)main.classList.add('pan')
    else if(tool==='crop'){
      drag.start=point(e).map(Math.round)
      drag.edge=handle(...drag.start)
      drag.crop=adjust(...drag.start)
    }else{
      drag.stroke={tool,color:pref.color,width:pref.size/view.zoom,fill:tool==='rect'&&pref.fill,points:[point(e)]}
      frame=requestAnimationFrame(render)
    }
  }
  layer.onpointerdown=e=>down(e)
  layer.onpointermove=e=>{
    if(!drag&&tool==='crop'){
      const edge=handle(...point(e))
      layer.style.cursor=edge?edge==='move'?edge:edge+'-resize':''
    }
    if(drag?.id!==e.pointerId)return
    if(drag.crop){
      drag.crop=adjust(...point(e).map(Math.round))
      region(drag.crop)
    }else if(!drag.stroke){
      view.pan(drag.x-e.clientX,drag.y-e.clientY)
      drag.x=e.clientX;drag.y=e.clientY
    }else{
      const {points,tool}=drag.stroke
      if(tool!=='pen')points.length=1
      const batch=tool==='pen'&&e.getCoalescedEvents?.()
      if(batch?.length){for(const sample of batch)points.push(point(sample))}
      else points.push(point(e))
      frame||=requestAnimationFrame(render)
    }
  }
  function finish(){
    drag=null
    main.closest('dialog').classList.remove('drawing')
    layer.style.cursor=''
    pan(space)
  }
  layer.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    layer.onpointermove(e)
    const {stroke,crop:box}=drag
    finish()
    if(stroke)commit(stroke)
    else if(box?.w>=2&&box.h>=2)commit({crop:box})
    else region(crop)
  }
  function cancelDrag(){
    if(!drag)return
    finish()
    render()
  }
  layer.onpointercancel=layer.onlostpointercapture=e=>{if(drag?.id===e.pointerId)cancelDrag()}
  layer.onauxclick=e=>{if(e.button===1)e.preventDefault()}
  function pan(value){space=value;main.classList.toggle('pan',space||!!drag?.middle)}
  window.addEventListener('blur',()=>{cancelDrag();pan(false)},{signal})
  select(selected);render()
  return {dirty:()=>dirty||!!crop,pan,undo,redo,last:()=>history.at(-1),drawing:()=>!!drag,
    crop:()=>crop,cycle:steps=>select(selected+steps),down:e=>down(e,true)}
}
