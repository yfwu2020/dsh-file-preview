export function createFan({root,files,tiles,initial,show,warm,visit,cancelVisit,signal}){
 const $=key=>root.getElementById(key)
 const work=$('work'),deck=$('deck'),grip=$('grip'),stack=$('stack'),map=$('map')
 const clamp=(n,min,max)=>Math.max(min,Math.min(max,n)),abs=Math.abs
 function positionFan(){
   handleX=cx; handleY=H-78; sy=handleY-25-34*k
   hitArea()
 }
 let handleX,handleY,active=initial,mode='',sel=initial,focus=initial,reduce=matchMedia('(prefers-reduced-motion:reduce)').matches
 let W,H,cx,sy,k,pitch
 let req=0,then=0,ptr=null,key='',wheel=0
const pullTip=$('pullTip'),cardMenu=$('cardMenu'),openInTab=$('openInTab');
let gesture=null,departing=null,confirming=null;
const count=files.length;
const middle=i=>count<7?(count-1)/2:clamp(i,3,count-4);
let center=middle(initial),restW,wheelTime=0;
let homeX=-10,homeY=0,gathering=false,landing=false;
const mini=$('mini'),press={depth:0,vdepth:0},stackMotion={spread:0,vspread:0};
let cards=Array.from({length:count},()=>({x:0,y:0,w:0,a:0,opacity:0}));
// Only the seven visible lanes, one incoming lane on each side and
// cards still fading at an edge need integration. Keep their original z-order.
let first=0,last=-1
function windowCards(reset=false){
 const left=Math.max(0,Math.ceil(center-4)),right=Math.min(count-1,Math.floor(center+4))
 if(reset||last<first){
  first=left;last=right
  return
 }
 while(first<left&&first<=last&&cards[first].opacity<.003)first++
 while(last>right&&last>=first&&cards[last].opacity<.003)last--
 // A wheel burst may cross several lanes before the next paint.
 if(first>last){first=left;last=right;for(let i=left;i<=right;i++)prime(i);return}
 while(first>left)prime(--first)
 while(last<right)prime(++last)
}
function prime(i){
 const side=Math.sign(i-center)
 const t=target(center+side*3.8)
 place(cards[i],{...t,opacity:0})
}
function hasCards(test){
 for(let i=first;i<=last;i++)if(test(cards[i]))return true
 return false
}

function target(i,at=focus){
 if(!mode&&departing?.index===i && cards[i].opacity>.003)return departing.end;
 if(mode){
  const p=clamp(i-center,-3.8,3.8),rad=3*p*Math.PI/180,w=100*k*(1-.04*abs(p));
  const d=i-at, r=d*d;
  // Short-range pull and a weaker response through the next pair.
  const follow=.77*Math.exp(-1.55*r)+.23*Math.exp(-.39*r);
  const end=clamp(3-abs(d),0,1);
  const fade=end*end*(3-2*end);
  const pull=gesture?.axis==='pull'?gesture:null;
  const q=pull?clamp(pull.dist/pull.threshold,0,1):0;
  const held=pull&&i===sel;
  const reach=w*.64*.41*follow*fade*(held?1:1-.55*q);
  // Neighbours pivot slightly away, fading out toward the ends.
  const fan=d*fade*Math.exp(.74*(1-r));
  const shift=7.6*k*fan*(1-.52*q);
  if(held){
   const extra=Math.max(0,pull.dist-pull.threshold);
   const lift=Math.min(pull.dist,pull.threshold)+extra/(1+extra/48);
   const x=p*pitch+Math.sin(rad)*(reach+lift*.6)+clamp(pull.dx*.18,-10,10)*q;
   const y=sy-(20-2.2*p*p)*k-Math.cos(rad)*reach-lift;
   return {x,y:Math.max(108+w*.32,y),w:w*(1+.045*q),a:3*p*(1-.7*q),opacity:1}
  }
  return {x:p*pitch+Math.sin(rad)*reach+Math.cos(rad)*shift,
          y:sy-(20-2.2*p*p)*k-Math.cos(rad)*reach+Math.sin(rad)*shift,
          w,a:3*p+3.3*fan,opacity:abs(i-center)<=3?1:0};
 }
 return folded(i);
}
function folded(i){
 const j=clamp(i-center,-1,1);
 return {x:homeX+j*5,y:homeY+(j?2:-1),w:restW,a:j*12,opacity:0}
}
// Exact damped spring step; a reversal changes the goal but keeps velocity.
function spring(p,name,goal,dt,freq,damping){
 const vname='v'+name,velocity=p[vname]||0,offset=p[name]-goal;
 const drag=freq*damping,phase=freq*Math.sqrt(1-damping*damping);
 const decay=Math.exp(-dt*drag),cos=Math.cos(phase*dt),sin=Math.sin(phase*dt)/phase;
 p[name]=goal+decay*(offset*cos+(velocity+drag*offset)*sin);
 p[vname]=decay*(velocity*cos-(drag*velocity+freq*freq*offset)*sin)
}
function place(p,t){
 Object.assign(p,t,{vx:0,vy:0,vw:0,va:0,flight:null})
}
// Replacing a native tab destroys the fan. Let the file check start
// immediately, but keep the fan until the last visible card has landed.
let finishReturn
function returnFlight(){
 if(!gathering||!hasCards(p=>p.opacity>=.003))return
 return new Promise(resolve=>{
  const done=()=>{
   clearTimeout(limit)
   finishReturn=null
   resolve()
  }
  // A backgrounded panel can stop receiving animation frames.
  const limit=setTimeout(done,350)
  finishReturn=done
 })
}
function cascade(open){
 const box=mini.getBoundingClientRect(),panel=work.getBoundingClientRect();
 homeX=(box.left+box.width/2-panel.left)-cx;
 homeY=(box.top+box.height/2-panel.top);
 gathering=!open&&!reduce;landing=false;
 work.classList.toggle('gather',gathering);
 windowCards();
 for(let i=first;i<=last;i++){
  const p=cards[i],dist=abs(i-center),rank=Math.min(3,dist);
  if(reduce){place(p,target(i));continue}
  if(!open&&departing?.index===i){p.flight=null;continue}
  if(open&&dist>3){
   if(p.opacity<.003)place(p,target(i));
   p.flight=null;continue
  }
  if(p.opacity<.003){
   place(p,folded(i));if(!open)continue
  }
  const moving=p.opacity>0&&(!!p.flight||Math.hypot(p.vx,p.vy)>20);
  const wait=open?rank*.020:(3-rank)*.016;
  // Lift successively, but let the side cards clear each other before
  // spreading. Never interrupt live velocity with a fresh delay.
  const lead=open&&!moving&&rank?(3-rank)*.012:0;
  p.flight={rank,age:moving?0:-wait,lead,open,initial:p.opacity}
 }
}
// The centre clears the stack first. On return, the sides tuck inward
// faster than they descend, so the stack catches the whole fan.
function fly(p,t,i,dt,forecast=false){
 const f=p.flight,rank=f.rank,open=f.open;
 f.age+=dt;
 if(f.age<=0)return;
 const step=Math.min(dt,f.age);
 const speed=open?28-rank*2.25:37-rank*1.2;
 const damping=open?.94-.053*rank:.94;
 const lateral=Math.min(step,f.age-f.lead);
 if(lateral>0)spring(p,'x',t.x,lateral,open&&rank?23.5-rank*.5:speed,damping);
 spring(p,'y',t.y,step,open?speed*1.18:speed*.78,open?.90:.93);
 spring(p,'w',t.w,step,speed*1.02,.92);
 spring(p,'a',t.a,step,speed*.96,damping);
 const origin=folded(i);
 const separation=Math.hypot(p.x-origin.x,p.y-origin.y);
 // Only soften the last few pixels inside the miniature. No long dissolve.
 const edge=clamp(separation/9,0,1);
 p.opacity=(open?1:f.initial)*edge*edge*(3-2*edge);
 if(!forecast&&!open&&rank===(departing?.index===center?1:0)&&!landing&&f.age>.075&&separation<12){
  landing=true;press.vdepth+=3.9
 }
 if(open){
  if(f.age>=.31+.014*rank)p.flight=null
 }else if(f.age>=.248||separation<.35&&f.age>.13)place(p,t)

}
// Same frame clock and damping as the inner pair. Scrubbing never changes the spread.
function tickStack(dt,snap){
 const goal=mode?1:0;
 if(snap||reduce){stackMotion.spread=goal;stackMotion.vspread=0}
 else if(stackMotion.spread!==goal||stackMotion.vspread){
  spring(stackMotion,'spread',goal,dt,mode?23:35.8,mode?.887:.94);
  if(abs(goal-stackMotion.spread)<.001&&abs(stackMotion.vspread)<.08){
   stackMotion.spread=goal;stackMotion.vspread=0
  }
 }
 const x=7.5*clamp(stackMotion.spread,0,1);
 if(miniShift!==x){
  miniShift=x;
  mini.style.setProperty('--offset',x+'px');
  mini.style.setProperty('--wings',x>1?'visible':'hidden')
 }
 return stackMotion.spread!==goal||!!stackMotion.vspread
}
let miniShift=-1;
function tick(dt,snap=false,flightTime=dt){
 windowCards(snap);
 let again=tickStack(dt,snap);
 for(let i=first;i<=last;i++){
  const p=cards[i],t=target(i);
  if(reduce||snap){place(p,t);continue}
  if(p.flight){
   if(p.flight.open&&(abs(i-center)>3||gesture?.axis==='pull'))p.flight=null;
   else {fly(p,t,i,flightTime);again=true;continue}
  }
  // Ordinary scrubbing and pulling keep their original response.
  const open=clamp((p.w/t.w-.8)*5,0,1);
  const rate=gesture?.axis==='pull'&&i===sel?54:mode?26+open*(6*Math.exp(-1.45*(i-focus)**2)-2):29;
  const alpha=reduce||snap?1:1-Math.exp(-rate*dt);
  for(const name of ['x','y','w','a','opacity']){
   const diff=t[name]-p[name];
   const eps=name==='opacity'?.002:.045;
   if((abs(diff)<eps&&abs(p['v'+name]||0)<1.2)||alpha===1){p[name]=t[name];p['v'+name]=0;continue}
   again=true;
   if(name==='opacity'){p[name]+=diff*alpha;continue}
   let v=p['v'+name]||0;
   const n=Math.ceil(dt*160);
   for(let s=0;s<n;s++){
    const step=dt/n, freq=rate*1.36;
    v+=((t[name]-p[name])*freq*freq-1.63*freq*v)*step;
    p[name]+=v*step;
   }
   p['v'+name]=v;
  }
 }
 

 if(snap||reduce){press.depth=press.vdepth=0}
 if(press.vdepth||press.depth){
  spring(press,'depth',0,dt,31,.79);
  if(abs(press.depth)<.001&&abs(press.vdepth)<.075)press.depth=press.vdepth=0;
  else again=true
 }
 const d=press.depth;
 if(d||mini.style.transform)mini.style.transform=d?'translateY('+d*13+'px) scale('+(1+d*.48)+','+(1-d)+')':'';
 if(gathering&&!hasCards(p=>p.flight)&&d<.026){
  gathering=false;work.classList.remove('gather')
 }
 draw();
 if(finishReturn&&(!gathering||!hasCards(p=>p.opacity>=.003)))finishReturn()
 return again;
}

function label(ctx,text,w,h){
 const fs=clamp(w*.125,8,11);
 ctx.font='600 '+fs+'px -apple-system, sans-serif';
 const x=-w/2+3,y=-h/2+3;
 const light=root.host.dataset.mode==='light';
 ctx.fillStyle=light?'rgba(255,255,255,.93)':'rgba(18,18,21,.85)';ctx.beginPath();ctx.roundRect(x,y,ctx.measureText(text).width+6,fs+4,3);ctx.fill();
 ctx.fillStyle=light?'#19191b':'white';ctx.fillText(text,x+3,y+fs+1)
}
// A card owns one small texture. Decoding updates that texture in place
// without cancelling the transform or changing stacking order.
const layers=new Map()
function paint(id,surface){
 const ctx=surface.getContext('2d')
 ctx.save()
 ctx.clearRect(0,0,240,168)
 ctx.setTransform(2,0,0,2,120,84)
 ctx.save()
 ctx.shadowColor=root.host.dataset.mode==='light'?'rgba(0,0,0,.19)':'rgba(0,0,0,.45)'
 ctx.shadowBlur=10;ctx.shadowOffsetY=4;ctx.fillStyle='#eee'
 ctx.beginPath();ctx.roundRect(-50,-32,100,64,8.3);ctx.fill();ctx.restore()
 ctx.clip()
 if(tiles[id])ctx.drawImage(tiles[id],-50,-32,100,64)
 ctx.strokeStyle='rgba(0,0,0,.28)';ctx.lineWidth=1.7;ctx.stroke()
 if(files[id].kind!=='图片')label(ctx,files[id].type.slice(0,5),100,64)
 ctx.restore()
}
function pose(p){
 return {transform:'translate3d('+p.x+'px,'+p.y+'px,0) rotate('+p.a+'deg) scale('+p.w/100+')',opacity:p.opacity}
}
// Sample the existing spring, including the per-lane delay. The compositor
// can advance the flight while DSH is busy. Keep the live spring in sync so
// a pointer, wheel, or reversal can interrupt at the current pose.
function project(i,p,surface){
 const start=document.timeline?.currentTime
 if(start==null||!surface.animate)return
 const state={...p,flight:{...p.flight}},end=target(i)
 const frames=[pose(state)]
 while(state.flight&&frames.length<48){
  fly(state,end,i,1/90,true)
  frames.push(pose(state))
 }
 const animation=surface.animate(frames,{duration:(frames.length-1)*1000/90,fill:'both',easing:'linear'})
 animation.startTime=start
 return animation
}
function position(i,p){
 let layer=layers.get(i)
 if(!layer){
  const surface=document.createElement('canvas')
  surface.width=240;surface.height=168
  surface.dataset.lane=i
  surface.style.zIndex=i
  deck.append(surface)
  layer={surface,dirty:true}
  layers.set(i,layer)
 }
 const {surface}=layer
 if(layer.dirty){paint(i,surface);layer.dirty=false}
 if(layer.animation&&layer.flight===p.flight&&layer.focus===focus)return
 layer.animation?.cancel()
 layer.animation=null
 Object.assign(surface.style,pose(p))
 if(p.flight&&layer.flight!==p.flight){
  layer.focus=focus
  layer.animation=project(i,p,surface)
 }
 layer.flight=p.flight
}
function removeLayer(i,layer){
 layer.animation?.cancel()
 layer.surface.remove()
 layers.delete(i)
}
let lastShown,warmedCenter,scrubPending=false
function syncSelection(){
 const shown=mode?sel:confirming?.item??active
 if(shown!==lastShown){lastShown=shown;show(shown)}
 if(mode&&warmedCenter!==center){
  warmedCenter=center
  warm(center)
 }else if(!mode&&warmedCenter!==undefined){
  warmedCenter=undefined
  warm()
 }
 const caption=mode?(sel+1)+' / '+count:''
 if($('count').textContent!==caption)$('count').textContent=caption
}
function draw(){
 for(const [i,layer] of layers){
  if(i<first||i>last||(!cards[i].flight&&cards[i].opacity<.003))removeLayer(i,layer)
 }
 if(gesture?.axis==='pull'){
  const p=cards[sel],ready=gesture.ready;
  const hint=ready?'松开在新标签打开':'继续上拉开新标签';
  if(pullTip.textContent!==hint)pullTip.textContent=hint;
  pullTip.classList.toggle('ready',ready);
  pullTip.hidden=false;
  pullTip.style.left=clamp(cx+p.x,64,W-64)+'px';
  pullTip.style.top=Math.max(96,p.y-p.w*.32-10)+'px';
 }
 for(let i=first;i<=last;i++){
  const p=cards[i]
  if(p.flight||p.opacity>=.003)position(i,p)
 }
}
function animate(t){
 req=0;scrubPending=false
 const elapsed=Math.max(.001,(t-then)*.001)
 then=t
 const more=tick(Math.min(.04,elapsed),false,elapsed)
 // Give the animation the frame before starting any new document work.
 syncSelection()
 if(more&&!req)req=requestAnimationFrame(animate)
}
function requestPaint(){
 if(!req){then=performance.now();req=requestAnimationFrame(animate)}
}
function update(scrub=false){
 // Respond immediately on first contact. Later moves in the same frame
 // share one update; a press or confirmation always flushes the exact lane.
 if(!scrub||!scrubPending)syncSelection()
 scrubPending=scrub
 requestPaint()
}

function layout(){
 const widthNow=work.clientWidth,heightNow=work.clientHeight
 if(!widthNow||!heightNow||W===widthNow&&H===heightNow)return
 W=widthNow;H=heightNow;

 const inset=W<=500?23:32;
 k=clamp(Math.min((W-2*inset)/570,(H-80)/420),.25,1.03);pitch=74*k;
 cx=W/2;restW=26;positionFan();

 tick(0,true)
}
const quick=$('quick');

// Once a card settles, allow diagonal travel to the fixed action without picking
// every card crossed on the way. Horizontal scrubbing remains continuous.
let anchor=null, steering=false;
function resetAim(){anchor=null;steering=false}
function trackCard(x,y){
 if(mode!=='hover'||ptr!==null||y>=handleY-18)return;
 
 if(!anchor||anchor.id!==sel||Math.hypot(anchor.x-x,anchor.y-y)>5){
  anchor={id:sel,x,y,t:performance.now()}
 }
}
function towardsAction(x,y){
 if(mode!=='hover'||ptr!==null||!anchor||anchor.id!==sel)return false;
 const dx=x-anchor.x,dy=y-anchor.y;
 const tx=cx-anchor.x,ty=handleY-anchor.y;
 if(ty<=18)return false;
 const progress=dy/ty;
 const tolerance=6+progress*23+Math.abs(tx/ty)*(3+progress*15);
 const inside=dy>.5&&progress<1.35&&Math.abs(dx-tx*progress)<=tolerance;
 const quickAim=dy>1.5&&Math.abs(dx-tx*progress)<4+progress*17;
 if(inside&&(steering||quickAim||performance.now()-anchor.t>=50)){
  if(!steering){focus=sel;update()}
  steering=true;return true
 }
 if(steering)resetAim();
 return false
}
function endGesture(){
 const old=ptr;
 ptr=null;gesture=null;pullTip.hidden=true;dismissAction();
 if(old!==null&&grip.hasPointerCapture(old))grip.releasePointerCapture(old)
}
function inFan(x,y){
 return abs(x-cx)<=(Math.min(7,count)/2+.2)*pitch&&y>=sy-87*k-3&&y<sy+32*k
}
function selectPressed(x){
 releaseCascade();
 sel=focus=center+laneAt(x);
 resetAim();cancelLeave();update()
}
function commitNew(){
 const card=cards[sel];
 if(gesture?.axis==='pull'&&gesture.ready){
  departing={index:sel,end:{x:card.x,y:card.y-36*k,a:card.a*.6,w:card.w*.93,opacity:0}}
 }
 finish(true,true)
}
let menuZone=null;
function staysOnAction(x,y){
 const m=menuZone;
 if(!m||y<m.top-4||y>m.bottom)return false;
 if(y<=m.base)return x>=m.left-4&&x<=m.right+4;
 const t=clamp((y-m.base)/(m.shoulder-m.base),0,1);
 return x>=m.left-4+(m.min-m.left+4)*t && x<=m.right+4+(m.max-m.right-4)*t
}
function dismissAction(){
 cardMenu.hidden=true;menuZone=null;resetAim()
}
function showCardMenu(x,y){
 if(!mode||!inFan(x,y))return;
 endGesture();selectPressed(x);
 cardMenu.hidden=false;
 const p=target(sel,sel),a=p.a*Math.PI/180;
 const w=cardMenu.offsetWidth,h=cardMenu.offsetHeight;
 const left=clamp(Math.round(cx+p.x+Math.sin(a)*p.w*.32-w/2),6,W-w-6);
 let topEdge=Infinity;
 for(let i=Math.max(0,Math.ceil(center-3));i<=Math.min(count-1,center+3);i++){
  const c=target(i,sel),r=c.a*Math.PI/180;
  const half=c.w*(.5*Math.cos(r)+.32*abs(Math.sin(r)));
  if(cx+c.x+half<left||cx+c.x-half>left+w)continue;
  topEdge=Math.min(topEdge,c.y-c.w*(.32*Math.cos(r)+.5*abs(Math.sin(r))))
 }
 const top=Math.max(5,Math.floor(topEdge)-h-7);
 const lane=cx+(sel-center)*pitch,halfLane=.525*pitch;
 menuZone={left,right:left+w,top,base:top+h,
  shoulder:Math.max(top+h+1,topEdge+Math.min(9,p.w*.16)),
  min:Math.min(lane-halfLane,x-3),max:Math.max(lane+halfLane,x+3),
  bottom:Math.max(y+4,p.y+p.w*(.32*Math.cos(a)+.5*abs(Math.sin(a)))+4)};
 cardMenu.style.left=left+'px';cardMenu.style.top=top+'px';
 openInTab.blur()
}
// Capture first: the same move can immediately pick the next card.
work.addEventListener('pointermove',e=>{
 if(cardMenu.hidden||e.pointerType==='touch')return;
 if(cardMenu.contains(e.target)||staysOnAction(...coords(e))){
  cancelLeave();return
 }
 dismissAction();
 if(mode==='hover'&&!grip.contains(e.target)&&!quick.contains(e.target))queueLeave()
},true);
work.addEventListener('pointerleave',()=>{
 if(!cardMenu.hidden){dismissAction();if(mode==='hover')finish()}
});
openInTab.onclick=()=>{if(mode&&!cardMenu.hidden)commitNew()};
grip.oncontextmenu=e=>{
 e.preventDefault();
 if(ptr===null)showCardMenu(...coords(e))
};
grip.onauxclick=e=>e.preventDefault();
function moveGesture(e){
 const g=gesture;if(!g||e.pointerId!==ptr)return;
 const [x,y]=coords(e),dx=x-g.x,up=g.y-y;
 if(g.axis==='pending'&&Math.hypot(dx,up)>=6){
  if(up>abs(dx)*.82)g.axis='pull';
  else g.axis=abs(dx)>abs(up)?'scrub':'cancel'
 }
 if(g.axis==='pull'){
  g.dx=dx;g.dist=Math.max(0,up);
  g.ready=g.dist>=g.threshold-(g.ready?5:0);
  update()
 }else if(g.axis==='scrub'&&inFan(x,y))pick(x)
}
function hitArea(){
 const half=Math.min(284*k+3,(count/2+.2)*pitch),top=sy-87*k-4,bottom=handleY+18;
 const left=Math.min(cx-half,handleX-29),right=Math.max(cx+half,handleX+29);

 Object.assign(grip.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px',pointerEvents:mode?'auto':'none'});
 work.classList.toggle('peek',!!mode)
}
// Allow a short crossing between hit regions without restarting the fan.
let leaveTimer;
function cancelLeave(){clearTimeout(leaveTimer)}
function queueLeave(){
 cancelLeave();
 leaveTimer=setTimeout(()=>{if(mode==='hover'&&ptr===null&&cardMenu.hidden)finish()},85)
}
grip.onpointerenter=cancelLeave;
quick.onpointerleave=e=>{
 if(!grip.contains(e.relatedTarget)&&mode==='hover'&&ptr===null)queueLeave()
};
// Keep the same narrow dead band for hover, wheel and press at a shared edge.
function laneAt(x){
 const position=clamp((x-cx)/pitch,-3,3),previous=sel-center;
 return abs(position-previous)<=.525?previous:clamp(Math.round(position+center),0,count-1)-center
}
function enter(type){
 if(mode||!map.hidden||!W)return;
 if(confirming)cancelVisit()
 finishReturn?.()
 confirming=null;resetAim();mode=type;wheel=0;wheelTime=0;
 if(!gathering){
  sel=focus=active<0?center:active;
  center=middle(sel)
 }
 departing=null;hitArea();cascade(true);update()
}
function finish(keep=false,pin=false){
 cancelLeave();
 if(!mode)return;
 endGesture();resetAim();const item=sel;mode='';ptr=null;key='';wheel=0;
 // Folding the fan and cancelling a preview are separate actions. The
 // closing animation redraws repeatedly while DSH checks the selected path.
 const hold=keep&&!pin&&item!==active?{item}:null
 confirming=hold
 hitArea();cascade(false);update();
 if(keep){
  const result=visit(item,pin,returnFlight())
  if(hold)result.finally(()=>{
   if(signal.aborted||confirming!==hold)return
   confirming=null
   update()
  })
 }
}
const coords=e=>{const b=work.getBoundingClientRect();return [(e.clientX-b.left),(e.clientY-b.top)]};
function pick(x){
 sel=center+laneAt(x);
 focus=clamp(center+clamp((x-cx)/pitch,-3,3),0,count-1);
 update(true)
}
function releaseCascade(){
 for(let i=first;i<=last;i++)if(cards[i].flight?.open)cards[i].flight=null
}
function slide(delta){
 releaseCascade();
 const next=clamp(sel+delta,0,count-1),d=next-sel;
 if(!d)return;
 center=middle(center+d);sel=focus=next;update()
}
quick.onpointerenter=stack.onpointerenter=e=>{
 cancelLeave();
 resetAim();
 if(mode||e.pointerType==='touch'||e.buttons)return;
 enter('hover')
};
grip.onpointermove=e=>{
 if(!cardMenu.hidden||!mode||mode==='key')return;
 if(ptr!==null){moveGesture(e);return}
 const [x,y]=coords(e);
 if(e.pointerType==='touch'||!inFan(x,y)||towardsAction(x,y))return;
 pick(x);trackCard(x,y)
};
grip.onpointerdown=e=>{
 if(!mode||mode==='key'||ptr!==null)return;
 const [x,y]=coords(e);
 if(!inFan(x,y)){finish();return}
 if(!cardMenu.hidden){dismissAction();return}
 if(e.button===2)return;
 if(e.button!==0&&e.button!==1)return;
 e.preventDefault();selectPressed(x);
 ptr=e.pointerId;grip.setPointerCapture(ptr);
 gesture={x,y,dx:0,dist:0,axis:'pending',ready:false,
  threshold:clamp(56*k,36,60),pin:e.button===1||e.metaKey||e.ctrlKey};
};
grip.onpointerup=e=>{
 if(e.pointerId!==ptr||!gesture)return;
 moveGesture(e);
 const g=gesture,[x,y]=coords(e);
 if(g.axis==='pull'&&g.ready){commitNew();return}
 if(g.axis==='pending'&&inFan(x,y)){finish(true,g.pin||e.metaKey||e.ctrlKey);return}
 // A partial pull always returns to its slot, never turning into a click.
 endGesture();focus=sel;update();
 if(g.axis==='scrub'&&e.pointerType==='touch'&&inFan(x,y)){finish(true);return}
 if(!inFan(x,y)&&mode==='hover')queueLeave()
};

grip.onlostpointercapture=grip.onpointercancel=e=>{if(e.pointerId===ptr)finish()};
grip.onpointerleave=e=>{

 if(ptr===null&&mode==='hover'&&!quick.contains(e.relatedTarget))queueLeave()
};

 work.addEventListener('pointerdown',e=>{
  if(!cardMenu.contains(e.target)&&!grip.contains(e.target)&&!quick.contains(e.target)&&mode)finish()
 },true)
work.addEventListener('wheel',e=>{
 if(!mode||e.ctrlKey||e.metaKey)return;e.preventDefault();if(ptr!==null)return;if(!cardMenu.hidden)dismissAction();resetAim();
 const delta=abs(e.deltaX)>abs(e.deltaY)?e.deltaX:e.deltaY;
 if(performance.now()-wheelTime>170||delta*wheel<0)wheel=0;
 wheelTime=performance.now();wheel+=delta*(e.deltaMode?80:1);
 const [x,y]=coords(e);
 const step=abs(wheel)>=50?Math.sign(wheel):0;
 if(step){wheel=0;releaseCascade()}
 if(mode==='hover'&&inFan(x,y)){
  // Read the pointer lane BEFORE moving the strip. At the ends only the
  // strip's actual travel counts, even when the pointer hasn't moved.
  const lane=laneAt(x),nextCenter=middle(center+step);
  const next=nextCenter+lane;
  if(center!==nextCenter||sel!==next||focus!==next){
   center=nextCenter;sel=focus=next;update(true)
  }
 }else if(step)slide(step);
 if(grip.contains(e.target))trackCard(x,y);
},{passive:false});

 const resize=new ResizeObserver(layout)
 resize.observe(work)
 window.addEventListener('blur',()=>finish(),{signal})
 signal.addEventListener('abort',()=>{
   resize.disconnect()
   layers.forEach((layer,i)=>removeLayer(i,layer))
   cancelLeave()
   cancelAnimationFrame(req)
   finishReturn?.()
 },{once:true})
 layout()
 return {
   finish,refresh(i){
    if(i===undefined)layers.forEach(layer=>{layer.dirty=true})
    else if(layers.has(i))layers.get(i).dirty=true
    if(W&&!signal.aborted&&(mode||gathering)&&(i===undefined||i>=first&&i<=last))requestPaint()
   },
   setActive(i){active=i;update()},
   index:()=>mode?sel:active,
   keydown(e){
     if(!mode)return false
     if(e.key==='Escape')finish()
     else if(e.key==='Enter')finish(true,!cardMenu.hidden||e.metaKey||e.ctrlKey)
     else if(/^Arrow/.test(e.key))slide(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)
     else return false
     return true
   }
 }
}
