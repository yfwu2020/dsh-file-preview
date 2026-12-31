import {markButton,marking} from './mark.js'
import {markSource} from './mark-capture.js'
import {originMotion} from './origin.js'
import {navigation} from './navigation.js'
import {bindTheme,statusFor} from './theme.js'
import {olderFiles} from './session.js'
import css from './preview.css'
import reading from './reading.css'
import html from './viewer.html'
import {make,details,createReader,thumb} from './content.js'
import {createStage} from './stage.js'
import {zoomWheelLabel} from './image-fit.js'
export function openViewer({ctx,id,files,initial,origin,draft,onSide,onNative,onClose}){
 const host=make('div')
 const root=host.attachShadow({mode:'open'})
 const style=make('style','',css+reading)
 const modal=make('dialog')
 modal.innerHTML=html
 root.append(style,modal)
 const $=key=>root.getElementById(key)
 const rail=$('rail'),viewer=$('viewer'),stage=$('stage')
 const abort=new AbortController(),signal=abort.signal
 bindTheme(root,signal)
 const status=statusFor(viewer,signal)
 const navigate=navigation(signal,status)
 async function handoff(file,open){
   if(await navigate(request=>open(file,request)))dispose()
 }
 const listen=(type,fn)=>window.addEventListener(type,fn,{signal})
 const read=draft?async f=>({url:f.draftUrl}):createReader(ctx,id,signal)
 const observer=new IntersectionObserver(items=>{
  for(const entry of items)if(entry.isIntersecting){
   observer.unobserve(entry.target)
   entry.target.load?.()
  }
 },{root:rail,rootMargin:'100px'})
const svg=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
const stack=svg('M3 6v13q0 2 2 2h13M9 3h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V5q0-2 2-2Z');
$('download').innerHTML=svg('M12 3v12m-6-6 6 6 6-6M4 20h16');
$('close').innerHTML=svg('M5 5l14 14M19 5 5 19');
let active=-1,lastMouse=null;
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
let cells=[];
let over=-1,drag=null;
const info=$('fileInfo');
let infoTimer=0,infoIndex=-1;

 const describeFile=i=>details(files[i])
function hideInfo(){
 clearTimeout(infoTimer);
 cells[infoIndex]?.removeAttribute('aria-describedby');
 infoIndex=-1;
 info.hidden=true;
}
function queueInfo(){
 hideInfo();
 if(over<0||drag!==null||viewer.hidden)return;
 const i=over;
 infoTimer=setTimeout(()=>{
  if(over!==i||!lastMouse||viewer.hidden||drag!==null||aim!==null||
     root.elementFromPoint(...lastMouse)?.closest('.thumb')!==cells[i])return;
  const box=cells[i].getBoundingClientRect();
  $('infoName').textContent=files[i].name;
  $('infoSource').textContent=files[i].from;
  $('infoFacts').textContent=describeFile(i);
  infoIndex=i;
  info.hidden=false;
  info.style.left=Math.round(box.right)+'px';
  info.style.top=Math.round(Math.max(64,Math.min(box.top+(box.height-info.offsetHeight)/2,
   rail.getBoundingClientRect().bottom-info.offsetHeight)))+'px';
  cells[i].setAttribute('aria-describedby','fileInfo');
 },650);
}
function highlight(i){
 if(i!==over){
  cells[over]?.classList.remove('over');
  over=i;
  cells[i]?.classList.add('over');
  queueInfo();
 }
}

 const label=document.createTextNode('')
 $('position').innerHTML=stack
 $('position').append(label)
 const motion=originMotion(modal,origin,files[initial].id,reduceMotion,dispose)
 const tip=$('exitTip'),defaultTip=tip.textContent
 function appendCrop(index,file){
   if(signal.aborted||index!==active)throw Error('预览已切换')
   const {editor,updated}=draft.append(index,file)
   if(updated){
     files.push(updated)
     appendCell(updated,files.length-1)
     label.data=(active+1)+' / '+files.length
   }
   return editor
 }
 function saveDraft(index,file){
   if(signal.aborted||index!==active)throw Error('预览已切换')
   const hero=stage.querySelector('.current img.hero')
   const updated=draft.replace(index,file)
   if(hero)Object.assign(files[index],updated)
   else files[index]=updated
   const mini=thumb(updated,read),cell=cells[index]
   observer.unobserve(cell.firstChild)
   cell.replaceChildren(mini)
   bodies[index].style=mini.style
   mini.load()
   cell.setAttribute('aria-label',updated.name)
   $('name').textContent=$('download').download=updated.name
   if(hero){
     hero.alt=updated.name
     hero.src=updated.draftUrl
   }else{
     mark.setAttribute('aria-disabled','true')
     present(updated)
   }
   status('已保存到草稿')
 }
 const mark=markButton(root.querySelector('.tools'),()=>{
   motion.settle()
   return {ctx,id,save:draft&&saveDraft.bind(null,active),appendCrop:draft&&appendCrop.bind(null,active),name:files[active].name,
     container:stage.querySelector('.current'),signal,modal}
 },stage,signal)
 $('openSide').after(mark)
 const present=createStage(stage,read,f=>handoff(f,onNative),signal,{fullscreen:true,onShow(file,panel){
   mark.setAttribute('aria-disabled',String(!markSource(panel)))
   tip.textContent=panel.querySelector('img.hero')?'图片上 '+zoomWheelLabel()+' + 滚轮缩放　·　双击复位　·　空白处滚轮翻页　·　空格退出':
     panel.querySelector('.model')?'拖动旋转　·　滚轮缩放　·　双击复位　·　空格退出':defaultTip
   motion.show(file,panel)
 }})
function select(i,ensure=false){
 if(i<0||i>=files.length||i===active||viewer.hidden||motion.closing)return;
 navigate.cancel()
 const prev=active;
 if(prev>=0)cells[prev].removeAttribute('aria-current');
 active=i;
 const f=files[i],cell=cells[i];
 cell.setAttribute('aria-current','true');
 if(ensure)reveal(cell,ensure==='center');
 $('name').textContent=f.name;$('source').textContent=f.from;
 label.data=(i+1)+' / '+files.length;
 $('download').href='#';$('download').download=f.name;
 mark.setAttribute('aria-disabled','true')
 present(f);
 if(prev>=0)requestMotion();else drawLift(0,true);
}
let frame=0,clock=0,aim=null,offset=0,velocity=0,step=0,topY=0,mode='wheel';
function readStrip(){
 const r=cells[0].getBoundingClientRect();
 step=r.height; topY=r.top+rail.scrollTop;
}
function reveal(cell,initial=false){
 if(initial)readStrip();
 if(rail.scrollHeight<=rail.clientHeight){aim=null;velocity=0;return}
 const box=rail.getBoundingClientRect(), item=cell.getBoundingClientRect();
 let delta=0;
 if(initial){
  // The native scroll range now clamps the first and last item.
  delta=(item.top+item.bottom-box.top-box.bottom)/2;
 }else if(item.top<box.top+4)delta=item.top-box.top-4;
 else if(item.bottom>box.bottom-4)delta=item.bottom-box.bottom+4;
 if(initial||reduceMotion.matches){rail.scrollTop+=delta;aim=null;velocity=0}
 else if(delta){offset=rail.scrollTop;aim=offset+delta;mode='reveal';velocity=0;requestMotion()}
}
function follow(fromPointer=false){
 if(!lastMouse||viewer.hidden)return;
 const idx=Math.floor((lastMouse[1]-topY+rail.scrollTop)/step);
 highlight(idx>=0&&idx<cells.length?idx:-1);
 if(fromPointer&&drag!==null&&over>=0)select(over);
}
// Keep the flat button as the hit target. Only its image moves in perspective.
let bodies=[];
function drawLift(dt,snap=false){
 const skip=snap||reduceMotion.matches;
 const clamp=n=>Math.min(1,Math.max(-1,n));
 const mid=rail.clientWidth/2;
 const y=lastMouse?(lastMouse[1]-topY+rail.scrollTop)/step-.5:-3;
 const x=lastMouse?clamp((lastMouse[0]-mid)/(.365*step)):0;
 let running=false;
 bodies.forEach(({style,state,velocity:speed},i)=>{
  const selected=i===active,hovered=i===over&&!selected;
  const edge=clamp((y-i)/.46);
  // Pull the nearer edge toward the pointer, then settle flat on selection.
  const depth=selected?61.7:hovered?30-5*edge*edge:0;
  const target=[depth,hovered?edge*5.5:0,hovered?-x*5.5:0];
  let dirty=skip;
  for(let j=0;j<3;j++){
   const gap=state[j]-target[j];
   if(!gap&&!speed[j])continue;
   dirty=true;
   const w=j===0?(gap>0 ? .035 : .046):.054;
   const decay=Math.exp(-w*dt),v=speed[j]+w*gap;
   const delta=(gap+v*dt)*decay;
   speed[j]=(speed[j]-w*v*dt)*decay;
   if(skip||(Math.abs(delta)<.015&&Math.abs(speed[j])<.001)||delta*gap<0){
    state[j]=target[j];speed[j]=0;
   }else{state[j]=target[j]+delta;running=true}
  }
  if(!dirty)return;
  const h=state[0]/61.7;
  style.setProperty('--depth',state[0].toFixed(3)+'px');
  style.setProperty('--pitch',state[1].toFixed(3)+'deg');
  style.setProperty('--yaw',state[2].toFixed(3)+'deg');
  style.setProperty('--alpha',(.75+h*.25).toFixed(4));
 });
 return running;
}
function requestMotion(){
 if(!frame&&!viewer.hidden)frame=requestAnimationFrame(tick)
}
function stopMotion(){
 if(frame)cancelAnimationFrame(frame);
 frame=clock=velocity=0;aim=null;
}
function tick(t){
 const dt=clock?Math.max(1,Math.min(36,t-clock)):12;
 clock=t;
 if(aim!==null){
  // Critically damped motion. Small trackpad deltas follow the fingers more closely.
  const w=mode==='fine' ? .076 : .036;
  const gap=offset-aim, decay=Math.exp(-w*dt),v=velocity+w*gap;
  offset=aim+(gap+v*dt)*decay;
  velocity=(velocity-w*v*dt)*decay;
  if(reduceMotion.matches||Math.abs(offset-aim)<.16||gap*(offset-aim)<0){
   offset=aim;aim=null;velocity=0;
  }
  rail.scrollTop=offset;
  // Use actual scrollTop after layout rounding, including the last settling frame.
  follow();
 }
 const lifting=drawLift(dt);

 frame=0;
 if(lifting||aim!==null)requestMotion();else clock=0;
}
rail.addEventListener('pointerdown',e=>{
 if(e.button!==0||e.pointerType==='touch'||!e.target.closest('.thumb'))return;
 hideInfo();resetWheel();drag=e.pointerId;lastMouse=[e.clientX,e.clientY];follow(true);requestMotion();
});
function endDrag(){if(drag!==null){drag=null;queueInfo()}}
listen('pointerup',endDrag);
listen('pointercancel',endDrag);
listen('blur',()=>{resetWheel();endDrag();if(lastMouse)highlight(-1);lastMouse=null;requestMotion()});
rail.addEventListener('pointermove',e=>{
 if(e.pointerType==='touch'||viewer.hidden)return;
 if(drag!==null&&!e.buttons)endDrag();
 lastMouse=[e.clientX,e.clientY];follow(true);requestMotion();
});
rail.addEventListener('pointerleave',()=>{
 highlight(-1);lastMouse=null;if(mode!=='reveal')resetWheel();requestMotion()
});
rail.addEventListener('scroll',()=>{if(lastMouse){follow();queueInfo();requestMotion()}},{passive:true});
listen('resize',()=>{
 motion.settle()
 if(viewer.hidden)return;
 highlight(-1);lastMouse=null;reveal(cells[active],true);requestMotion();
});
let carried=0,lastTime=-Infinity,lastStep=-Infinity,lastDir=0,zone='';
function resetWheel(){
 carried=lastDir=0;lastTime=lastStep=-Infinity;zone='';
 aim=null;velocity=0;
}
function slideStrip(dy,discrete){
 const high=rail.scrollHeight-rail.clientHeight;
 if(high<=0)return;
 if(aim===null){offset=rail.scrollTop;aim=offset;velocity=0}
 const fine=!discrete&&Math.abs(dy)<step*.64;
 const amount=fine?dy:(discrete?Math.sign(dy)*step:Math.max(-step,Math.min(step,dy)));

 // Equal and opposite wheel ticks cancel even halfway through the first step.
 if((aim-offset)*amount<0){
  velocity=0;
  if(fine||Math.abs(aim-offset)>step+.01)aim=offset;
 }
 mode=fine?'fine':'wheel';
 aim=Math.max(0,Math.min(high,offset+Math.max(-step*2.4,Math.min(step*2.4,aim-offset+amount))));
 requestMotion();
}
function flip(dy,now,discrete){
 const dir=Math.sign(dy);
 if(dir!==lastDir||now-lastTime>155){carried=0;lastStep=-Infinity}
 lastDir=dir;carried+=Math.abs(dy);
 // Ignore trackpad jitter, and don't let one large wheel event skip files.
 if(discrete||(now-lastStep>=150&&carried>=(lastStep===-Infinity?9:60))){
  select(active+dir,true);
  carried=discrete?0:Math.min(24,Math.max(0,carried-60));lastStep=now;
 }
}
viewer.addEventListener('wheel',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
 const now=performance.now(),x=e.clientX,y=e.clientY;
 const hit=e.target,cell=hit?.closest('.thumb');
 const next=(cell||hit===rail)?'rail':hit?.closest('.paper,.site')?'content':
   hit===viewer?'blank':'other';
 if(zone!==next||(next!=='rail'&&now-lastTime>155)){resetWheel();zone=next}
 if(e.defaultPrevented)return;
 const discrete=e.deltaMode!==0;
 if(next==='rail'){
  e.preventDefault();lastMouse=[x,y];follow();
  slideStrip(e.deltaY,discrete);queueInfo();
 }else{
  lastMouse=null;highlight(-1);requestMotion();
  if(next==='blank'){
   e.preventDefault();flip(e.deltaY,now,discrete);
  }
  // Documents and webpages keep native scrolling, including at either end.
 }
 lastTime=now;
},{passive:false});

 const closeView=()=>{navigate.cancel();motion.close()}
 function dispose(){
   motion.cancel()
   if(signal.aborted)return
   viewer.hidden=true
   stopMotion();hideInfo();observer.disconnect();abort.abort()
   modal.close();host.remove();onClose()
 }
 if(draft){
   $('openSide').remove()
   rail.setAttribute('aria-label','当前草稿的图片')
   viewer.setAttribute('aria-label','待发送图片预览')
 }else $('openSide').onclick=()=>handoff(files[active],onSide)
 // Only the currently focused, visible sandbox can dismiss this viewer.
 listen('message',e=>{
   if(marking()||e.origin!=='null'||e.data!=='dsh-file-preview:close')return
   const frame=stage.querySelector('.current iframe[sandbox="allow-scripts"]')
   if(frame&&root.activeElement===frame&&e.source===frame.contentWindow)closeView()
 })
 $('close').onclick=closeView
 $('download').onclick=async e=>{
   e.preventDefault()
   const f=files[active],link=$('download')
   link.classList.add('busy')
   try{
     const {url}=await read(f)
     if(signal.aborted)return
     const a=make('a');a.href=url;a.download=f.name;a.click()
   }catch{if(!signal.aborted)$('source').textContent='下载失败'}
   finally{link.classList.remove('busy')}
 }
 viewer.onclick=e=>{if(e.target===viewer)closeView()}
 modal.oncancel=e=>{e.preventDefault();if(!marking())closeView()}
 window.addEventListener('keydown',e=>{
   if(marking()||e.isComposing||e.metaKey||e.altKey||e.ctrlKey)return
   const key=e.key
   if(![' ','Escape','ArrowDown','ArrowUp','Tab'].includes(key))return
   e.stopImmediatePropagation()
   if(key===' '&&root.activeElement?.closest('.tools button,video,audio'))return
   e.preventDefault()
   if(key===' '||key==='Escape'){if(!e.repeat)closeView();return}
   if(key==='Tab'){
     const controls=[...(older.hidden?[]:[older]),...(draft?[]:[$('openSide')]),mark,$('download'),$('close'),cells[active],
       ...stage.querySelectorAll('.current .markdown [role=link]')]
     const i=controls.indexOf(root.activeElement)
     const next=controls[i<0?0:(i+(e.shiftKey?controls.length-1:1))%controls.length]
     if(next===cells[active])reveal(next)
     next.focus({preventScroll:true})
   }else{resetWheel();select(active+(key==='ArrowDown'?1:-1),true)}
 },{capture:true,signal})
 function appendCell(f,i){
   const cell=make('button','thumb'),mini=thumb(f,read)
   cell.setAttribute('aria-label',f.name)
   cell.onclick=()=>{resetWheel();select(i)}
   cell.append(mini);rail.append(cell)
   if(mini.load)observer.observe(mini)
   cells.push(cell)
   bodies.push({style:mini.style,state:[0,0,0],velocity:[0,0,0]})
 }
 function buildRail(){
   cells=[]
   bodies=[]
   files.forEach(appendCell)
 }
 const older=$('older')
 const more=()=>!draft&&ctx.get('sessions').binding(id)?.eventSource.getSnapshot().hasMore
 older.hidden=!more()
 older.onclick=async()=>{
   older.disabled=true
   try{
     const next=await olderFiles(ctx,id,signal)
     if(signal.aborted)return
     const index=next.findIndex(f=>f.id===files[active].id)
     if(index>=0&&next.length>files.length){
       resetWheel();hideInfo();lastMouse=null;over=-1
       observer.disconnect()
       rail.replaceChildren()
       files=next
       buildRail()
       active=index
       cells[index].setAttribute('aria-current','true')
       label.data=(index+1)+' / '+files.length
       reveal(cells[index],true);drawLift(0,true)
     }
     older.hidden=!more()
   }catch{older.title='加载失败，点击重试'}
   finally{older.disabled=false}
 }
 buildRail()
 document.body.append(host)
 viewer.hidden=false
 modal.showModal()
 viewer.focus({preventScroll:true})
 select(initial,'center')
 return dispose
}
