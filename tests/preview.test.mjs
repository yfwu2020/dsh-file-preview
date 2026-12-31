import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'
import {collect,resolvePath,groupFiles} from '../src/session.js'
import {workspaceRequest} from '../src/workspace.js'

const event=(type,seq,data)=>({event:{type,seq,time:1700000000000,data}})
const file={name:'input.txt',mediaType:'text/plain',attachmentId:'a'}
const rows=[
  event('turn/start',0,{turn:1}),
  event('user/message',1,{content:[{type:'file',attachment:file}]}),
  event('assistant/message',2,{message:{content:[{type:'text',text:'[方案](<draft 1.html>) [图](b.png) [站点](https://example.com)'}]}}),
  event('turn/start',3,{turn:2}),
  event('tool/result',4,{message:{content:[{type:'file',path:'draft 1.html'}]}})
]
test('preserves chronological occurrences across turns and groups',()=>{
  const files=collect(rows,'/demo')
  assert.deepEqual(files.map(f=>f.name),['input.txt','draft 1.html','b.png','draft 1.html'])
  assert.equal(files[1].kind,'网页')
  assert.deepEqual([...groupFiles(files,'source').values()],[[0],[1,2,3]])
  assert.deepEqual([...groupFiles(files,'round').values()],[[0,1,2],[3]])
  assert.deepEqual([...groupFiles(files,'type').values()],[[0],[1,3],[2]])
})
test('non-file links, invalid encoding and traversal are excluded',()=>{
  for(const v of ['file:///tmp/demo','data:text/plain,123','%ZZ','../foo','//foo','javascript:alert(1)','a%00b'])
    assert.equal(resolvePath(v,'/demo'),undefined)
  assert.equal(resolvePath('art%20work.ts#L8','/demo'),'/demo/art work.ts')
})
const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8')
function harness(t,entries=rows,modules={},host={}){
  const dom=new JSDOM('<div data-conversation-session="id"><section data-chat-turn="1"><div data-message-attachments><span title="input.txt">input.txt</span></div><button title="draft 1.html">方案</button><textarea></textarea></section></div>',{runScripts:'outside-only',pretendToBeVisual:true})
  const w=dom.window,d=w.document,calls=[],slots={},cleanup=[],errors=[]
  w.addEventListener('error',e=>{errors.push(e.error);e.preventDefault()})
  t.after(()=>{cleanup.reverse().forEach(fn=>fn?.());w.close();assert.deepEqual(errors,[])})
  w.matchMedia=()=>({matches:true})
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  w.HTMLDialogElement.prototype.close=function(){this.open=false}
  w.HTMLElement.prototype.animate=()=>{}
  w.IntersectionObserver=w.ResizeObserver=class{observe(){} unobserve(){} disconnect(){}}
  w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder
  w.URL.createObjectURL=()=>'blob:preview'
  w.URL.revokeObjectURL=()=>{}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({measureText:()=>({width:30})},{get:(obj,k)=>obj[k]||(()=>{})})
  Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return this.id==='rail'?76:680}})
  Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return 600}})
  w.HTMLElement.prototype.getBoundingClientRect=function(){return {top:0,left:0,width:76,height:60,bottom:60,right:76}}
  const tabHost=d.createElement('div')
  d.body.append(tabHost)
  const react={useState:value=>[value,()=>{}],useRef:()=>({current:tabHost}),useLayoutEffect:fn=>cleanup.push(fn()),createElement:(type,values)=>({type,values})}
  let factory
  w.__ModuleLoader__={load(m){factory=m.factory}}
  w.eval(source)
  const api=factory(dep=>{
    if(dep==='react')return react
    if(Object.hasOwn(modules,dep))return modules[dep]
    throw Error('Unavailable host module '+dep)
  })
  const bytes=text=>({ok:true,value:{data:new TextEncoder().encode(text)}})
  const binding={eventSource:{getSnapshot:()=>({entries}),subscribe:()=>()=>{}},session:{readAttachment:a=>bytes(a.name)}}
  const definitions=[]
  const services={documentPreviews:{register:def=>{definitions.push(def);return ()=>definitions.pop()}},sessions:{list:{getSnapshot:()=>({byId:{id:{cwd:'/demo'}}})},binding:()=>binding},
    sidebarRight:{openResource:(...args)=>calls.push(args),openTab:(kind,opts)=>calls.push([kind,opts])},
    sidebarRightTabs:{register:def=>{assert.equal(def.multiple,true);return ()=>{}}},
    remote:{workspaceFiles:{stat:(_,path)=>({ok:true,value:{absolutePath:path}}),readBytes:()=>bytes('<script>alert(1)</script><p>ok</p>')}},
    uiConversation:{peekImageUrl:()=>null}}
  const ctx={get:k=>services[k],effect:fn=>cleanup.push(fn()),slots:{
    inject:(n,fn)=>fn(),register:({name,key},fn)=>{slots[name]=fn;if(key)slots[key]=fn;return ()=>{}}
  }}
  host.setup?.(ctx,services,definitions,w)
  api.apply(ctx)
  const mountNative=path=>{
    const tab=d.createElement('div')
    tab.dataset.sidebarRightTab='native-tab'
    tab.innerHTML='<section data-textpreview-state="text"><header></header><div data-textpreview-content><article>native</article></div></section>'
    d.body.append(tab)
    tab.querySelector('header').append(tabHost)
    slots['sidebar.right.tab.document.actions']({sessionId:'id',absolutePath:path})
    return tab
  }
  const mount=(file='1/user/message/0',copy=false)=>slots['sidebar.right.pane.tab']({sessionId:'id',useTabInfo:()=>({tab:{id:'plugin-tab',navigation:{params:{file,copy}},visible:true,signal:{},actions:services.sidebarRight}})})
  const space=(el=d.body,extra={})=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true,...extra}))
  const point=el=>el.dispatchEvent(new w.Event('pointerover',{bubbles:true}))
  return {w,d,calls,point,space,mount,mountNative,tabHost,binding,slots,definitions,cleanup,workspace:services.remote.workspaceFiles,root:()=>d.body.lastElementChild.shadowRoot}
}
const wait=()=>new Promise(r=>setTimeout(r,20))
test('compiled loader respects typing and IME, opens the hovered file and closes on Space',async t=>{
  const {d,point,space,root}=harness(t)
  point(d.querySelector('span'))
  assert.ok(space(d.querySelector('textarea')))
  assert.ok(space(d.body,{isComposing:true}))
  assert.ok(space(d.body,{ctrlKey:true}))
  assert.equal(space(),false)
  await wait()
  assert.equal(root().querySelector('#stage p').textContent,'input.txt')
  assert.equal(root().querySelectorAll('.thumb').length,4)
  space()
  assert.equal(root(),null)
})
test('short rail wheel stays still, blank switches, HTML is isolated, sidebar receives selection',async t=>{
  const {d,w,point,space,root,calls}=harness(t)
  point(d.querySelector('span'));space()
  const r=root(),rail=r.getElementById('rail')
  r.elementFromPoint=()=>rail.firstChild
  const wheel=el=>el.dispatchEvent(new w.WheelEvent('wheel',{deltaY:80,bubbles:true,cancelable:true}))
  wheel(rail)
  assert.equal(rail.scrollTop,0)
  assert.equal(r.getElementById('name').textContent,'input.txt')
  r.elementFromPoint=()=>r.getElementById('viewer')
  wheel(r.elementFromPoint())
  await wait()
  const frame=r.querySelector('iframe')
  assert.equal(frame.getAttribute('sandbox'),'allow-scripts')
  assert.match(frame.srcdoc,/default-src 'none'/)
  assert.match(frame.srcdoc,/alert\(1\)/)
  r.getElementById('openSide').click()
  await wait()
  assert.deepEqual(calls,[['dsh-resource://file/session/id//demo/draft%201.html']])
  assert.equal(root(),null)
})
for(const count of [1,2,4,7,32])test('sidebar fan and index with '+count+' files',async t=>{
  const items=Array.from({length:count},(_,i)=>event('user/message',i+1,{content:[{type:'file',attachment:{...file,name:i+'.txt'}}]}))
  const {w,mount,tabHost,calls}=harness(t,items)
  mount()
  const r=tabHost.shadowRoot,$=id=>r.getElementById(id)
  $('stack').onpointerenter({buttons:0,pointerType:'mouse'})
  $('grip').onpointermove({clientX:340,clientY:460,pointerType:'mouse'})
  if(count===2){
    assert.equal($('filename').textContent,'0.txt')
    $('grip').onpointermove({clientX:355,clientY:460,pointerType:'mouse'})
  }
  await wait()
  assert.equal($('filename').textContent,Math.min(3,Math.floor(count/2))+'.txt')
  $('stack').click()
  assert.equal(r.querySelectorAll('.item').length,count)
  r.querySelector('.item:last-child .add').click()
  await wait()
  assert.equal(calls.length,1)
  r.querySelector('.item:last-child button').click()
  await wait()
  assert.equal($('filename').textContent,(count-1)+'.txt')
  if(count>1){
    $('swap').click()
    await wait()
    assert.equal($('filename').textContent,'0.txt')
  }
})
test('DSH presented files and successful writes are merged within one turn only',()=>{
  const files=collect([
    event('turn/start',0,{turn:1}),
    event('tool/call',1,{callId:'a',name:'write',arguments:'{"file_path":"a.txt"}'}),
    event('tool/result',2,{message:{source:{callId:'a'},content:[]},meta:{path:'/demo/a.txt'}}),
    event('deliverables/presented',3,{turn:1,files:[{path:'a.txt'},{path:'b.md'}]}),
    event('assistant/message',4,{message:{content:[{type:'text',text:'[下载](a.txt)'}]}}),
    event('tool/call',5,{callId:'b',name:'edit',arguments:{file_path:'bad.txt'}}),
    event('tool/result',6,{message:{source:{callId:'b'},isError:true,content:[]}}),
    event('deliverables/presented',7,{turn:2,files:[{path:'a.txt'}]})],'/demo')
  assert.deepEqual(files.map(f=>f.name),['a.txt','b.md','a.txt'])
  assert.equal(files[0].alias,'下载')
})
test('earlier pages prepend files without changing the main preview',async t=>{
  const entries=rows.slice(1)
  const {binding,point,d,space,root}=harness(t,entries)
  let hasMore=true
  binding.eventSource.getSnapshot=()=>({entries,hasMore})
  binding.session.loadOlder=async()=>{entries.unshift(event('user/message',0,{content:[{type:'file',attachment:{name:'earlier.md'}}]}));hasMore=false}
  point(d.querySelector('span'));space()
  const r=root()
  r.getElementById('older').click()
  await wait()
  assert.equal(r.getElementById('name').textContent,'input.txt')
  assert.equal(r.querySelector('[aria-current]').getAttribute('aria-label'),'input.txt')
  assert.equal(r.querySelector('.thumb').getAttribute('aria-label'),'earlier.md')
  assert.equal(r.getElementById('older').hidden,true)
})
test('long rail scrolls independently, click selects and outside click closes',async t=>{
  const items=Array.from({length:18},(_,i)=>event('user/message',i+1,{content:[{type:'file',attachment:{...file,name:i?i+'.txt':'input.txt'}}]}))
  const {w,d,point,space,root}=harness(t,items)
  point(d.querySelector('span'));space()
  const r=root(),rail=r.getElementById('rail')
  Object.defineProperty(rail,'scrollHeight',{value:1080})
  rail.dispatchEvent(new w.WheelEvent('wheel',{deltaY:80,bubbles:true,cancelable:true,clientY:90}))
  await wait()
  assert.ok(rail.scrollTop>0)
  assert.equal(r.getElementById('name').textContent,'input.txt')
  rail.children[5].click()
  assert.equal(r.getElementById('name').textContent,'5.txt')
  r.getElementById('viewer').click()
  assert.equal(root(),null)
})
test('presented-file card opens the exact path even with a duplicate filename',async t=>{
  const {w,d,root,point,space}=harness(t,[event('deliverables/presented',1,{turn:1,files:[{path:'a/same.txt'},{path:'b/same.txt'}]})])
  const el=d.createElement('div')
  el.setAttribute('data-presented-file','')
  el.innerHTML='<button title="/demo/a/same.txt"></button><span>same.txt</span>'
  d.querySelector('section').append(el)
  point(el.lastChild);space()
  assert.equal(root().getElementById('position').textContent,'1 / 2')
  const r=root()
  const doc=()=>r.querySelector('.paper')
  await wait()
  const wheel=new w.WheelEvent('wheel',{bubbles:true,deltaY:100,cancelable:true})
  assert.ok(doc().dispatchEvent(wheel))
  assert.equal(r.getElementById('position').textContent,'1 / 2')
})
test('fan supports a contextual new tab without switching the current document',async t=>{
  const {mount,tabHost,calls}=harness(t)
  mount()
  const $=id=>tabHost.shadowRoot.getElementById(id)
  $('stack').onpointerenter({buttons:0,pointerType:'mouse'})
  $('grip').oncontextmenu({clientX:390,clientY:460,preventDefault(){}})
  assert.equal($('cardMenu').hidden,false)
  $('openInTab').click()
  await wait()
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'dsh-resource://file/session/id//demo/b.png')
  assert.equal(calls[0][1].revealIfOpened,false)
  assert.equal($('filename').textContent,'input.txt')
  assert.equal($('cardMenu').hidden,true)
})
test('animated fan completes both directions without dropping the current file',async t=>{
  const {w,mount,tabHost}=harness(t)
  w.matchMedia=()=>({matches:false})
  mount()
  const $=id=>tabHost.shadowRoot.getElementById(id)
  $('stack').onpointerenter({buttons:0,pointerType:'mouse'})
  await new Promise(r=>setTimeout(r,450))
  assert.equal($('mini').style.getPropertyValue('--wings'),'visible')
  $('quick').onpointerleave({relatedTarget:null})
  await new Promise(r=>setTimeout(r,540))
  assert.equal($('mini').style.getPropertyValue('--wings'),'hidden')
  assert.equal($('filename').textContent,'input.txt')
})

function toolLink(d,name,label,state='ok'){
  const row=d.createElement('div')
  row.dataset.tool=name
  row.dataset.state=state
  row.innerHTML='<button aria-expanded="false">展开</button><button type="button"><span><span></span></span></button><span>55KB +978 −0</span>'
  const target=row.querySelector('span span')
  target.textContent=label
  d.querySelector('section').append(row)
  return target
}
const call=(seq,name,path,turn=1)=>event('tool/call',seq,{turn,callId:String(seq),name,arguments:JSON.stringify({file_path:path})})
const result=(seq,id,content=[],meta={})=>event('tool/result',seq,{message:{source:{callId:id},content},meta})
const image=id=>({type:'image',attachment:{attachmentId:id,mediaType:'image/png'}})

test('Space opens a finished step during streaming and resolves anonymous images by call, turn and path',async t=>{
  const entries=[call(1,'read_image','/demo/a/test.png'),call(2,'read_image','b/test.png')]
  const {d,point,space,root,calls,binding}=harness(t,entries)
  const target=toolLink(d,'read_image','a/test.png')
  point(target)
  assert.ok(space())
  entries.push(result(3,2,[image('b')],{path:'/demo/b/test.png'}),result(4,1,[image('a')],{path:'/demo/a/test.png'}),call(5,'write','next.md'))
  const ids=[]
  binding.session.readAttachment=a=>{ids.push(a.attachmentId);return {ok:true,value:{data:new Uint8Array(5)}}}
  assert.equal(space(),false)
  await wait()
  assert.deepEqual(ids,['a'])
  assert.equal(root().querySelectorAll('.thumb').length,2)
  assert.equal(root().getElementById('position').textContent,'2 / 2')
  root().getElementById('openSide').click()
  await wait()
  assert.deepEqual(calls,[['dsh-resource://file/session/id//demo/a/test.png']])
})
test('stationary pointer is hit-tested again after live layout changes, including a write with a size suffix',async t=>{
  const {d,point,space,root}=harness(t,[call(1,'read','x.md'),result(2,1),call(3,'write','prototype-guide/index.html'),result(4,3)])
  const before=toolLink(d,'read','x.md'),after=toolLink(d,'write','prototype-guide/index.html')
  point(before)
  d.elementFromPoint=()=>after
  assert.equal(space(),false)
  await wait()
  assert.equal(root().getElementById('name').textContent,'index.html')
  assert.ok(root().querySelector('iframe'))
  space()
  d.elementFromPoint=()=>before
  assert.equal(space(),false)
  assert.equal(root().getElementById('name').textContent,'x.md')
})
test('process paths do not capture typing, row disclosure or ambiguous, failed and interrupted steps',t=>{
  const {d,point,space,root}=harness(t,[call(1,'read','a/test.md'),result(2,1),call(3,'read','b/test.md'),result(4,3),
    call(5,'read','stop.md'),result(6,5,[],{stopped:true}),call(7,'read','fail.md'),
    event('tool/result',8,{message:{source:{callId:'7'},isError:true}})])
  for(const [label,state] of [['test.md'],['fail.md'],['stop.md'],['a/test.md','error'],['b/test.md','running']]){
    point(toolLink(d,'read',label,state))
    assert.ok(space())
  }
  const target=toolLink(d,'read','a/test.md')
  point(target.closest('[data-tool]').firstChild)
  assert.ok(space())
  point(target)
  d.querySelector('textarea').focus()
  assert.ok(space())
  assert.equal(root(),null)
})
test('nested reads, patch moves and later edits merge per turn without parsing tool output',()=>{
  const files=collect([event('turn/start',0,{turn:1}),
    event('tool/ptc-dispatch',1,{name:'read',arguments:{file_path:'a#1.md'},content:[{type:'text',text:'[x](not-a-file.md)'}]}),
    call(2,'edit','a#1.md'),result(3,2),
    event('tool/call',4,{name:'apply_patch',callId:'4',arguments:{input:'*** Begin Patch\n*** Update File: b.md\n*** Move to: c.md\n*** Delete File: gone.md\n*** Add File: shot.mjs\n*** End Patch'}}),
    result(5,4),event('turn/start',6,{turn:2}),
    event('tool/ptc-dispatch',7,{name:'read',arguments:{file_path:'a#1.md'}})],'/demo')
  assert.deepEqual(files.map(f=>[f.path,f.from]),[['/demo/a#1.md','输出'],['/demo/c.md','输出'],['/demo/shot.mjs','输出'],['/demo/a#1.md','过程']])
  assert.equal(files[0].revision,3)
})
test('unavailable tool image attachment falls back to its workspace file',async t=>{
  const {d,point,space,root,binding}=harness(t,[call(1,'read_image','a.png'),result(2,1,[image('gone')])])
  binding.session.readAttachment=async()=>{throw Error('gone')}
  point(toolLink(d,'read_image','a.png'))
  assert.equal(space(),false)
  await wait()
  assert.equal(root().querySelector('#stage img')?.src,'blob:preview')
})

function filesForSwitching(){
  return ['input.txt','middle.png','end.md','last.txt'].map((name,i)=>
    event('user/message',i+1,{content:[{type:'file',attachment:{name,attachmentId:String(i)}}]}))
}
function flipWheel(w,root,deltaY=1){
  root().getElementById('viewer').dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY,deltaMode:1}))
}
test('fullscreen wheel anchors the photo, drag pans, blank flips and another file starts fitted',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  point(d.querySelector('span'));space()
  const r=root(),cells=r.querySelectorAll('.thumb')
  cells[1].click()
  await wait()
  const img=r.querySelector('#stage .current img.hero'),panel=img.parentNode
  panel.getBoundingClientRect=()=>({left:50,top:10,width:800,height:600})
  panel.parentElement.getBoundingClientRect=panel.getBoundingClientRect
  Object.defineProperties(img,{naturalWidth:{value:1600},naturalHeight:{value:800}})
  const wheel=(deltaY,opts={})=>img.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY,clientX:650,clientY:210,cancelable:true,bubbles:true,...opts}))
  const pose=()=>img.style.transform.match(/-?[\d.]+/g).map(Number).slice(1)
  // Plain wheel never activates zoom and is left for the host.
  assert.equal(wheel(-100),true)
  assert.equal(img.style.transform,'')
  assert.equal(wheel(-100,{metaKey:true}),true)
  assert.equal(img.style.transform,'')
  assert.equal(wheel(-100,{ctrlKey:true,altKey:true}),true)
  assert.equal(wheel(-100,{ctrlKey:true,shiftKey:true}),true)
  assert.equal(img.style.transform,'')
  assert.match(r.getElementById('exitTip').textContent,/图片上 Ctrl \+ 滚轮缩放/)
  assert.equal(wheel(-100,{ctrlKey:true}),false)
  const [x,y,,scale]=pose()
  assert.ok(scale>1)
  assert.ok(Math.abs(x+200*scale-200)<.001)
  assert.ok(Math.abs(y-100*scale+100)<.001)
  assert.ok(panel.classList.contains('photo-zoom'))
  assert.equal(panel.style.getPropertyValue('--photo-width'),'800px')
  assert.equal(panel.style.getPropertyValue('--photo-height'),'400px')
  assert.equal(r.getElementById('name').textContent,'middle.png')
  // Releasing the modifier or the wrong modifier only scrolls, never zooms.
  assert.equal(wheel(100),true)
  assert.equal(wheel(100,{metaKey:true}),true)
  assert.equal(pose()[3],scale)
  assert.equal(wheel(-10,{deltaX:30,ctrlKey:true}),true)
  assert.equal(pose()[3],scale)
  img.setPointerCapture=()=>{}
  img.dispatchEvent(new w.MouseEvent('pointerdown',{clientX:90,clientY:110}))
  img.dispatchEvent(new w.MouseEvent('pointermove',{clientX:100,clientY:100}))
  assert.deepEqual(pose(),[x+10,y-10,0,scale])
  img.dispatchEvent(new w.Event('lostpointercapture'))
  img.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}))
  assert.equal(img.style.transform,'')
  assert.equal(panel.classList.contains('photo-zoom'),false)
  assert.equal(wheel(3,{deltaMode:1}),true)
  assert.equal(img.style.transform,'')
  assert.equal(wheel(3,{deltaMode:1,ctrlKey:true}),false)
  assert.ok(pose()[3]<1)
  flipWheel(w,root)
  await wait()
  assert.equal(r.getElementById('name').textContent,'end.md')
  assert.equal(wheel(90,{ctrlKey:true}),true)
  cells[1].click()
  await wait()
  assert.equal(r.querySelector('#stage .current img').style.transform,'')
  space()
})
test('small portrait grows to its fitted boundary, then zooms inside it across resizes',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  let trigger
  const stage=()=>root().getElementById('stage')
  w.ResizeObserver=class{
    constructor(fn){this.fn=fn}
    observe(el){if(el.id==='stage')trigger=this.fn}
    disconnect(){}
  }
  point(d.querySelector('span'));space()
  root().querySelectorAll('.thumb')[1].click()
  await wait()
  const img=stage().querySelector('img.hero'),panel=img.parentNode
  Object.defineProperties(img,{naturalWidth:{value:150},naturalHeight:{value:300}})
  stage().getBoundingClientRect=panel.getBoundingClientRect=()=>({left:0,top:0,width:900,height:600})
  const zoom=()=>img.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY:-200,clientX:400,clientY:240,cancelable:true,bubbles:true,ctrlKey:true}))
  img.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY:-200,clientX:400,clientY:240,cancelable:true,bubbles:true}))
  assert.equal(img.style.transform,'')
  zoom()
  assert.match(img.style.transform,/translate3d\(0px,0px,0\) scale\(1\./)
  assert.ok(!panel.classList.contains('photo-zoom'))
  zoom()
  assert.ok(panel.classList.contains('photo-zoom'))
  assert.equal(panel.style.getPropertyValue('--photo-width'),'300px')
  assert.equal(panel.style.getPropertyValue('--photo-height'),'600px')
  stage().getBoundingClientRect=()=>({left:0,top:0,width:250,height:800})
  trigger()
  assert.equal(panel.style.getPropertyValue('--photo-width'),'250px')
  assert.equal(panel.style.getPropertyValue('--photo-height'),'500px')
  img.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}))
  assert.ok(!panel.classList.contains('photo-zoom'))
  space()
})
test('fullscreen image wheel zoom follows Command on macOS and updates the hint',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  Object.defineProperty(w.navigator,'platform',{value:'MacIntel',configurable:true})
  point(d.querySelector('span'));space()
  const r=root()
  r.querySelectorAll('.thumb')[1].click()
  await wait()
  const img=r.querySelector('#stage .current img.hero'),panel=img.parentNode
  panel.getBoundingClientRect=()=>({left:50,top:10,width:800,height:600})
  panel.parentElement.getBoundingClientRect=panel.getBoundingClientRect
  Object.defineProperties(img,{naturalWidth:{value:1600},naturalHeight:{value:800}})
  const wheel=(deltaY,opts={})=>img.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY,clientX:650,clientY:210,cancelable:true,bubbles:true,...opts}))
  const scale=()=>Number(img.style.transform.match(/scale\(([\d.]+)\)/)?.[1]||0)
  assert.match(r.getElementById('exitTip').textContent,/图片上 ⌘ \+ 滚轮缩放/)
  // Command zooms; a bare scroll, trackpad pinch/Ctrl or Option does not.
  assert.equal(wheel(-100),true)
  assert.equal(wheel(-100,{ctrlKey:true}),true)
  assert.equal(wheel(-100,{metaKey:true,altKey:true}),true)
  assert.equal(scale(),0)
  assert.equal(wheel(-100,{metaKey:true}),false)
  const zoomed=scale()
  assert.ok(zoomed>1)
  assert.equal(wheel(100,{ctrlKey:true}),true)
  assert.equal(scale(),zoomed)
  assert.equal(wheel(100,{metaKey:true,shiftKey:true}),true)
  assert.equal(scale(),zoomed)
  assert.equal(wheel(100,{metaKey:true}),false)
  assert.ok(scale()<zoomed)
  space()
})
test('wheel keeps the last picture until decoding, ignores late frames and preserves scroll on return',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  let decoded
  w.HTMLImageElement.prototype.decode=()=>new Promise(resolve=>{decoded=resolve})
  point(d.querySelector('span'));space()
  await wait()
  const stage=root().getElementById('stage')
  const shown=()=>stage.querySelector('.current .paper')
  shown().scrollTop=82
  flipWheel(w,root)
  await wait()
  assert.equal(shown().textContent,'input.txt')
  assert.equal(stage.querySelector('.pending img').alt,'middle.png')
  assert.ok(stage.querySelector('.pending').inert)
  flipWheel(w,root)
  await wait()
  assert.equal(shown().textContent,'end.md')
  decoded()
  await wait()
  assert.equal(shown().textContent,'end.md')
  assert.equal(stage.children.length,1)
  root().querySelector('.thumb').click()
  await wait()
  assert.equal(shown().scrollTop,82)
})
test('fullscreen wheel, thumbnail and keyboard switch ready files without blending or waiting',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  // Exercise the normal motion path even when the compositor supports blending.
  w.matchMedia=()=>({matches:false})
  w.CSS={supports:()=>true}
  const animated=[]
  w.HTMLElement.prototype.animate=function(){animated.push(this);return {cancel(){}}}
  point(d.querySelector('span'));space()
  await wait()
  const stage=root().getElementById('stage')
  const check=expected=>{
    assert.equal(animated.length,0)
    assert.equal(stage.children.length,1)
    assert.equal(stage.firstElementChild.className,'panel current')
    assert.equal(stage.hasAttribute('aria-busy'),false)
    assert.equal(stage.querySelector('img')?.alt??stage.querySelector('.paper').textContent,expected)
  }
  check('input.txt')
  flipWheel(w,root)
  await wait()
  check('middle.png')
  flipWheel(w,root)
  flipWheel(w,root)
  await wait()
  check('last.txt')
  root().querySelector('.thumb').click()
  await wait()
  check('input.txt')
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',cancelable:true}))
  await wait()
  check('middle.png')
})
test('sidebar reversal before the transition finishes never reuses a live outgoing panel',async t=>{
  const {w,mount,tabHost}=harness(t,filesForSwitching())
  const anim=[]
  w.matchMedia=()=>({matches:false})
  w.CSS={supports:()=>true}
  w.HTMLElement.prototype.animate=()=>{const a={cancel(){}};anim.push(a);return a}
  mount()
  const r=tabHost.shadowRoot,art=r.getElementById('art')
  await wait()
  r.getElementById('stack').click()
  r.querySelector('.item:last-child button').click()
  await wait()
  r.getElementById('swap').click()
  await wait()
  assert.equal(art.children.length,3)
  assert.equal(anim.length,1)
  assert.equal(art.querySelector('.mixing'),null)
  assert.equal(art.querySelector('.current').style.background,'var(--surface)')
  anim[0].onfinish()
  assert.equal(anim.length,2)
  anim[1].onfinish()
  assert.equal(art.querySelector('.current').style.background,'')
  assert.equal(art.children.length,1)
  assert.equal(art.querySelector('.current .paper').textContent,'input.txt')
})

test('native document keeps its own surface and zoom, with file switches routed through DSH',async t=>{
  const {mountNative,calls}=harness(t)
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  assert.ok(r.getElementById('scale').hidden)
  assert.ok(r.getElementById('art').hidden)
  assert.ok(r.querySelector('#work>header').hidden)
  assert.equal(r.getElementById('art').childElementCount,0)
  r.getElementById('stack').click()
  const item=r.querySelectorAll('.item')[2]
  item.querySelector('.add').click()
  item.querySelector('button').click()
  await wait()
  assert.equal(calls.length,2)
  assert.equal(calls[0][0],'dsh-resource://file/session/id//demo/b.png')
  assert.equal(calls[0][1].revealIfOpened,false)
  assert.equal(calls[1][0],calls[0][0])
  assert.equal(calls[1][1].replaceTab,'native-tab')
  assert.equal(tab.querySelector('article').textContent,'native')
})
test('native tabs unrelated to the session do not receive a fan',t=>{
  const {mountNative}=harness(t)
  assert.equal(mountNative('/other/b.png').querySelector('[data-session-switcher]'),null)
})
test('the guide and legacy path tabs are indexes, never a second persistent disk viewer',async t=>{
  const {mount,tabHost,calls}=harness(t)
  mount('2/assistant/message/0')
  const r=tabHost.shadowRoot
  assert.equal(r.getElementById('map').hidden,false)
  assert.equal(r.getElementById('art').childElementCount,0)
  r.querySelectorAll('.item')[1].querySelector('button').click()
  await wait()
  assert.equal(calls[0][0],'dsh-resource://file/session/id//demo/draft%201.html')
  assert.equal(calls[0][1].replaceTab,'plugin-tab')
})
test('an upload without a path never opens a workspace file by guessing its name',async t=>{
  const {point,space,d,root,calls}=harness(t)
  point(d.querySelector('span'));space()
  root().getElementById('openSide').click()
  await wait()
  assert.equal(calls[0][0],'session-preview')
  assert.equal(calls[0][1].params.file,'1/user/message/0')
})
test('file resources keep path separators and encode literal percent, hash, spaces and unicode',async t=>{
  const path='目录/a#1 50%.md'
  const {point,space,d,root,calls}=harness(t,[call(1,'write',path),result(2,1)])
  point(toolLink(d,'write',path));space()
  root().getElementById('openSide').click()
  await wait()
  assert.deepEqual(calls,[['dsh-resource://file/session/id//demo/%E7%9B%AE%E5%BD%95/a%231%2050%25.md']])
})

const capturedRows=()=>[event('turn/start',0,{turn:1}),
  call(1,'read_image','shots/p3.png'),result(2,1,[image('p3')]),
  call(3,'write','good.md'),result(4,3)]
function toolsOf(tab){
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const swap=tab.querySelector('[data-session-swap]').shadowRoot.getElementById('swap')
  r.getElementById('stack').click()
  return {r,swap,pick:i=>r.querySelectorAll('.item')[i].querySelector('button').click()}
}
function failedTab(d,address,tabId='native-tab'){
  const tab=d.createElement('div')
  tab.dataset.sidebarRightTab=tabId
  tab.innerHTML='<section data-textpreview-state="text"><header><span data-textpreview-path></span><button data-tree></button></header><div data-textpreview-content><article data-textpreview-body><div data-textpreview-failed="workspace-file/not-found">文件不存在</div></article></div></section>'
  tab.firstChild.dataset.textpreviewUrl=address
  d.body.append(tab)
  return tab
}
const pngAddress='dsh-resource://file/session/id//demo/shots/p3.png'
test('deleted PNG reuses the native header, file tree and swap history with a verified capture',async t=>{
  const {d,mountNative,workspace,binding,calls}=harness(t,capturedRows())
  workspace.stat=(_,path)=>({ok:!path.endsWith('p3.png')})
  const {pick}=toolsOf(mountNative('/demo/good.md'))
  pick(0);await wait()
  assert.equal(calls[0][0],pngAddress)
  assert.equal(calls[0][1].replaceTab,'native-tab')
  binding.session.readAttachment=()=>({ok:false}) // preflight bytes available
  const tab=failedTab(d,pngAddress)
  await wait()
  const copy=tab.querySelector('[data-session-switcher]').shadowRoot
  assert.equal(copy.querySelector('.current img').alt,'p3.png')
  assert.equal(copy.getElementById('art').inert,false)
  assert.equal(copy.getElementById('scale').hidden,false)
  assert.equal(copy.getElementById('map').hidden,true)
  assert.ok(tab.querySelector('[data-tree]'))
  assert.equal(tab.querySelector('[data-textpreview-failed]').inert,true)
  const seat=tab.querySelector('[data-session-swap]').shadowRoot
  assert.equal(seat.querySelector('span').textContent,'会话副本')
  seat.getElementById('swap').click()
  await wait()
  assert.equal(calls[1][0],'dsh-resource://file/session/id//demo/good.md')
})
test('missing file and expired attachment leave the previous page and picker intact',async t=>{
  const {mountNative,workspace,binding,calls}=harness(t,capturedRows())
  workspace.stat=()=>({ok:false})
  binding.session.readAttachment=()=>({ok:false})
  const {r,swap,pick}=toolsOf(mountNative('/demo/good.md'))
  pick(0);await wait()
  assert.equal(calls.length,0)
  assert.equal(swap.disabled,true)
  assert.equal(r.getElementById('map').hidden,false)
  assert.equal(r.querySelector('.preview-status').hidden,false)
  r.getElementById('back').click()
  assert.equal(r.getElementById('map').hidden,true)
})
test('fullscreen handoff failure keeps current view and follows theme changes',async t=>{
  const {d,point,space,root,workspace,calls}=harness(t)
  workspace.stat=()=>Promise.reject(Error('offline'))
  point(d.querySelector('button'));space()
  const r=root()
  assert.equal(r.host.dataset.mode,'light')
  d.body.setAttribute('data-ds-dark-theme','')
  r.getElementById('openSide').click()
  await wait()
  assert.equal(calls.length,0)
  assert.equal(root(),r)
  assert.equal(r.host.dataset.mode,'dark')
  assert.equal(r.querySelector('.preview-status').hidden,false)
  space()
})
test('native header toggles the last two files and follows DSH even if system theme differs',async t=>{
  const {d,mountNative,workspace,calls}=harness(t)
  d.body.setAttribute('data-ds-dark-theme','')
  const first=toolsOf(mountNative('/demo/draft 1.html'))
  assert.equal(first.swap.disabled,true)
  first.pick(2);await wait()
  const second=toolsOf(mountNative('/demo/b.png'))
  assert.equal(second.r.host.dataset.mode,'dark')
  assert.equal(second.swap.disabled,false)
  assert.match(second.swap.title,/draft 1.html/)
  d.body.removeAttribute('data-ds-dark-theme')
  workspace.stat=()=>({ok:false})
  second.swap.click();await wait()
  assert.equal(calls.length,1)
  assert.equal(second.r.host.dataset.mode,'light')
  assert.equal(second.swap.getRootNode().host.dataset.mode,'light')
  workspace.stat=()=>({ok:true})
  second.swap.click();await wait()
  assert.equal(calls[1][0],'dsh-resource://file/session/id//demo/draft%201.html')
  first.swap.click();await wait()
  assert.equal(calls[2][0],'dsh-resource://file/session/id//demo/b.png')
})
test('late stat result cannot replace a newer selection',async t=>{
  const {mountNative,workspace,calls}=harness(t)
  let resolve
  workspace.stat=()=>new Promise(r=>{resolve=r})
  const {pick}=toolsOf(mountNative('/demo/draft 1.html'))
  pick(2);pick(0);await wait()
  resolve({ok:true});await wait()
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'session-preview')
})
test('an existing failed native tab recovers in place and cleans up on navigation',async t=>{
  const {d,calls}=harness(t,capturedRows())
  const tab=failedTab(d,pngAddress)
  await wait()
  assert.ok(tab.querySelector('[data-session-switcher]').shadowRoot.querySelector('#art .current img'))
  assert.equal(calls.length,0)
  tab.firstChild.dataset.textpreviewUrl='dsh-resource://file/session/id//other/p3.png'
  await wait()
  assert.equal(tab.querySelector('[data-session-recovery]'),null)
  assert.equal(tab.querySelector('[data-session-switcher]'),null)
  assert.equal(tab.querySelector('[data-session-swap]'),null)
  assert.equal(tab.querySelector('[data-textpreview-failed]').style.visibility,'')
})
test('unavailable upload cannot overwrite the current attachment',async t=>{
  const {mount,tabHost,binding}=harness(t,filesForSwitching())
  const read=binding.session.readAttachment
  binding.session.readAttachment=a=>a.name==='last.txt'?{ok:false}:read(a)
  mount()
  const r=tabHost.shadowRoot
  r.getElementById('stack').click()
  r.querySelector('.item:last-child button').click()
  await wait()
  assert.equal(r.getElementById('filename').textContent,'input.txt')
  assert.equal(r.getElementById('swap').disabled,true)
  assert.equal(r.querySelector('.preview-status').hidden,false)
})
test('a newer write with a missing path retains its earlier image capture',async t=>{
  const entries=[...capturedRows(),call(5,'write','shots/p3.png'),result(6,5)]
  const {point,space,d,root,workspace,calls}=harness(t,entries)
  workspace.stat=workspace.readBytes=()=>({ok:false})
  point(toolLink(d,'read_image','shots/p3.png'));space()
  await wait()
  assert.equal(root().querySelector('#stage img')?.src,'blob:preview')
  root().getElementById('openSide').click()
  await wait()
  assert.equal(calls[0][0],pngAddress)
})

// Four cards, pointer over the third. Use the same mouse path as the real fan,
// including a closing animation while the file check is still pending.
function hoverThird(r){
  const grip=r.getElementById('grip')
  const e={pointerId:5,pointerType:'mouse',clientX:378,clientY:460,buttons:0,button:0,preventDefault(){}}
  grip.setPointerCapture=grip.releasePointerCapture=()=>{}
  grip.hasPointerCapture=()=>true
  r.getElementById('quick').onpointerenter(e)
  grip.onpointermove(e)
  return ()=>{grip.onpointerdown(e);grip.onpointerup(e)}
}
function fanFrames(w){
  w.matchMedia=()=>({matches:false})
  let time=w.performance.now(),id=0
  const queue=new Map()
  w.performance.now=()=>time
  w.requestAnimationFrame=fn=>{queue.set(++id,fn);return id}
  w.cancelAnimationFrame=key=>queue.delete(key)
  return n=>{
    while(n-->0){
      time+=16
      const pending=[...queue.values()]
      queue.clear()
      for(const fn of pending)fn(time)
    }
  }
}
test('fast sidebar selection draws the return flight before covering or replacing the tab',async t=>{
  const {mountNative,w,d,calls}=harness(t)
  const frames=fanFrames(w)
  const laneY=()=>parseFloat(r.querySelector('[data-lane="2"]').style.transform.split(',')[1])
  w.Element.prototype.moveBefore??=function(child,before){this.insertBefore(child,before)}
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  const tab=mountNative('/demo/draft 1.html')
  pane.append(tab)
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  r.getElementById('mini').getBoundingClientRect=()=>({left:310,top:510,width:36,height:24})
  const confirm=hoverThird(r)
  frames(30)
  await wait()
  const y=laneY(),image=r.querySelector('.current img')
  assert.ok(image&&y<450)
  confirm()
  await wait()
  assert.equal(calls.length,0,'DSH must not replace the panel before the first closing frame')
  frames(5)
  await wait()
  assert.ok(laneY()>y&&laneY()<522)
  assert.equal(r.querySelector('.current img'),image)
  assert.equal(pane.querySelector('[data-session-handoff]'),null)
  assert.equal(calls.length,0)
  frames(16)
  await wait()
  assert.equal(r.querySelectorAll("#deck canvas").length,0)
  assert.equal(calls.length,1)
  assert.equal(pane.querySelector('[data-session-handoff]').shadowRoot.querySelector('img'),image)
  w.dispatchEvent(new w.Event('resize'))
})
test('reopening a folding fan prevents the outgoing request from replacing the new preview',async t=>{
  const {mountNative,w,calls}=harness(t)
  const frames=fanFrames(w)
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const first=hoverThird(r)
  frames(30)
  await wait()
  first()
  frames(4)
  await wait()
  const second=hoverThird(r)
  frames(30)
  await wait()
  assert.equal(calls.length,0)
  second()
  frames(22)
  await wait()
  assert.equal(calls.length,1)
})
test('opening a new tab from a spread fan also waits for the cards to return',async t=>{
  const {mountNative,w,calls}=harness(t)
  const frames=fanFrames(w)
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  frames(30)
  await wait()
  r.getElementById('work').onkeydown({key:'Enter',metaKey:true,target:r.getElementById('work'),preventDefault(){},stopPropagation(){}})
  frames(4)
  await wait()
  assert.equal(calls.length,0)
  frames(18)
  await wait()
  assert.equal(calls.length,1)
  assert.equal(calls[0][1].revealIfOpened,false)
})
test('clicking the hovered thumbnail never reveals the previous file while checking its path',async t=>{
  const {mountNative,workspace,w,calls}=harness(t)
  w.matchMedia=()=>({matches:false})
  let finish
  workspace.stat=()=>new Promise(resolve=>{finish=resolve})
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(r)
  await wait()
  const art=r.getElementById('art'),image=art.querySelector('.current img')
  assert.ok(image)
  const changes=[]
  const observer=new w.MutationObserver(records=>changes.push(...records))
  observer.observe(art,{attributes:true,attributeFilter:['hidden']})
  confirm()
  await wait();await wait()
  assert.equal(art.hidden,false)
  assert.equal(changes.length,0)
  assert.equal(art.querySelector('.current img'),image)
  assert.equal(calls.length,0)
  finish({ok:false})
  await wait()
  assert.equal(art.hidden,true)
  assert.equal(r.querySelector('.preview-status').hidden,false)
  assert.equal(calls.length,0)
  observer.disconnect()
})
test('handoff holds the decoded thumbnail preview through DSH tab replacement until native pixels are visible',async t=>{
  const {mountNative,w,d,calls}=harness(t)
  w.Element.prototype.moveBefore??=function(child,before){this.insertBefore(child,before)}
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  const tab=mountNative('/demo/draft 1.html')
  pane.append(tab)
  let visible=tab
  d.elementFromPoint=()=>visible
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(r)
  await wait()
  const image=r.querySelector('.current img')
  assert.ok(image)
  confirm();await wait()
  assert.equal(calls[0][0],'dsh-resource://file/session/id//demo/b.png')
  const cover=pane.querySelector('[data-session-handoff]')
  assert.equal(cover.shadowRoot.querySelector('img'),image)
  tab.querySelector('header').dispatchEvent(new w.FocusEvent('blur',{bubbles:false}))
  tab.dispatchEvent(new w.WheelEvent('wheel',{bubbles:true}))
  assert.ok(cover.isConnected)
  d.body.setAttribute('data-ds-dark-theme','')
  await wait()
  assert.equal(cover.dataset.mode,'dark')
  const next=mountNative('/demo/b.png')
  pane.replaceChild(next,tab)
  visible=next
  cover.getBoundingClientRect=()=>({left:150,top:95,width:76,height:60})
  d.elementFromPoint=(x,y)=>x===188&&y===125?visible:null
  next.firstChild.dataset.textpreviewUrl=calls[0][0]
  const body=next.querySelector('article')
  body.dataset.textpreviewBody=''
  body.innerHTML='<div data-document-loading></div>'
  await wait()
  assert.ok(cover.isConnected)
  body.innerHTML='<div data-image-preview><div data-document-zoom-surface hidden><img></div></div>'
  await wait()
  assert.ok(cover.isConnected)
  const img=body.querySelector('img')
  let decoded
  Object.defineProperties(img,{complete:{value:true},naturalWidth:{value:180}})
  img.decode=()=>new Promise(r=>{decoded=r})
  body.querySelector('[hidden]').hidden=false
  await wait();await wait()
  assert.ok(cover.isConnected)
  decoded()
  await wait();await wait();await wait()
  assert.equal(cover.isConnected,false)
})
test('image handoff survives a delayed fit and an image URL change without moveBefore',async t=>{
  const {mountNative,w,d,calls}=harness(t)
  w.Element.prototype.moveBefore=undefined
  const step=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  const tab=mountNative('/demo/draft 1.html')
  pane.append(tab)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(root)
  step(30);await wait()
  const image=root.querySelector('.current img')
  confirm();step(30);await wait()
  const cover=pane.querySelector('[data-session-handoff]')
  assert.ok(cover)
  assert.equal(cover.shadowRoot.querySelector('img'),image)
  const next=mountNative('/demo/b.png')
  pane.replaceChild(next,tab)
  d.elementFromPoint=()=>next
  next.firstChild.dataset.textpreviewUrl=calls[0][0]
  const body=next.querySelector('article')
  body.dataset.textpreviewBody=''
  body.innerHTML='<div data-image-preview><div data-document-zoom-surface><img src="blob:first"></div></div>'
  const img=body.querySelector('img')
  Object.defineProperties(img,{complete:{value:true},naturalWidth:{value:180}})
  let width=180,decode
  img.getBoundingClientRect=()=>({left:20,top:20,width,height:100})
  img.decode=()=>new Promise(resolve=>{decode=resolve})
  step(1);decode();await wait();step(1)
  width=140
  step(1)
  assert.ok(cover.isConnected)
  img.src='blob:final'
  step(3)
  assert.ok(cover.isConnected)
  decode();await wait();step(1)
  assert.ok(cover.isConnected)
  step(1)
  assert.equal(cover.isConnected,false)
})
test('visible photo survives source disposal and native reflow without moving or reloading it',async t=>{
  const {mountNative,w,d,calls,cleanup}=harness(t)
  w.Element.prototype.moveBefore=undefined
  const step=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  const tab=mountNative('/demo/draft 1.html')
  pane.append(tab)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(root)
  step(30);await wait()
  const image=root.querySelector('.current img')
  Object.defineProperties(image,{complete:{value:true},naturalWidth:{value:3000},naturalHeight:{value:2000}})
  image.getBoundingClientRect=()=>({left:8,top:10,width:60,height:40})
  const paints=[]
  const get=w.HTMLCanvasElement.prototype.getContext
  w.HTMLCanvasElement.prototype.getContext=function(...args){
    if(!this.hasAttribute('data-frozen-photo'))return get.apply(this,args)
    return {drawImage:(...args)=>paints.push(args)}
  }
  confirm();step(30);await wait()
  const cover=pane.querySelector('[data-session-handoff]')
  assert.ok(cover)
  const bitmap=cover.shadowRoot.querySelector('[data-frozen-photo]')
  assert.ok(bitmap)
  assert.equal(paints.length,1)
  assert.equal(paints[0][0],image)
  assert.equal(image.getRootNode(),root)
  assert.equal(bitmap.style.left,'8px')
  assert.equal(bitmap.style.top,'10px')
  assert.equal(bitmap.style.width,'60px')
  assert.equal(bitmap.style.height,'40px')
  image.removeAttribute('src')
  cleanup.pop()()
  assert.equal(image.isConnected,false)
  assert.ok(bitmap.isConnected)
  const next=mountNative('/demo/b.png')
  pane.replaceChild(next,tab)
  d.elementFromPoint=()=>next
  next.firstChild.dataset.textpreviewUrl=calls[0][0]
  const body=next.querySelector('article')
  body.dataset.textpreviewBody=''
  body.innerHTML='<div data-image-preview><div data-document-zoom-surface><img src="blob:first"></div></div>'
  const img=body.querySelector('img')
  Object.defineProperties(img,{complete:{value:true},naturalWidth:{value:180}})
  let width=180,decode
  img.getBoundingClientRect=()=>({left:20,top:20,width,height:100})
  img.decode=()=>new Promise(resolve=>{decode=resolve})
  step(1);decode();await wait();step(1)
  width=140
  step(1)
  assert.ok(cover.isConnected)
  img.src='blob:final'
  step(3)
  assert.ok(cover.isConnected)
  decode();await wait();step(1)
  assert.ok(cover.isConnected)
  step(1)
  assert.equal(cover.isConnected,false)
  assert.equal(paints.length,1)
})
test('attachment confirmation retains the same rendered node without replaying a transition',async t=>{
  const {mount,tabHost}=harness(t,filesForSwitching())
  mount()
  const r=tabHost.shadowRoot
  const confirm=hoverThird(r)
  await wait()
  const panel=r.querySelector('#art .current')
  assert.equal(r.getElementById('filename').textContent,'end.md')
  confirm();await wait()
  assert.equal(r.querySelector('#art .current'),panel)
  assert.equal(r.getElementById('filename').textContent,'end.md')
  assert.equal(r.getElementById('swap').disabled,false)
})
test('a newer fan click wins over a delayed file check without reviving its preview',async t=>{
  const {mountNative,workspace,calls}=harness(t)
  let finish
  workspace.stat=()=>new Promise(resolve=>{finish=resolve})
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const first=hoverThird(r)
  await wait()
  first()
  const grip=r.getElementById('grip')
  const e={pointerId:6,pointerType:'mouse',clientX:228,clientY:460,buttons:0,button:0,preventDefault(){}}
  r.getElementById('quick').onpointerenter(e)
  grip.onpointermove(e)
  grip.onpointerdown(e)
  grip.onpointerup(e)
  finish({ok:true})
  await wait()
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'session-preview')
  assert.equal(calls[0][1].params.file,'1/user/message/0')
  assert.equal(r.querySelector('.preview-status').hidden,true)
})
test('light native sidebar fades only the incoming surface, confirmation waits for its last frame',async t=>{
  const {mountNative,w,calls}=harness(t)
  const anim=[]
  const step=fanFrames(w)
  w.CSS={supports:()=>true}
  w.HTMLElement.prototype.animate=function(frames,opts){
    const a={frames,node:this,duration:opts.duration,updatePlaybackRate(rate){this.sped=rate},cancel(){this.cancelled=true}}
    anim.push(a)
    return a
  }
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const art=r.getElementById('art')
  const confirm=hoverThird(r)
  step(30)
  await wait()
  const grip=r.getElementById('grip')
  grip.onpointermove({clientX:228,clientY:460,pointerType:'mouse'})
  await wait()
  assert.equal(anim.length,1)
  assert.equal(art.querySelector('.mixing'),null)
  assert.ok(art.querySelector('.leaving.native-image img'))
  assert.equal(art.querySelector('.current'),anim[0].node)
  assert.equal(anim[0].node.style.background,'var(--surface)')
  assert.equal(anim[0].frames[0].opacity,0)
  assert.equal(anim[0].frames[1].opacity,1)
  // The previously displayed PNG is selected again while the text is fading in.
  confirm()
  step(24)
  await wait()
  assert.equal(calls.length,0)
  assert.ok(!anim[0].cancelled)
  assert.equal(anim[0].duration,112)
  assert.ok(anim[0].sped>1)
  anim[0].onfinish()
  assert.equal(anim.length,2)
  assert.ok(anim[1].duration<anim[0].duration)
  assert.ok(art.querySelector('.current img'))
  assert.equal(art.querySelector('.mixing'),null)
  await wait()
  assert.equal(calls.length,0)
  anim[1].onfinish()
  await wait()
  assert.equal(calls.length,1)
  assert.equal(calls[0][0],'dsh-resource://file/session/id//demo/b.png')
})

test('fullscreen thumbnails stay shadowless through live DSH theme switches',async t=>{
  const {d,point,space,root}=harness(t,filesForSwitching())
  point(d.querySelector('span'));space()
  const r=root()
  const current=()=>r.querySelector('.thumb[aria-current] .mini')
  const selected=current()
  assert.ok(selected)
  assert.match(r.textContent,/\.mini\s*\{[^}]*box-shadow:\s*none/)
  for(const dark of [true,false,true,false]){
    d.body.toggleAttribute('data-ds-dark-theme',dark)
    await wait()
    assert.equal(r.host.dataset.mode,dark?'dark':'light')
    assert.equal(current(),selected)
    assert.equal(selected.style.getPropertyValue('--shadow'),'')
  }
})
test('sidebar preview fits a tall image by height with 12px insets',async t=>{
  const {mountNative,w}=harness(t)
  Object.defineProperties(w.HTMLImageElement.prototype,{
    naturalWidth:{get:()=>1200,configurable:true},naturalHeight:{get:()=>3000,configurable:true}
  })
  const tab=mountNative('/demo/draft 1.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  await wait()
  const im=r.querySelector('#art .current.native-image img')
  assert.ok(im)
  assert.equal(parseFloat(im.style.getPropertyValue('--size')),230.4)
})

test('a quick confirmation can use the same pending image once it decodes',async t=>{
  const {mountNative,w,d,calls}=harness(t)
  let finish
  w.HTMLImageElement.prototype.decode=function(){
    if(this.classList.contains('hero'))return new Promise(done=>{finish=done})
    return Promise.resolve()
  }
  w.Element.prototype.moveBefore??=function(child,before){this.insertBefore(child,before)}
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  const tab=mountNative('/demo/draft 1.html')
  pane.append(tab)
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(r)
  await wait()
  const image=r.querySelector('#art .pending img')
  assert.ok(image)
  confirm()
  await wait()
  assert.equal(calls.length,0)
  finish()
  await wait()
  assert.equal(calls.length,1)
  assert.equal(pane.querySelector('[data-session-handoff]').shadowRoot.querySelector('img'),image)
  w.dispatchEvent(new w.Event('resize'))
  assert.equal(pane.querySelector('[data-session-handoff]'),null)
})

test('fullscreen fits a centred 1280px HTML sheet and restores natural size on resize',async t=>{
  const {d,point,space,root,w}=harness(t)
  point(d.querySelector('button[title]'));space()
  await wait()
  const frame=root().querySelector('iframe')
  // Execute just the compiled bootstrap in a separate document, never the fixture script.
  const boot=frame.srcdoc.match(/<script>([\s\S]*?)<\/script>/)[1]
  const inner=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'})
  t.after(()=>inner.window.close())
  const win=inner.window,doc=win.document
  const sheet=doc.createElement('section')
  doc.body.append(sheet)
  let width=1085
  const html=doc.documentElement
  const zoom=()=>Number(html.style.getPropertyValue('zoom'))||1
  Object.defineProperties(html,{
    clientWidth:{get:()=>width},
    scrollWidth:{get:()=>Math.max(width,Math.floor((width+1280*zoom())/2))},
    scrollHeight:{get:()=>Math.round(4000*zoom())}
  })
  sheet.getBoundingClientRect=()=>({left:(width-1280*zoom())/2})
  win.eval(boot)
  doc.dispatchEvent(new win.Event('DOMContentLoaded'))
  const resize=()=>win.dispatchEvent(new win.Event('resize'))
  assert.equal(zoom(),1085/1280)
  assert.equal(sheet.getBoundingClientRect().left,0)
  width=640;resize()
  assert.equal(zoom(),.5)
  width=1500;resize()
  assert.equal(zoom(),1)
  win.dispatchEvent(new win.Event('pagehide'))
  width=640;resize()
  assert.equal(zoom(),1)
  space()
  assert.equal(frame.isConnected,false)
})
function sidebarSourceEntries(name){
  return ['first.txt','draft.html',name,'last.txt'].map((name,i)=>
    event('user/message',i+1,{content:[{type:'file',path:'/demo/'+name}]}))
}
test('sidebar Markdown is formatted before display and follows the native surface in both themes',async t=>{
  const entries=sidebarSourceEntries('README.MD')
  entries[3].event.data.content[0].path='/demo/other.markdown'
  const {mountNative,workspace,w,d,calls}=harness(t,entries)
  const frames=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const reads=[]
  const bytes=new TextEncoder().encode([
    '---','title: 示例','---','# 测试','','**重点** 与 `code`','','> 引用','','- 清单','','| A | B |','|---|---|','| 1 | 2 |',
    '','```js','const value = 12','```','','<script>throw 123</script>','',
    '[链接](https://example.org) ![配图](https://example.org/img.png)','','正文\n\n'.repeat(50000)
  ].join('\n'))
  workspace.readBytes=(_,path,opts)=>{
    reads.push([path,opts.range?.length])
    return {ok:true,value:{data:bytes.subarray(0,opts.range?.length)}}
  }
  const tab=mountNative('/demo/draft.html')
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  const move=clientX=>r.getElementById('grip').onpointermove({clientX,clientY:460,pointerType:'mouse'})
  move(456);move(378)
  frames(1)
  await wait()
  const md=r.querySelector('#art .current .paper.markdown')
  assert.ok(md)
  for(const selector of ['.frontmatter','h1','strong','p code','blockquote','li','table td','pre code .hljs-keyword','.image-alt','.link']){
    assert.ok(md.querySelector(selector),selector)
  }
  assert.equal(md.querySelector('script,img,iframe,[href],[src]'),null)
  assert.match(md.textContent,/<script>throw 123/)
  assert.ok(md.children.length<150)
  assert.deepEqual(reads,[['/demo/README.MD',16384]])
  assert.equal(calls.length,0)
  const styles=Array.from(r.querySelectorAll('style'),s=>s.textContent).join('')
  assert.match(styles,/#art\s+\.paper\.markdown\s*\{\s*background:\s*var\(--surface\)/)
  assert.equal(r.host.dataset.mode,'light')
  d.body.toggleAttribute('data-ds-dark-theme',true)
  await wait()
  assert.equal(r.host.dataset.mode,'dark')
  assert.equal(r.querySelector('#art .current .paper'),md)
})
test('long Markdown attachment opens beyond the hovered excerpt and accepts a MIME charset',async t=>{
  const entries=filesForSwitching()
  Object.assign(entries[2].event.data.content[0].attachment,{name:'notes',mediaType:'text/markdown; charset=utf-8'})
  const {mount,tabHost,binding}=harness(t,entries)
  const text='# 开头\n\n'+'很长的正文。'.repeat(1200)+'\n\n## 结束'
  binding.session.readAttachment=()=>({ok:true,value:{data:new TextEncoder().encode(text)}})
  mount()
  await wait()
  const r=tabHost.shadowRoot
  const confirm=hoverThird(r)
  await wait();await wait()
  assert.equal(r.querySelector('.current .markdown h1')?.textContent,'开头')
  assert.equal(r.querySelector('.current h2'),null)
  confirm()
  await wait()
  assert.equal(r.querySelector('.current .markdown h2')?.textContent,'结束')
})
test('plain sidebar text stays literal',async t=>{
  const {mountNative,workspace}=harness(t,sidebarSourceEntries('file.txt'))
  workspace.readBytes=()=>({ok:true,value:{data:new TextEncoder().encode('# 标题')}})
  const r=mountNative('/demo/draft.html').querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  await wait()
  assert.equal(r.querySelector('.current .paper p').textContent,'# 标题')
  assert.equal(r.querySelector('.current .markdown'),null)
})
test('hovering a sidebar card highlights source safely without the native component',async t=>{
  const {mountNative,workspace,calls}=harness(t,sidebarSourceEntries('shot.mjs'))
  const source='const value = "<img src=x>"\n// 验证'
  workspace.readBytes=()=>({ok:true,value:{data:new TextEncoder().encode(source)}})
  const tab=mountNative('/demo/draft.html')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(root)
  await wait()
  await wait()
  const code=root.querySelector('#art .current .paper.code pre code')
  assert.equal(code.textContent,source)
  assert.ok(code.querySelector('.hljs-keyword'))
  assert.equal(code.querySelector('img'),null)
  assert.equal(calls.length,0)
})
test('fast code hover uses a single bounded read, already colored, and reuses the painted panel',async t=>{
  const entries=['first.ts','draft.html','shot.mjs','last.py'].map((name,i)=>
    event('user/message',i+1,{content:[{type:'file',path:'/demo/'+name}]}))
  const {mountNative,workspace,calls,w}=harness(t,entries)
  const frames=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const reads=[]
  workspace.readBytes=(_,path,opts)=>{
    reads.push([path,opts.range.length])
    const data=new TextEncoder().encode('const title = "hello"\n'.repeat(15000))
    return {ok:true,value:{data:data.slice(0,opts.range.length)}}
  }
  const tab=mountNative('/demo/draft.html')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const shown=[]
  const observer=new w.MutationObserver(()=>{
    const code=root.querySelector('#art .current pre code')
    if(code)shown.push(!!code.querySelector('.hljs-keyword'))
  })
  observer.observe(root.getElementById('art'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']})
  hoverThird(root)
  const move=clientX=>root.getElementById('grip').onpointermove({clientX,clientY:460,pointerType:'mouse'})
  move(456);move(228);move(378)
  frames(1)
  await wait()
  const initial=root.querySelector('.current pre code')
  assert.ok(initial.querySelectorAll('.line').length<64)
  assert.equal(reads.length,1)
  assert.deepEqual(reads[0],['/demo/shot.mjs',16384])
  move(228);frames(1)
  await wait()
  move(378);frames(1)
  await wait()
  assert.ok(shown.length&&shown.every(Boolean))
  observer.disconnect()
  assert.equal(initial,root.querySelector('.current pre code'))
  assert.equal(reads.length,2)
  assert.equal(calls.length,0)
})
test('a discarded code read cannot repaint over a newer hover',async t=>{
  const {mountNative,workspace,w}=harness(t,sidebarSourceEntries('shot.mjs'))
  const frames=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  let finish,stale
  workspace.readBytes=(_,path,options,signal)=>{
    if(path.endsWith('.mjs')){
      stale=signal
      return new Promise(resolve=>{finish=resolve})
    }
    return {ok:true,value:{data:new TextEncoder().encode('updated')}}
  }
  const tab=mountNative('/demo/draft.html')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(root)
  frames(1)
  root.getElementById('grip').onpointermove({clientX:228,clientY:460,pointerType:'mouse'})
  assert.equal(stale.aborted,true)
  finish({ok:true,value:{data:new TextEncoder().encode('const stale = true')}})
  await wait()
  assert.equal(root.querySelector('.current .paper').textContent,'updated')
  assert.equal(root.querySelector('[data-quick-source]'),null)
})
test('hover keeps DSH language, wrap and multi-line colors without mounting a React root',async t=>{
  let roots=0
  const {mountNative,workspace}=harness(t,sidebarSourceEntries('sample.kt'),{
    '@deepseek-ai/dsh-client-ui-primitives/client':{CodeBlock(){},languageForPath:()=> 'kotlin'},
    'react-dom/client':{createRoot(){roots++}}
  })
  const text='/* first\nsecond */\nfun main() { println("你好") }'
  workspace.readBytes=()=>({ok:true,value:{data:new TextEncoder().encode(text)}})
  const tab=mountNative('/demo/draft.html')
  tab.querySelector('article').outerHTML='<article data-textpreview-body><div data-code-preview data-wrap="false"></div></article>'
  const r=tab.querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  await wait();await wait()
  const src=r.querySelector('.paper[data-quick-source=false]')
  assert.equal(src.querySelector('.source-label').textContent,'kotlin')
  assert.equal(src.querySelector('code').textContent,text)
  assert.equal(src.querySelectorAll('.line .hljs-comment').length,2)
  assert.equal(roots,0)
})
test('a hover never truncates the complete code attachment selected in a plugin tab',async t=>{
  const entries=filesForSwitching()
  entries[2].event.data.content[0].attachment.name='script.js'
  const {mount,tabHost,binding}=harness(t,entries)
  const source='const x = 1\n'.repeat(100)+'// END'
  binding.session.readAttachment=()=>({ok:true,value:{data:new TextEncoder().encode(source)}})
  mount()
  await wait()
  const r=tabHost.shadowRoot
  const confirm=hoverThird(r)
  await wait();await wait()
  assert.ok(!r.querySelector('.current pre code').textContent.includes('END'))
  confirm()
  await wait()
  assert.equal(r.querySelector('.current pre code').textContent,source)
})
test('native-only grammar retains numbered CodeBlock, host wrap and disposal',async t=>{
  const props=[],disposed=[]
  function CodeBlock(){}
  const {mountNative,workspace,calls}=harness(t,sidebarSourceEntries('sample.hs'),{
    '@deepseek-ai/dsh-client-ui-primitives/client':{CodeBlock,languageForPath:name=>name==='sample.hs'?'haskell':undefined},
    'react-dom/client':{createRoot:target=>({
      render(element){
        assert.equal(element.type,CodeBlock)
        props.push(element.values)
        target.textContent=element.values.code
        element.values.contentRef(target)
      },
      unmount:()=>disposed.push(target)
    })}
  })
  const text='main = putStrLn "hello"'
  workspace.readBytes=()=>({ok:true,value:{data:new TextEncoder().encode(text)}})
  const tab=mountNative('/demo/draft.html')
  tab.querySelector('article').outerHTML='<article data-textpreview-body><div data-code-preview data-wrap="false"></div></article>'
  const host=tab.querySelector('[data-session-switcher]'),root=host.shadowRoot
  hoverThird(root)
  await wait()
  await wait()
  const slot=root.querySelector('#art .current .paper.code slot')
  assert.equal(slot.assignedElements()[0].querySelector('div').textContent,text)
  assert.equal(props[0].lang,'haskell')
  assert.equal(props[0].wrap,false)
  assert.equal(props[0].lineNumbers,true)
  root.getElementById('grip').onpointermove({clientX:228,clientY:460,pointerType:'mouse'})
  await wait()
  assert.equal(disposed.length,1)
  assert.equal(host.querySelector('[data-session-code]'),null)
  assert.equal(calls.length,0)
})
test('temporary sidebar HTML previews enable the fit observer without enabling scripts',async t=>{
  const entries=filesForSwitching()
  entries[0].event.data.content[0].attachment.name='input.html'
  const {mount,tabHost,binding}=harness(t,entries)
  binding.session.readAttachment=()=>({ok:true,value:{data:new TextEncoder().encode('<script>alert(1)</script><p>ok</p>')}})
  mount()
  await wait()
  const frame=tabHost.shadowRoot.querySelector('iframe')
  assert.doesNotMatch(frame.srcdoc,/alert\(/)
  assert.ok(frame)
  assert.equal(frame.getAttribute('sandbox'),'allow-same-origin')
  assert.match(frame.srcdoc,/default-src 'none'/)
})

function showText(t,name,text){
  const entries=filesForSwitching()
  entries[0].event.data.content[0].attachment.name=name
  const h=harness(t,entries)
  h.binding.session.readAttachment=()=>({ok:true,value:{data:new TextEncoder().encode(text)}})
  h.d.querySelector('span').title=name
  h.d.querySelector('span').textContent=name
  h.point(h.d.querySelector('span'));h.space()
  return h
}
test('fullscreen Markdown renders structure and fenced code without loading active or external content',async t=>{
  const {d,root}=showText(t,'notes.md',[
    '# 测试','','**重点** 与 `code`','','> 引用','','- 清单','','| a | b |','|---|---|','| 1 | 2 |',
    '','```js','const value = 12','```','','<script>throw 123</script>','',
    '[链接](https://example.org) ![配图](https://example.org/img.png)'
  ].join('\n'))
  await wait()
  const r=root(),md=r.querySelector('.paper.markdown')
  for(const selector of ['h1','strong','p code','blockquote','li','table td','pre code .hljs-keyword','.image-alt','.link']){
    assert.ok(md.querySelector(selector),selector)
  }
  assert.equal(md.querySelector('script,img,iframe,[href],[src]'),null)
  assert.match(md.textContent,/<script>throw 123/)
  d.body.toggleAttribute('data-ds-dark-theme',true)
  await wait()
  assert.equal(r.host.dataset.mode,'dark')
  assert.equal(r.querySelector('.paper'),md)
})
for(const name of ['preview.mjs','app.tsx','server.py','main.rs','settings.json','style.css']){
  test('fullscreen preserves and highlights '+name,async t=>{
    const text=name.endsWith('.py')?'def test():\n    return 42':name.endsWith('.rs')?'fn main() { let a = 42; }':
      name.endsWith('json')?'{"key":true}':name.endsWith('css')?'body { color: red; }':'const a = "<img src=x>"\n  // <script>'
    const {root}=showText(t,name,text)
    await wait()
    const code=root().querySelector('.paper.code pre code')
    assert.equal(code.textContent,text)
    assert.ok(code.querySelector('span'))
    assert.equal(code.querySelector('script,img'),null)
  })
}
test('native sidebar keeps the same HTML frame and restores original styles as the pane grows',async t=>{
  const {d,w,mountNative}=harness(t)
  const tab=mountNative('/demo/draft 1.html')
  const body=tab.querySelector('article')
  body.dataset.textpreviewBody=''
  const live=d.createElement('iframe')
  live.dataset.htmlPreview=''
  live.setAttribute('sandbox','')
  live.srcdoc='<div style="width:1200px">Hello</div>'
  body.replaceChildren(live)
  await Promise.resolve()
  const probe=body.querySelector('iframe[aria-hidden]')
  assert.ok(probe)
  const doc=d.implementation.createHTMLDocument(),html=doc.documentElement
  let width=680,resize
  w.ResizeObserver=class{constructor(cb){resize=cb}observe(){}disconnect(){}}
  Object.defineProperty(probe,'contentDocument',{value:doc})
  Object.defineProperty(probe,'clientWidth',{get:()=>width})
  Object.defineProperties(html,{clientWidth:{get:()=>width},scrollWidth:{get:()=>Math.max(width,1200*Number(html.style.getPropertyValue('zoom')||1))}})
  probe.dispatchEvent(new w.Event('load'))
  assert.equal(live.style.width,'1200px')
  assert.match(live.style.transform,/scale\(0.56/)
  assert.equal(body.querySelector('[data-html-preview]'),live)
  assert.equal(live.getAttribute('sandbox'),'')
  assert.equal(live.srcdoc,'<div style="width:1200px">Hello</div>')
  assert.equal(live.hasAttribute('data-session-fitting'),false)
  width=1350;resize()
  assert.equal(live.style.width,'')
  assert.equal(live.style.transform,'')
  assert.equal(body.style.overflow,'')
  live.remove()
  await wait()
  assert.ok(!probe.isConnected)
})

test('fullscreen HTML preserves scripts past 2 MiB and discards the document on switch or close',async t=>{
  const html='<!DOCTYPE html><canvas></canvas><script>/*'+'x'.repeat(2*1024*1024)+'*/window.ready=true</script>'
  const {w,root,space}=showText(t,'model.html',html)
  await wait()
  const r=root(),frame=r.querySelector('iframe')
  assert.equal(frame.getAttribute('sandbox'),'allow-scripts')
  assert.ok(frame.srcdoc.endsWith(html))
  assert.ok(frame.srcdoc.indexOf('Content-Security-Policy')<frame.srcdoc.indexOf('<script>'))
  assert.ok(frame.srcdoc.includes("frame-src 'none'"))
  assert.ok(frame.srcdoc.includes('connect-src data: blob:;'))
  frame.dispatchEvent(new w.Event('load'))
  assert.ok(r.querySelector('.current iframe'))
  r.querySelectorAll('.thumb')[2].click()
  await wait()
  assert.equal(frame.isConnected,false)
  assert.equal(frame.hasAttribute('srcdoc'),false)
  assert.ok(r.querySelector('.current .paper'))
  r.querySelector('.thumb').click()
  await wait()
  const reopened=r.querySelector('iframe')
  assert.notEqual(frame,reopened)
  assert.ok(reopened.srcdoc.endsWith(html))
  space()
  assert.equal(reopened.hasAttribute('srcdoc'),false)
  assert.equal(reopened.isConnected,false)
})
test('an abandoned HTML read cannot start a script after switching away',async t=>{
  const entries=filesForSwitching()
  entries[2].event.data.content[0].attachment.name='late.html'
  const {d,point,space,root,binding}=harness(t,entries)
  point(d.querySelector('span'));space()
  await wait()
  let resolve
  binding.session.readAttachment=()=>new Promise(done=>{resolve=done})
  const rail=root().querySelectorAll('.thumb')
  rail[2].click()
  rail[0].click()
  resolve({ok:true,value:{data:new TextEncoder().encode('<script>window.ready=true</script>')}})
  await wait()
  assert.equal(root().querySelector('iframe'),null)
  assert.equal(root().querySelector('.current .paper').textContent,'input.txt')
})

test('fullscreen keeps glass behind the scrolling document during navigation and theme changes',async t=>{
  const {d,w,root,point,space}=harness(t,filesForSwitching())
  point(d.querySelector('span'));space()
  await wait()
  const r=root(),dialog=r.querySelector('dialog'),stage=r.getElementById('stage')
  const css=[...r.querySelectorAll('style')].map(el=>el.textContent).join('\n')
  assert.match(css,/dialog::backdrop\s*\{[^}]*background:color-mix\([^}]*--preview-bg[^}]*transparent\)[^}]*backdrop-filter:blur\(\d+px\)/)
  assert.match(css,/dialog::backdrop\s*\{[^}]*opacity:inherit/)
  assert.match(css,/prefers-reduced-transparency:reduce[^{]*\{\s*dialog::backdrop\s*\{[^}]*backdrop-filter:none/)
  assert.doesNotMatch(css,/dialog\s*\{[^}]*backdrop-filter:/)
  assert.doesNotMatch(css,/dialog\s*\{[^}]*animation:/)
  assert.doesNotMatch(css,/#viewer\s*\{[^}]*(?:backdrop-filter|background:)/)
  for(const mode of ['dark','light']){
    d.body.toggleAttribute('data-ds-dark-theme',mode==='dark')
    flipWheel(w,root,1)
    flipWheel(w,root,-1)
    assert.ok(stage.querySelector('.current'))
    await wait()
    assert.equal(r.host.dataset.mode,mode)
    assert.match(css,new RegExp('data-mode='+mode+'[^}]*--preview-bg:#[0-9a-f]{6}[;}]','i'))
    assert.equal(r.querySelector('dialog'),dialog)
    assert.equal(dialog.open,true)
    assert.equal(stage.querySelectorAll('.current').length,1)
  }
})

test('fullscreen origin moves the final document only once and reverses on early Space',async t=>{
  const {w,d,point,space,root}=harness(t)
  w.matchMedia=()=>({matches:false})
  const animations=[]
  w.HTMLElement.prototype.animate=function(frames,opts){
    const animation={target:this,frames,opts,reverse(){this.reversed=true},cancel(){this.cancelled=true}}
    animations.push(animation)
    return animation
  }
  const link=d.querySelector('span')
  link.getBoundingClientRect=()=>({left:180,top:250,right:270,bottom:272,width:90,height:22})
  point(link);space();await wait()
  const driver=animations[0]
  assert.equal(driver.target,root().querySelector('.paper'))
  assert.match(driver.frames[0].transform,/translate3d\(187px,231px,0\)/)
  assert.equal(driver.opts.duration,240)
  space()
  assert.ok(animations.every(a=>a.reversed))
  driver.onfinish()
  assert.equal(root(),null)
})
test('an early file switch cancels origin motion and never flies back to another file',async t=>{
  const {w,d,point,space,root}=harness(t,filesForSwitching())
  w.matchMedia=()=>({matches:false})
  const animations=[]
  w.HTMLElement.prototype.animate=function(frames,opts){
    const a={target:this,opts,cancel(){this.cancelled=true}}
    animations.push(a);return a
  }
  const link=d.querySelector('span')
  link.getBoundingClientRect=()=>({left:32,top:40,width:52,height:17,bottom:57,right:84})
  point(link);space();await wait()
  const before=animations.length
  root().querySelectorAll('.thumb')[3].click()
  await wait()
  assert.ok(before>0&&animations.every(a=>a.cancelled))
  assert.equal(before,animations.length)
  space()
  assert.equal(animations.at(-1).target.nodeName,'DIALOG')
  animations.at(-1).onfinish()
  assert.equal(root(),null)
})
test('model preview releases its GPU context on switch and the following document scrolls independently',async t=>{
  const {w,d,point,space,root,binding}=harness(t,[
    event('user/message',1,{content:[{type:'file',attachment:file},{type:'file',attachment:{name:'mesh.obj',attachmentId:'obj'}}]})])
  const glCalls=[]
  const gl={getExtension:()=>({loseContext(){glCalls.push('lose')}}),getProgramParameter:()=>true,NO_ERROR:0,getError:()=>0,
    drawArrays:(_,first,count)=>glCalls.push(count)}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy(gl,{get:(o,k)=>o[k]??(()=>{})})
  binding.session.readAttachment=a=>({ok:true,value:{data:new TextEncoder().encode(a.name==='mesh.obj'?'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3':'document')}})
  point(d.querySelector('span'));space();await wait()
  root().querySelectorAll('.thumb')[1].click();await wait()
  const canvas=root().querySelector('.current canvas')
  assert.ok(canvas)
  assert.equal(canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:-40,bubbles:true,cancelable:true})),false)
  assert.equal(glCalls[0],3)
  root().querySelector('.thumb').click();await wait()
  assert.equal(glCalls.at(-1),'lose')
  assert.equal(root().querySelector('.current .paper').textContent,'document')
  assert.doesNotMatch(root().getElementById('exitTip').textContent,/旋转/)
})
test('DSH keyed model renderer reads once on direct open, consumes zoom and frees WebGL on hide',async t=>{
  const {w,definitions,slots,cleanup,tabHost,workspace}=harness(t)
  assert.equal(definitions.length,6)
  const [model]=definitions
  assert.equal(model.loading,'renderer')
  assert.equal(model.wrap,false)
  assert.deepEqual([...model.extensions],['stl','obj','glb'])
  assert.deepEqual(model.binaryExtensions,model.extensions)
  const render=slots[model.id]
  const glCalls=[]
  const gl={getExtension:()=>({loseContext(){glCalls.push('lose')}}),getProgramParameter:()=>true,NO_ERROR:0,getError:()=>0,
    drawArrays:(_,first,count)=>glCalls.push(count)}
  w.HTMLCanvasElement.prototype.getContext=()=>new Proxy(gl,{get:(o,k)=>o[k]??(()=>{})})
  let reads=0
  workspace.readBytes=()=>{reads++;return {ok:true,value:{version:'v1',data}}}
  const data=new Uint8Array(134)
  const view=new DataView(data.buffer)
  view.setUint32(80,1,true)
  view.setFloat32(108,1,true)
  view.setFloat32(124,1,true)
  const props={resourceAddress:'dsh-resource://file/session/id//demo/a%20b.STL',content:{kind:'renderer',revision:0,loaded:v=>assert.equal(v,'v1'),failed:()=>assert.fail('model failed')},useTabInfo:()=>({tab:{visible:true}})}
  render(props)
  await wait()
  const canvas=tabHost.shadowRoot.querySelector('canvas.model')
  assert.match(canvas.getAttribute('aria-label'),/a b.STL/)
  assert.equal(glCalls[0],3)
  assert.equal(reads,1)
  assert.equal(canvas.dispatchEvent(new w.WheelEvent('wheel',{deltaY:100,cancelable:true})),false)
  cleanup.pop()()
  assert.equal(glCalls.at(-1),'lose')
  assert.equal(tabHost.shadowRoot.childElementCount,0)
  render({...props,useTabInfo:()=>({tab:{visible:false}})})
  await wait()
  assert.equal(tabHost.shadowRoot.childElementCount,0)
})
test('legacy copy tab is redirected to the native file on activation',async t=>{
  const {mount,calls,workspace}=harness(t,capturedRows())
  workspace.stat=()=>({ok:false})
  mount(collect(capturedRows(),'/demo')[0].id,true)
  await wait()
  assert.equal(calls[0][0],pngAddress)
  assert.equal(calls[0][1].replaceTab,'plugin-tab')
})
test('a delayed copy cannot cover a refreshed native file',async t=>{
  const {d,binding}=harness(t,capturedRows())
  let finish
  binding.session.readAttachment=()=>new Promise(r=>{finish=r})
  const tab=failedTab(d,pngAddress)
  await wait()
  tab.querySelector('[data-textpreview-failed]').remove()
  finish({ok:true,value:{data:new Uint8Array(8)}})
  await wait()
  assert.equal(tab.querySelector('[data-session-switcher]'),null)
})
test('reused failed tab switches between two occurrences of the same path',async t=>{
  const entries=[...capturedRows(),event('turn/start',5,{turn:2}),
    call(6,'read_image','shots/p3.png',2),result(7,6,[image('newer')])]
  const {d,workspace,mountNative,calls}=harness(t,entries)
  workspace.stat=()=>({ok:false})
  const files=collect(entries,'/demo')
  toolsOf(mountNative('/demo/good.md')).pick(0)
  await wait()
  const tab=failedTab(d,pngAddress)
  await wait()
  const selected=()=>tab.querySelector('[data-session-switcher]').shadowRoot.querySelector('#art .current')?.dataset.fileId
  assert.equal(selected(),files[0].id)
  toolsOf(tab).pick(2)
  await wait()
  assert.equal(calls[1][0],pngAddress)
  assert.equal(selected(),files[2].id)
  assert.equal(tab.querySelectorAll('[data-session-swap]').length,1)
})
test('byte failures and live toolbar share one switcher, refresh restores native content',async t=>{
  const {mountNative,d}=harness(t,capturedRows())
  const tab=mountNative('/demo/shots/p3.png')
  tab.firstChild.dataset.textpreviewUrl=pngAddress
  const node=d.createElement('div')
  node.dataset.textpreviewFailed='read-error'
  tab.querySelector('article').append(node)
  await wait()
  const switchers=()=>tab.querySelectorAll('[data-session-switcher]')
  assert.equal(switchers().length,1)
  assert.ok(switchers()[0].shadowRoot.querySelector('.current img'))
  node.remove()
  await wait()
  assert.equal(switchers().length,1)
  assert.equal(switchers()[0].shadowRoot.getElementById('art').hidden,true)
  assert.equal(tab.querySelectorAll('[data-session-swap]').length,1)
})

test('consecutive image selections fit the incoming panel and retain manual zoom per file',async t=>{
  const entries=['landscape.png','portrait.png','tiny.png'].map((name,i)=>
    event('user/message',i+1,{content:[{type:'file',attachment:{name,attachmentId:String(i)}}]}))
  const {mount,tabHost,w}=harness(t,entries)
  const sizes={'landscape.png':[2000,900],'portrait.png':[1200,3000],'tiny.png':[120,80]}
  Object.defineProperties(w.HTMLImageElement.prototype,{
    naturalWidth:{get(){return sizes[this.alt]?.[0]}},naturalHeight:{get(){return sizes[this.alt]?.[1]}}
  })
  mount()
  const root=tabHost.shadowRoot
  const current=()=>root.querySelector('#art .current img')
  const width=()=>parseFloat(current().style.getPropertyValue('--size'))
  const select=async i=>{
    root.getElementById('stack').click()
    root.querySelectorAll('.item')[i].querySelector('button').click()
    await wait()
  }
  await wait()
  assert.equal(width(),656)
  const first=current()
  root.getElementById('plus').click()
  const zoomed=width()
  assert.ok(zoomed>656)
  await select(1)
  assert.equal(width(),230.4)
  assert.equal(parseFloat(first.style.getPropertyValue('--size')),zoomed)
  await select(2)
  assert.equal(width(),120)
  await select(0)
  assert.equal(width(),zoomed)
  root.getElementById('percent').click()
  assert.equal(width(),656)
})

test('plugin sidebar photo zooms with Command + wheel on macOS, anchored at the pointer',async t=>{
  const {w,mount,tabHost}=harness(t,filesForSwitching())
  Object.defineProperty(w.navigator,'platform',{value:'MacIntel',configurable:true})
  Object.defineProperties(w.HTMLImageElement.prototype,{
    naturalWidth:{value:1600,configurable:true},naturalHeight:{value:800,configurable:true}
  })
  mount('2/user/message/0')
  await wait()
  const root=tabHost.shadowRoot,art=root.getElementById('art')
  const image=art.querySelector('.current img.hero'),panel=image.parentNode
  const width=()=>parseFloat(image.style.getPropertyValue('--size'))
  assert.equal(width(),656)
  panel.getBoundingClientRect=()=>({left:0,top:0,width:680,height:600})
  image.getBoundingClientRect=function(){
    const w=parseFloat(this.style.getPropertyValue('--size'))
    const left=w<=656?(680-w)/2:12-panel.scrollLeft
    return {left,top:0,width:w,height:w/2,right:left+w,bottom:w/2}
  }
  const wheel=(deltaY,opts={})=>panel.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY,clientX:200,clientY:150,cancelable:true,bubbles:true,...opts}))
  // A bare wheel and Control never change the photo on macOS.
  assert.equal(wheel(-100),true)
  assert.equal(wheel(-100,{ctrlKey:true}),true)
  assert.equal(width(),656)
  // Command + wheel enlarges around the pointer instead of the panel corner.
  assert.equal(wheel(-100,{metaKey:true}),false)
  const zoomed=width()
  assert.ok(zoomed>656)
  assert.ok(panel.scrollLeft>0)
  assert.ok(Math.abs(image.getBoundingClientRect().left+(200-12)*zoomed/656-200)<.01)
  assert.equal(root.getElementById('percent').textContent,Math.round(100*zoomed/1600)+'%')
  assert.equal(wheel(100,{ctrlKey:true}),true)
  assert.equal(width(),zoomed)
  assert.equal(wheel(100,{metaKey:true}),false)
  assert.ok(width()<zoomed)
  root.getElementById('percent').click()
  assert.equal(width(),656)
})

test('DSH 0.4 retries only a rejected location argument and remembers the file API shape',async()=>{
  const requests=[],signal=new AbortController().signal
  const files={
    readBytes(id,location,options,signal){
      requests.push([id,location,options,signal])
      return typeof location==='string'
        ?{ok:false,error:{code:'gateway/input-invalid',details:{endpoint:'workspaceFiles/readBytes',field:'location'}}}
        :{ok:true}
    },
    stat(id,location,signal){
      requests.push([id,location,signal])
      return {ok:true}
    }
  }
  const ctx={get:()=>({workspaceFiles:files})}
  const options={range:{offset:0,length:16}}
  assert.ok((await workspaceRequest(ctx,'readBytes','id','/demo/photo.jpg',options,signal)).ok)
  await workspaceRequest(ctx,'stat','id','/demo/b.png',signal)
  assert.deepEqual(requests,[
    ['id','/demo/photo.jpg',options,signal],
    ['id',{path:'/demo/photo.jpg'},options,signal],
    ['id',{path:'/demo/b.png'},signal]
  ])
  let calls=0
  files.stat=()=>{calls++;return {ok:false,error:{code:'workspace-file/not-found'}}}
  assert.equal((await workspaceRequest({...ctx},'stat','id','/missing',signal)).ok,false)
  assert.equal(calls,1)
})
test('native sidebar fallback routes Command zoom to its own scrollport once on macOS',async t=>{
  const {w,mountNative,cleanup}=harness(t)
  Object.defineProperty(w.navigator,'platform',{value:'MacIntel'})
  const body=mountNative('/demo/b.png').querySelector('article')
  body.innerHTML='<section data-document-zoom-frame><div data-document-zoom-scrollport><div data-image-preview><div data-document-zoom-surface><img></div></div></div></section>'
  const port=body.querySelector('[data-document-zoom-scrollport]'),img=port.querySelector('img')
  const seen=[]
  port.addEventListener('wheel',e=>{if(e.ctrlKey)seen.push([e.clientX,e.clientY,e.deltaY])})
  await wait()
  const wheel=(el,opts)=>el.dispatchEvent(new w.WheelEvent('wheel',{
    bubbles:true,cancelable:true,clientX:110,clientY:85,deltaY:-50,...opts}))
  assert.equal(wheel(img,{}),true)
  assert.equal(wheel(body,{metaKey:true}),true)
  assert.equal(wheel(img,{metaKey:true}),false)
  assert.deepEqual(seen,[[110,85,-50]])
  cleanup.pop()()
  assert.equal(wheel(img,{metaKey:true}),true)
  assert.equal(seen.length,1)
})
test('native image viewport responds to late decoding, pane resize, manual zoom, and replacement',async t=>{
  const {w,mountNative,cleanup}=harness(t)
  const sizes=new Map()
  w.ResizeObserver=class{
    constructor(run){this.run=run}
    observe(node){this.node=node;sizes.set(node,this.run)}
    disconnect(){sizes.delete(this.node)}
  }
  const tab=mountNative('/demo/b.png')
  const body=tab.querySelector('article')
  body.innerHTML='<section data-document-zoom-frame data-document-zoom-mode="fit-width"><div data-document-zoom-scrollport><div data-image-preview><div data-document-zoom-surface hidden><img></div></div></div></section>'
  const frame=body.firstChild,port=frame.firstChild,im=port.querySelector('img')
  let height=600,width=680
  Object.defineProperties(frame,{clientHeight:{get:()=>height},clientWidth:{get:()=>width}})
  Object.defineProperties(im,{naturalWidth:{value:1200},naturalHeight:{value:3000}})
  await wait()
  assert.equal(port.style.maxWidth,'')
  assert.equal(port.style.overflowX,'hidden')
  im.parentNode.hidden=false
  im.dispatchEvent(new w.Event('load'))
  assert.equal(port.style.maxWidth,'254.4px')
  assert.equal(port.style.marginInline,'auto')
  height=1024
  sizes.get(frame)()
  assert.equal(port.style.maxWidth,'424px')
  width=320
  sizes.get(frame)()
  assert.equal(port.style.maxWidth,'')
  width=680
  sizes.get(frame)()
  frame.dataset.documentZoomMode='fixed'
  await wait()
  assert.equal(port.style.maxWidth,'')
  assert.equal(port.style.marginInline,'')
  frame.dataset.documentZoomMode='fit-width'
  await wait()
  assert.equal(port.style.maxWidth,'424px')
  const landscape=w.document.createElement('img')
  Object.defineProperties(landscape,{naturalWidth:{value:3000},naturalHeight:{value:1200}})
  im.replaceWith(landscape)
  await wait()
  assert.equal(port.style.maxWidth,'')
  landscape.replaceWith(im)
  await wait()
  assert.equal(port.style.maxWidth,'424px')
  cleanup.pop()()
  assert.equal(port.style.maxWidth,'')
  assert.equal(port.style.overflowX,'')
  assert.ok(!sizes.has(frame))
})

test('saved photo in the native sidebar measures the visible pane, even after a hidden mount',async t=>{
  const {d,w}=harness(t,capturedRows())
  const sizes=new Map()
  w.ResizeObserver=class{
    constructor(run){this.run=run}
    observe(node){sizes.set(node,this.run)}
    disconnect(){}
  }
  Object.defineProperties(w.HTMLImageElement.prototype,{
    naturalWidth:{value:1000},naturalHeight:{value:2000}
  })
  const tab=failedTab(d,pngAddress)
  await wait()
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const art=root.getElementById('art')
  const width=()=>parseFloat(art.querySelector('.current img').style.getPropertyValue('--size'))
  assert.equal(width(),288)
  let height=0
  Object.defineProperty(art,'clientHeight',{get:()=>height})
  sizes.get(art)()
  assert.equal(width(),288)
  height=824
  sizes.get(art)()
  assert.equal(width(),400)
})

async function sharedSelection(t,name,text,statVersion='v1',setup){
  const env=harness(t,sidebarSourceEntries(name),{},{setup})
  const {w,d,workspace,mountNative,tabHost,slots,definitions,calls,cleanup}=env
  const step=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  d.body.append(pane)
  let count=0
  const reads=[],revoked=[],loaded=[]
  w.URL.createObjectURL=()=>'blob:image-'+(++count)
  w.URL.revokeObjectURL=url=>revoked.push(url)
  const bytes=new TextEncoder().encode(text)
  workspace.readBytes=(_,path,{range})=>{
    const offset=range?.offset||0,data=bytes.slice(offset,range?offset+range.length:undefined)
    reads.push([path,offset])
    return {ok:true,value:{absolutePath:path,data,version:calls.length?statVersion:'v1',eof:offset+data.length>=bytes.length}}
  }
  workspace.stat=(_,path)=>({ok:true,value:{version:statVersion,absolutePath:path}})
  const tab=mountNative('/demo/draft.html')
  pane.append(tab)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(root)
  step(8);await wait()
  if(name.endsWith('.obj'))await new Promise(resolve=>setTimeout(resolve,65))
  root.querySelector('#art iframe')?.dispatchEvent(new w.Event('load'))
  const panel=root.querySelector('#art .current')
  assert.ok(panel)
  const inner=panel.firstElementChild
  confirm();step(8);await wait()
  assert.equal(calls.length,1)
  const cover=pane.querySelector('[data-session-handoff]')
  assert.ok(cover)
  cleanup.pop()()
  const frame=d.createElement('div')
  frame.dataset.textpreviewContent=''
  frame.append(tabHost)
  pane.replaceChild(frame,tab)
  const definition=definitions.find(def=>def.extensions.includes(name.split('.').pop().toLowerCase()))
  assert.equal(definition.loading,'renderer')
  const render=(address=calls[0][0],version=statVersion)=>slots[definition.id]({
    useTabInfo:()=>({tab:{signal:new w.AbortController().signal}}),
    useResource:()=>({value:{version}}),
    resourceAddress:address,wrap:true,
    content:{kind:'renderer',revision:1,loaded:v=>loaded.push(v),failed:()=>loaded.push('error')}
  })
  return {...env,pane,panel,inner,reads,revoked,loaded,cover,render,frame}
}
for(const [file,text,selector] of [['a.png','image','img.hero'],['a.md','# Hello\n\n**World**','.markdown h1'],['a.mjs','const x = 3','.hljs-keyword']]){
  test('fan confirmation adopts the original '+file+' node after source unmount without a second read',async t=>{
    const {render,loaded,reads,inner,panel,cover,tabHost,revoked,cleanup}=await sharedSelection(t,file,text)
    const node=panel.querySelector(selector)
    assert.ok(node)
    assert.equal(cover.shadowRoot.querySelector('.current'),panel)
    assert.equal(revoked.length,0)
    render()
    assert.equal(cover.isConnected,false)
    assert.equal(tabHost.shadowRoot.querySelector('.current'),panel)
    assert.equal(panel.firstElementChild,inner)
    assert.equal(panel.querySelector(selector),node)
    assert.deepEqual(loaded,['v1'])
    assert.equal(reads.length,1)
    assert.equal(revoked.length,0)
    cleanup.pop()()
    assert.equal(revoked.length,file==='a.png'?1:0)
  })
}
test('long source reads only its tail, preserves prefix, and completes the UTF-8 boundary',async t=>{
  const text='const a = 1\n'+'// 文档\n'.repeat(3510)+'const end = 42'
  const {render,reads,inner,panel,loaded}=await sharedSelection(t,'big.js',text)
  const first=panel.querySelector('.line')
  render();await wait()
  assert.equal(inner.isConnected,true)
  assert.equal(panel.querySelector('.line'),first)
  assert.deepEqual(reads.map(r=>r[1]),[0,16384])
  assert.equal(panel.querySelector('code').textContent,text)
  assert.deepEqual(loaded,['v1'])
})
test('file changed since hover does not promote stale content',async t=>{
  const {render,reads,panel,loaded,tabHost}=await sharedSelection(t,'edited.md','# Heading','v2')
  render();await wait()
  assert.notEqual(tabHost.shadowRoot.querySelector('.current'),panel)
  assert.deepEqual(reads.map(r=>r[1]),[0,0])
  assert.deepEqual(loaded,['v2'])
})
test('a different split cannot take the pending image, and release is scoped',async t=>{
  const {render,reads,panel,loaded,tabHost,revoked,cleanup,d,pane}=await sharedSelection(t,'split.png','img')
  const other=d.createElement('div')
  other.dataset.sidebarRightPanel='other'
  d.body.append(other)
  other.append(tabHost)
  render();await wait()
  assert.notEqual(tabHost.shadowRoot.querySelector('.current'),panel)
  cleanup.pop()()
  pane.append(tabHost)
  render()
  assert.equal(tabHost.shadowRoot.querySelector('.current'),panel)
  assert.deepEqual(loaded,['v1','v1'])
  assert.equal(reads.length,2)
  assert.deepEqual(revoked,['blob:image-2'])
})

test('direct sidebar opens keep zoom, fit, resource identity, theme and refresh',async t=>{
  const {definitions,slots,d,tabHost,w,workspace,cleanup}=harness(t)
  const def=definitions.find(d=>d.extensions.includes('jpg'))
  assert.equal(def.binaryExtensions.includes('svg'),false)
  assert.equal(definitions.find(d=>d.extensions.includes('html')).loading,'renderer')
  assert.equal(definitions.find(d=>d.extensions.includes('pdf')).loading,'renderer')
  const calls=[],status=[]
  workspace.readBytes=(session,path)=>{
    calls.push([session,path])
    return {ok:true,value:{version:'file'+calls.length,data:new Uint8Array([0])}}
  }
  const render=revision=>slots[def.id]({
    resourceAddress:'dsh-resource://file/session/other%20id//demo/one%20two.jpg',
    useTabInfo:()=>({tab:{signal:new w.AbortController().signal}}),
    content:{kind:'renderer',revision,loaded:v=>status.push(v),failed:()=>status.push('error')}
  })
  render(0);await wait()
  const root=tabHost.shadowRoot
  const image=root.querySelector('img')
  Object.defineProperties(image,{naturalWidth:{value:1000},naturalHeight:{value:2000}})
  image.dispatchEvent(new w.Event('load'))
  const size=()=>image.style.getPropertyValue('--size')
  assert.equal(size(),'288px')
  root.querySelector('#percent').nextSibling.click()
  assert.ok(parseFloat(size())>288)
  image.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}))
  assert.equal(size(),'288px')
  d.body.setAttribute('data-ds-dark-theme','')
  await wait()
  assert.equal(tabHost.dataset.mode,'dark')
  cleanup.pop()()
  render(1);await wait()
  assert.deepEqual(calls,[['other id','/demo/one two.jpg'],['other id','/demo/one two.jpg']])
  assert.deepEqual(status,['file1','file2'])
})
async function sharedPhoto(t,platform){
  const env=harness(t)
  const {w,definitions,slots,tabHost,workspace}=env
  Object.defineProperty(w.navigator,'platform',{value:platform,configurable:true})
  const def=definitions.find(d=>d.extensions.includes('jpg'))
  workspace.readBytes=()=>({ok:true,value:{version:'v1',data:new Uint8Array([0])}})
  slots[def.id]({
    resourceAddress:'dsh-resource://file/session/id//demo/photo.jpg',
    useTabInfo:()=>({tab:{signal:new w.AbortController().signal}}),
    content:{kind:'renderer',revision:1,loaded(){},failed(){}}
  })
  await wait()
  const root=tabHost.shadowRoot
  const image=root.querySelector('img.hero'),panel=image.closest('.panel')
  Object.defineProperties(image,{naturalWidth:{value:1600},naturalHeight:{value:800}})
  image.dispatchEvent(new w.Event('load'))
  return {...env,root,image,panel,width:()=>parseFloat(image.style.getPropertyValue('--size'))}
}
test('sidebar image wheel zoom requires Control on Windows and never scales a bare wheel',async t=>{
  const {w,root,panel,width}=await sharedPhoto(t,'Win32')
  const percent=()=>root.getElementById('percent').textContent
  const wheel=(deltaY,opts={})=>panel.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY,clientX:200,clientY:120,cancelable:true,bubbles:true,...opts}))
  assert.equal(width(),656)
  assert.equal(percent(),'41%')
  // Plain wheel stays available to the scroll container and never zooms.
  assert.equal(wheel(-100),true)
  assert.equal(wheel(-100,{metaKey:true}),true)
  assert.equal(wheel(-100,{ctrlKey:true,altKey:true}),true)
  assert.equal(wheel(-100,{ctrlKey:true,shiftKey:true}),true)
  assert.equal(width(),656)
  assert.equal(percent(),'41%')
  assert.equal(wheel(-100,{ctrlKey:true}),false)
  const zoomed=width()
  assert.ok(zoomed>656)
  assert.equal(percent(),Math.round(100*zoomed/1600)+'%')
  // Releasing Control or using another modifier only scrolls the zoomed photo.
  assert.equal(wheel(100),true)
  assert.equal(wheel(100,{metaKey:true}),true)
  assert.equal(width(),zoomed)
  assert.equal(wheel(100,{ctrlKey:true}),false)
  assert.ok(width()<zoomed)
  panel.dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}))
  assert.equal(width(),656)
  assert.equal(percent(),'41%')
})
test('sidebar image wheel zoom uses Command on macOS',async t=>{
  const {w,panel,width}=await sharedPhoto(t,'MacIntel')
  const wheel=(deltaY,opts={})=>panel.dispatchEvent(new w.WheelEvent('wheel',{
    deltaY,clientX:200,clientY:120,cancelable:true,bubbles:true,...opts}))
  assert.equal(width(),656)
  assert.equal(wheel(-100),true)
  assert.equal(wheel(-100,{ctrlKey:true}),true)
  assert.equal(wheel(-100,{metaKey:true,altKey:true}),true)
  assert.equal(width(),656)
  assert.equal(wheel(-100,{metaKey:true}),false)
  const zoomed=width()
  assert.ok(zoomed>656)
  assert.equal(wheel(100,{ctrlKey:true}),true)
  assert.equal(width(),zoomed)
  assert.equal(wheel(100,{metaKey:true}),false)
  assert.ok(width()<zoomed)
})
test('failed shared document read exposes recovery and retry in the native tab',async t=>{
  const {definitions,slots,tabHost,workspace,cleanup}=harness(t)
  const def=definitions.find(d=>d.extensions.includes('md'))
  const events=[]
  workspace.readBytes=()=>({ok:false})
  slots[def.id]({resourceAddress:'dsh-resource://file/session/id//demo/lost.md',
    useTabInfo:()=>({tab:{}}),content:{kind:'renderer',revision:1,
      failed:()=>events.push('failed'),reload:()=>events.push('retry')}})
  await wait()
  const retry=tabHost.querySelector('[data-textpreview-failed] button')
  retry.click()
  assert.deepEqual(events,['failed','retry'])
  cleanup.pop()()
  assert.equal(retry.isConnected,false)
})
test('unmounted shared reader never publishes a late result',async t=>{
  const {definitions,slots,tabHost,workspace,cleanup}=harness(t)
  const def=definitions.find(d=>d.extensions.includes('ts'))
  const events=[]
  let finish
  workspace.readBytes=()=>new Promise(r=>{finish=r})
  slots[def.id]({resourceAddress:'dsh-resource://file/session/id//demo/test.ts',
    useTabInfo:()=>({tab:{}}),content:{kind:'renderer',revision:1,
      failed:()=>events.push('failed'),loaded:()=>events.push('loaded')}})
  cleanup.pop()()
  finish({ok:true,value:{data:new Uint8Array([65]),version:'late'}})
  await wait()
  assert.deepEqual(events,[])
  assert.equal(tabHost.shadowRoot.childElementCount,0)
})

// A process image can have a path and no disk file. This is a normal
// confirmation, not a fresh open from the missing-file page.
async function confirmCapture(t){
  const entries=[...sidebarSourceEntries('unused.txt').slice(0,2),
    call(3,'read_image','shots/p3.png'),result(4,3,[image('p3')]),
    call(5,'write','last.txt'),result(6,5)]
  const env=harness(t,entries)
  const {w,d,workspace,binding,mountNative,cleanup,calls}=env
  const step=fanFrames(w)
  w.matchMedia=()=>({matches:true})
  const pane=d.createElement('div')
  pane.dataset.sidebarRightPanel='push'
  const makeSeat=()=>{
    const seat=d.createElement('div')
    seat.dataset.dockkitPane='left'
    pane.append(seat)
    return seat
  }
  d.body.append(pane)
  const seat=makeSeat()
  const trace=[]
  let serial=0
  w.URL.createObjectURL=()=>{trace.push('url');return 'blob:session-'+(++serial)}
  w.URL.revokeObjectURL=url=>trace.push('release '+url)
  binding.session.readAttachment=()=>{
    trace.push('attachment')
    return {ok:true,value:{data:new TextEncoder().encode('p3 bytes')}}
  }
  workspace.stat=()=>({ok:false})
  workspace.readBytes=()=>{trace.push('disk');return {ok:false}}
  const tab=mountNative('/demo/draft.html')
  seat.append(tab)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const confirm=hoverThird(root)
  step(5);await wait()
  const photo=root.querySelector('#art .current img')
  assert.equal(photo.alt,'p3.png')
  Object.defineProperties(photo,{complete:{value:true},naturalWidth:{value:960},naturalHeight:{value:1958}})
  confirm();step(6);await wait()
  assert.equal(calls[0][0],pngAddress)
  cleanup.pop()()
  seat.remove()
  const next=makeSeat()
  return {...env,trace,photo,next,pane,step}
}
test('deleted process photo stays visible through replacement of both tab and dock seat',async t=>{
  const {d,trace,photo,next,pane,step}=await confirmCapture(t)
  assert.ok(photo.isConnected,'the displayed photo was discarded with its source tab')
  const tab=failedTab(d,pngAddress,'target')
  next.append(tab)
  d.elementFromPoint=()=>tab
  await wait();step(6)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  assert.equal(root.querySelector('.current img')===photo,true)
  assert.deepEqual(trace,['attachment','url'])
  assert.equal(pane.querySelector('[data-session-handoff]'),null)
  assert.equal(root.getElementById('art').inert,false)
  tab.remove();await wait()
  assert.deepEqual(trace,['attachment','url','release blob:session-1'])
})
test('shared image body accepts a verified session photo without an intervening failed document',async t=>{
  const {d,trace,photo,next,tabHost,slots,definitions,cleanup,step}=await confirmCapture(t)
  const tab=failedTab(d,pngAddress,'target')
  tab.querySelector('article').replaceChildren(tabHost)
  next.append(tab)
  const render=slots[definitions.find(x=>x.extensions.includes('png')).id]
  render({resourceAddress:pngAddress,useTabInfo:()=>({tab:{}}),content:{
    kind:'renderer',revision:0,loaded:()=>trace.push('disk version'),failed:()=>{}
  }})
  await wait();step(4)
  assert.equal(tab.querySelector('[data-textpreview-failed]'),null)
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  assert.equal(root.querySelector('#art .current img')===photo,true)
  assert.equal(tab.querySelector('[data-session-swap]').shadowRoot.querySelector('span').textContent,'会话副本')
  assert.deepEqual(trace,['attachment','url'])
  cleanup.pop()()
  assert.deepEqual(trace,['attachment','url','release blob:session-1'])
})

function withPictureViewer(t,kind='picture'){
  const owner='@deepseek-ai/dsh-client-ui-sidebar-documentpreview'
  const native=owner+'/image',key='@yfwu2020/dsh-file-preview/'+kind
  const store={},events=[],listeners=new Set(),other=[{id:native,extensions:['png','jpg','svg']}]
  const update=()=>listeners.forEach(fn=>fn())
  const env=harness(t,rows,{},{
    setup(ctx,services,definitions){
      ctx.slots.entriesOfSlot=name=>name==='sidebar.right.pane.tab'?[{options:{key:owner},store}]:[]
      const register=ctx.slots.register
      ctx.slots.register=(options,body)=>{
        if(options.key===key)assert.equal(options.store,store)
        return register(options,body)
      }
      const registry=services.documentPreviews,add=registry.register
      registry.register=d=>{const remove=add(d);update();return ()=>{remove();update()}}
      registry.subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}
      registry.getSnapshot=()=>[...definitions,...other]
      registry.candidates=path=>registry.getSnapshot().filter(d=>d.extensions.some(ext=>path.toLowerCase().endsWith('.'+ext)))
    }
  })
  const controller=new env.w.AbortController()
  function render(file){
    const address='dsh-resource://file/session/id//demo/'+file
    env.slots[key]({resourceAddress:address,
      useTabInfo:()=>({tab:{id:'only-this-tab',contentId:address,signal:controller.signal}}),
      actions:{selected:(tab,id)=>events.push([tab,id])},
      content:{kind:'renderer',revision:1,failed:()=>events.push('failed'),loaded:()=>events.push('loaded')}})
  }
  return {...env,controller,events,native,key,render,update,other,listeners}
}

test('automatic sidebar viewer hides the selector with code, Markdown and appended plain text',t=>{
  const {w,d,native,key,other,update,cleanup}=withPictureViewer(t,'source')
  const builtin=native.slice(0,-5),plugin=key.slice(0,-6)
  const frame=d.createElement('section')
  frame.innerHTML='<span><button data-document-viewer-menu>文件预览</button></span><button data-textpreview-tool="wrap"></button><button data-textpreview-tool="reload"></button><button data-session-swap></button>'
  d.body.append(frame)
  function hidden(ext,id){
    frame.dataset.documentPreview=id
    frame.dataset.textpreviewUrl='dsh-resource://file/session/id//demo/main.'+ext
    for(const button of frame.querySelectorAll('button:not([data-document-viewer-menu])')){
      assert.notEqual(w.getComputedStyle(button).display,'none')
    }
    return w.getComputedStyle(frame.firstChild).display==='none'
  }
  other.push({id:builtin+'code',extensions:['py','js','svg']},
    {id:builtin+'markdown',extensions:['md']},{id:builtin+'text',extensions:[]},
    {id:builtin+'pdf',extensions:['pdf']})
  update()
  for(const id of [key,builtin+'code',builtin+'text'])assert.equal(hidden('PY',id),true,id)
  for(const [ext,type] of [['md','markdown'],['mdx','markdown'],['svg','picture'],['pdf','pdf']]){
    assert.equal(hidden(ext,plugin+type),true,ext)
  }
  assert.equal(hidden('txt',builtin+'text'),false)
  assert.equal(hidden('py','other'),false)
  other.push({id:'custom',extensions:['py']});update()
  assert.equal(hidden('py',key),false)
  assert.equal(hidden('js',key),true)
  other.pop();update()
  assert.equal(hidden('py',key),true)
  while(cleanup.length)cleanup.pop()?.()
  assert.equal(hidden('py',key),false)
})

test('image menus disappear on automatic and fallback views, preserving third-party viewers',t=>{
  const {w,d,key,native,other,update,cleanup,listeners}=withPictureViewer(t)
  const frame=d.createElement('section')
  frame.innerHTML='<span><button data-document-viewer-menu>viewer</button></span><button data-textpreview-tool="reload"></button>'
  d.body.append(frame)
  function hidden(ext,id=key){
    frame.dataset.documentPreview=id
    frame.dataset.textpreviewUrl='dsh-resource://file/session/id//demo/test.'+ext
    assert.notEqual(w.getComputedStyle(frame.lastChild).display,'none')
    return w.getComputedStyle(frame.firstChild).display==='none'
  }
  assert.equal(hidden('png'),true)
  assert.equal(hidden('JPG',native),true)
  assert.equal(hidden('svg'),true)
  for(const ext of ['avif','md','js','html'])assert.equal(hidden(ext),false)
  assert.equal(hidden('png','other'),false)
  other.push({id:'another',extensions:['png']});update()
  assert.equal(hidden('png'),false)
  assert.equal(hidden('jpg'),true)
  other.pop();update()
  assert.equal(hidden('png'),true)
  while(cleanup.length)cleanup.pop()?.()
  assert.equal(listeners.size,0)
  assert.equal(hidden('png'),false)
})

for(const failure of ['read','decode']){
  test('image '+failure+' failure selects DSH image in this tab only',async t=>{
    const {w,workspace,events,native,render,tabHost,calls}=withPictureViewer(t)
    if(failure==='read')workspace.readBytes=()=>({ok:false})
    else w.HTMLImageElement.prototype.decode=async()=>{throw Error('decode')}
    render('example.PNG');await wait()
    assert.deepEqual(events,[['only-this-tab',native]])
    assert.equal(tabHost.querySelector('[data-textpreview-failed]'),null)
    assert.deepEqual(calls,[])
  })
}
test('no fallback for a successful preview, disposed view, or an aborted tab',async t=>{
  const {workspace,render,events,controller,cleanup}=withPictureViewer(t)
  render('ok.png');await wait()
  cleanup.pop()()
  workspace.readBytes=()=>({ok:false})
  render('stale.png');cleanup.pop()()
  render('closed.jpg');controller.abort();await wait()
  assert.deepEqual(events,['loaded'])
})
test('missing builtin keeps retry available',async t=>{
  const {workspace,events,render,tabHost}=withPictureViewer(t)
  workspace.readBytes=()=>({ok:false})
  render('unsupported.avif');await wait()
  assert.deepEqual(events,['failed'])
  assert.ok(tabHost.querySelector('[data-textpreview-failed] button'))
})

test('large sidebar fan coalesces pointer bursts, keeps exact selection and reuses rounded tiles',t=>{
  const entries=[event('user/message',1,{content:Array.from({length:120},(_,i)=>({type:'file',path:'/demo/'+i+'.png'}))})]
  const {mountNative,w}=harness(t,entries)
  const step=fanFrames(w)
  const get=w.HTMLCanvasElement.prototype.getContext
  let stamps=0
  w.HTMLCanvasElement.prototype.getContext=function(){
    const ctx=get.call(this)
    ctx.roundRect=()=>stamps++
    return ctx
  }
  const tab=mountNative('/demo/60.png')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const el=id=>root.getElementById(id)
  el('mini').getBoundingClientRect=()=>({left:310,top:510,width:36,height:24})
  el('quick').onpointerenter({buttons:0,pointerType:'mouse'})
  step(40)
  const nodes=[...el('deck').children]
  assert.equal(nodes.length,7)
  const poses=()=>nodes.map(node=>node.style.transform)
  const resting=poses()
  assert.equal(stamps,7)
  const move=clientX=>el('grip').onpointermove({pointerType:'mouse',clientX,clientY:460})
  move(415)
  assert.equal(el('filename').textContent,'61.png')
  for(const x of [150,260,400,520,560])move(x)
  assert.deepEqual(poses(),resting)
  step(1)
  assert.equal(el('filename').textContent,'63.png')
  assert.notDeepEqual(poses(),resting)
  assert.ok(nodes.every((node,i)=>el('deck').children[i]===node&&Number(node.style.zIndex)===i+57))
  assert.equal(stamps,7)
  w.dispatchEvent(new w.Event('blur'))
  step(40)
  assert.equal(el('filename').textContent,'60.png')
  assert.equal(el('mini').style.getPropertyValue('--wings'),'hidden')
  assert.equal(stamps,7)
  assert.equal(el('deck').childElementCount,0)
  step(12)
  assert.equal(stamps,7)
})
test('thumbnail prefetch is bounded and never blocks the main image request',async t=>{
  const entries=[event('user/message',1,{content:Array.from({length:120},(_,i)=>({type:'file',path:'/demo/'+i+'.png'}))})]
  const {mountNative,w,workspace}=harness(t,entries)
  const step=fanFrames(w)
  const paths=[]
  workspace.readBytes=(_,path)=>{
    paths.push(path)
    return new Promise(()=>{})
  }
  const tab=mountNative('/demo/60.png')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  await Promise.resolve()
  const before=paths.length
  root.getElementById('quick').onpointerenter({buttons:0,pointerType:'mouse'})
  step(3)
  await Promise.resolve()
  assert.equal(paths.length-before,2)
  root.getElementById('grip').onpointermove({clientX:560,clientY:460,pointerType:'mouse'})
  await Promise.resolve()
  assert.ok(paths.includes('/demo/63.png'))
})

test('rapid wheel travel keeps the hover lane across the whole session and returns to the original fan',t=>{
  const entries=[event('user/message',1,{content:Array.from({length:120},(_,i)=>({type:'file',path:'/demo/'+i+'.png'}))})]
  const {mountNative,w}=harness(t,entries)
  const step=fanFrames(w)
  const tab=mountNative('/demo/60.png')
  const root=tab.querySelector('[data-session-switcher]').shadowRoot
  const el=id=>root.getElementById(id)
  el('mini').getBoundingClientRect=()=>({left:310,top:510,width:36,height:24})
  const open=()=>{el('quick').onpointerenter({buttons:0,pointerType:'mouse'});step(36)}
  open()
  const wheel=(deltaY,clientX)=>{
    for(let i=0;i<125;i++){
      el('grip').dispatchEvent(new w.WheelEvent('wheel',{deltaY,clientX,clientY:460,bubbles:true,cancelable:true}))
      if(i%5===0)step(1)
    }
    step(36)
  }
  wheel(90,560)
  assert.equal(el('filename').textContent,'119.png')
  wheel(-90,120)
  assert.equal(el('filename').textContent,'0.png')
  w.dispatchEvent(new w.Event('blur'))
  step(40)
  open()
  assert.equal(el('count').textContent,'61 / 120')
  assert.equal(el('filename').textContent,'60.png')
})

test('fan plays interruptible card flights and releases all surfaces after folding',t=>{
  const {mountNative,w,d}=harness(t)
  const step=fanFrames(w)
  Object.defineProperty(d,'timeline',{value:{get currentTime(){return w.performance.now()}}})
  const flights=[]
  w.HTMLCanvasElement.prototype.animate=function(frames,opts){
    const a={node:this,frames,opts,cancel(){this.cancelled=true}}
    flights.push(a)
    return a
  }
  const root=mountNative('/demo/draft 1.html').querySelector('[data-session-switcher]').shadowRoot
  root.getElementById('mini').getBoundingClientRect=()=>({left:310,top:510,width:36,height:24})
  root.getElementById('quick').onpointerenter({buttons:0,pointerType:'mouse'})
  step(1)
  assert.equal(flights.length,4)
  assert.ok(flights.every(f=>f.frames.at(-1).opacity>.99&&f.startTime===w.performance.now()))
  step(4)
  root.getElementById('grip').onpointermove({pointerType:'mouse',clientX:378,clientY:460})
  step(1)
  assert.ok(flights.every(f=>f.cancelled))
  step(30)
  w.dispatchEvent(new w.Event('blur'))
  step(1)
  assert.equal(flights.length,8)
  assert.ok(flights.slice(4).every(f=>f.frames.at(-1).opacity===0))
  step(40)
  assert.ok(flights.every(f=>f.cancelled&&!f.node.isConnected))
})

test('scrubbing over the active file clears the previous hover layer and reuses its cached photo',async t=>{
  const {mountNative,w}=harness(t)
  const step=fanFrames(w)
  const r=mountNative('/demo/draft 1.html').querySelector('[data-session-switcher]').shadowRoot
  hoverThird(r)
  step(30);await wait()
  const photo=r.querySelector('.current img')
  assert.ok(photo)
  const move=x=>r.getElementById('grip').onpointermove({clientX:x,clientY:460,pointerType:'mouse'})
  move(454);step(2)
  assert.ok(r.getElementById('art').hidden)
  assert.equal(r.querySelector('.current'),null)
  move(378);step(2);await wait()
  assert.equal(r.querySelector('.current img'),photo)
})

for(const [kind,ext,builtin] of [['markdown','md','markdown'],['source','js','code'],['source','ts','text']]){
  test('failed '+ext+' switches only the current tab to native '+builtin,async t=>{
    const {other,workspace,render,events,native,controller}=withPictureViewer(t,kind)
    const id=native.replace(/image$/,builtin)
    other.push({id,extensions:builtin==='text'?[]:[ext]})
    workspace.readBytes=()=>({ok:false})
    render('failed.'+ext);await wait()
    assert.deepEqual(events,[['only-this-tab',id]])
    controller.abort()
    render('closed.'+ext);await wait()
    assert.equal(events.length,1)
  })
}
test('HTML confirmation keeps the ready iframe through disposal',async t=>{
    const setup=(_ctx,_services,_defs,w)=>{
      w.Element.prototype.moveBefore=function(node,before){this.insertBefore(node,before)}
    }
    const result=await sharedSelection(t,'doc.html','<main>hello</main>','v1',setup)
    const {inner,render,reads,loaded,revoked,cleanup,tabHost}=result
    assert.equal(inner.localName,'iframe')
    const src=inner.src||inner.srcdoc
    assert.equal(revoked.length,0)
    render()
    assert.equal(tabHost.shadowRoot.querySelector('iframe'),inner)
    assert.equal(inner.src||inner.srcdoc,src)
    assert.equal(reads.length,1)
    assert.deepEqual(loaded,['v1'])
    cleanup.pop()()
    assert.equal(revoked.length,0)
})
test('3D confirmation transfers WebGL, keeps wheel control and releases it only with the destination',async t=>{
  const log=[]
  const setup=(_ctx,_services,_defs,w)=>{
    const base=w.HTMLCanvasElement.prototype.getContext
    const gl={getExtension:()=>({loseContext(){log.push('lose')}}),getProgramParameter:()=>true,
      NO_ERROR:0,getError:()=>0,drawArrays:()=>log.push('paint')}
    w.HTMLCanvasElement.prototype.getContext=function(type,...args){
      if(type!=='webgl2')return base.call(this,type,...args)
      log.push('create')
      return new Proxy(gl,{get:(o,k)=>o[k]??(()=>{})})
    }
  }
  const result=await sharedSelection(t,'mesh.obj','v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3','v1',setup)
  const {inner,render,reads,loaded,cleanup,tabHost,w}=result
  assert.deepEqual(log,['create','paint'])
  render()
  assert.equal(tabHost.shadowRoot.querySelector('canvas.model'),inner)
  assert.equal(inner.dispatchEvent(new w.WheelEvent('wheel',{deltaY:40,cancelable:true})),false)
  assert.equal(reads.length,1)
  assert.deepEqual(loaded,['v1'])
  cleanup.pop()()
  assert.deepEqual(log,['create','paint','lose'])
})

test('Markdown resolves local images and links only in the current session and keeps remote images inert',async t=>{
  const {workspace,slots,definitions,tabHost,calls}=harness(t)
  const reads=[]
  const md='# Hello\n\n![local](assets/a%20b.png) ![remote](https://example.com/a.png) ![parent](%2e%2e/secret.png)\n\n[Guide](docs/intro.md) [Website](https://example.com) [Anchor](#hello)'
  workspace.readBytes=(id,path,opts)=>{
    reads.push([id,path,opts.baseFile])
    return {ok:true,value:{version:'v1',data:new TextEncoder().encode(opts.baseFile?'test':md)}}
  }
  slots[definitions.find(d=>d.extensions.includes('md')).id]({
    resourceAddress:'dsh-resource://file/session/id//demo/notes/readme.md',
    useTabInfo:()=>({tab:{}}),content:{kind:'renderer',loaded(){},failed(){assert.fail()}}})
  await wait()
  const paper=tabHost.shadowRoot.querySelector('.markdown')
  assert.deepEqual(reads,[['id','/demo/notes/readme.md',undefined],['id','assets/a b.png','/demo/notes/readme.md']])
  assert.match(paper.querySelector('img').src,/^data:image\/png;base64,/)
  assert.equal(paper.querySelectorAll('.image-alt').length,2)
  assert.equal(paper.querySelectorAll('[role=link]').length,3)
  paper.querySelector('[role=link]').click()
  await wait()
  assert.deepEqual(calls,[['dsh-resource://file/session/id//demo/notes/docs/intro.md']])
})
test('HTML packs bounded local CSS, fonts, JS and images without network fetches or unscoped paths',async t=>{
  const {w,d,workspace,point,space,root}=harness(t)
  const html='<!DOCTYPE html><html lang="zh"><head><link rel="stylesheet" href="css/main.css"></head><body class="sample"><img src="image.png"><script src="./app.js?1"></script><img src="../private.png"><script src="https://example.org/x.js"></script></body></html>'
  const paths=[]
  workspace.readBytes=(id,path,options)=>{
    if(options.baseFile)paths.push([options.baseFile,path])
    const text=path.endsWith('html')?html:path.endsWith('css')?'body{background:url(bg.jpg)} @font-face{src:url(font.woff2)}':'test'
    return {ok:true,value:{version:'v1',data:new TextEncoder().encode(text)}}
  }
  point(d.querySelector('button'));space()
  await wait()
  const frame=root().querySelector('iframe')
  assert.equal(frame.getAttribute('sandbox'),'allow-scripts')
  assert.ok(paths.every(([base])=>base==='/demo/draft 1.html'))
  assert.deepEqual(paths.map(([,path])=>path).sort(),['app.js','css/bg.jpg','css/font.woff2','css/main.css','image.png'])
  assert.match(frame.srcdoc,/<body class="sample">/)
  assert.match(frame.srcdoc,/data:image\/png;base64,/)
  assert.match(frame.srcdoc,/data:text\/javascript;base64,/)
  const css=w.atob(frame.srcdoc.match(/data:text\/css;base64,([^"]+)/)[1])
  assert.match(css,/data:image\/jpeg/)
  assert.match(css,/data:font\/woff2/)
})
test('ordinary PDF opens select native PDF without starting a second read',async t=>{
  const {other,workspace,render,events,native}=withPictureViewer(t,'pdf')
  const id=native.replace(/image$/,'pdf')
  other.push({id,extensions:['pdf']})
  let reads=0
  workspace.readBytes=()=>{reads++;return {ok:false}}
  render('sheet.pdf')
  await wait()
  assert.deepEqual(events,[['only-this-tab',id]])
  assert.equal(reads,0)
})
test('crossing a PDF without stopping never starts the PDF reader',async t=>{
  const {mountNative,workspace,w}=harness(t,sidebarSourceEntries('doc.pdf'))
  const paths=[]
  workspace.readBytes=(_,path)=>{paths.push(path);return {ok:false}}
  const frames=fanFrames(w)
  const root=mountNative('/demo/draft.html').querySelector('[data-session-switcher]').shadowRoot
  hoverThird(root)
  frames(1)
  root.getElementById('grip').onpointermove({clientX:302,clientY:460,pointerType:'mouse'})
  frames(1)
  await new Promise(resolve=>setTimeout(resolve,65))
  assert.equal(paths.includes('/demo/doc.pdf'),false)
})

function markHarness(t,configure){
  const added=[],draft={attachmentIds:['old']},scope={}
  const env=harness(t,rows,{},{
    setup(ctx,services,_,w){
      services.conversation={input:{for(value){
        assert.equal(value,scope)
        return {state:{getSnapshot:()=>draft}}
      }}}
      configure?.(services,w,draft,scope)
      w.DataTransfer=class{items={add:file=>added.push(file)}}
      w.ClipboardEvent=class extends w.Event{}
      w.HTMLCanvasElement.prototype.toBlob=function(fn){fn(new w.Blob(['export'],{type:'image/png'}))}
      w.HTMLCanvasElement.prototype.setPointerCapture=()=>{}
      Object.defineProperties(w.HTMLImageElement.prototype,{naturalWidth:{value:1600},naturalHeight:{value:900}})
    }
  })
  env.binding.ctx=scope
  const editor=id=>{
    const region=env.d.createElement('div')
    region.dataset.conversationSession=id
    region.innerHTML='<div data-composer-card><div data-composer-input contenteditable="true">已有草稿</div></div>'
    env.d.body.append(region)
    const input=region.querySelector('[contenteditable]')
    input.getClientRects=()=>[{}]
    return input
  }
  const other=editor('other'),target=editor('id')
  let misdirected=0
  other.onpaste=()=>misdirected++
  env.d.addEventListener('paste',()=>misdirected++)
  t.after(()=>assert.equal(misdirected,0))
  const dialog=()=>(env.d.querySelector('[data-preview-mark]')||env.root()?.querySelector('[data-preview-mark]'))?.shadowRoot
  const click=title=>dialog().querySelector('button[title="'+title+'"]').click()
  return {...env,dialog,click,target,draft,added}
}
test('fullscreen pen stays after openSide throughout loading and cannot capture the previous file',async t=>{
  const {d,w,point,space,root,dialog}=markHarness(t)
  point(d.querySelector('span'));space()
  const viewer=root(),side=viewer.getElementById('openSide')
  const pen=viewer.querySelector('[title="画笔标记"]')
  const check=disabled=>{
    assert.equal(side.nextElementSibling,pen)
    assert.equal(pen.nextElementSibling,viewer.getElementById('download'))
    assert.equal(pen.hidden,false)
    assert.equal(pen.getAttribute('aria-disabled'),String(disabled))
  }
  check(true)
  await wait()
  check(false)
  side.focus()
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab'}))
  assert.equal(viewer.activeElement,pen)
  const cells=viewer.querySelectorAll('.thumb')
  cells[1].click()
  check(true)
  pen.click()
  assert.equal(dialog(),undefined)
  cells[2].click()
  check(true)
  await wait()
  check(false)
})
test('native pen precedes file metadata, follows reload and survives renderer and slot changes',async t=>{
  const {d,tabHost,slots,cleanup,dialog}=markHarness(t)
  const tab=d.createElement('div')
  tab.dataset.sidebarRightTab='tab'
  tab.innerHTML='<section data-textpreview-state="text"><header><span data-textpreview-path></span><div><button data-textpreview-tool="reload"></button></div><div id="actions"></div></header><div data-textpreview-content></div></section>'
  d.body.append(tab)
  await wait()
  const header=tab.querySelector('header'),content=tab.querySelector('[data-textpreview-content]')
  const seat=header.querySelector('[data-session-mark]'),pen=seat.shadowRoot.querySelector('button')
  const check=disabled=>{
    assert.equal(header.querySelectorAll('[data-session-mark]').length,1)
    assert.equal(header.querySelector('[data-textpreview-tool]').parentElement.nextElementSibling,seat)
    assert.equal(seat.nextElementSibling.id,'actions')
    assert.equal(seat.shadowRoot.querySelector('button'),pen)
    assert.equal(pen.hidden,false)
    assert.equal(pen.getAttribute('aria-disabled'),String(disabled))
  }
  check(true)
  tab.querySelector('#actions').append(tabHost)
  const attach=path=>slots['sidebar.right.tab.document.actions']({sessionId:'id',absolutePath:path})
  attach('/demo/b.png')
  content.insertAdjacentHTML('afterbegin','<div data-image-preview><img></div>')
  await wait()
  check(false)
  cleanup.pop()()
  check(true)
  pen.click()
  assert.equal(dialog(),undefined)
  content.replaceChildren()
  attach('/demo/report.pdf')
  await wait()
  check(true)
  content.innerHTML='<div data-pdf-preview></div>'
  await wait()
  check(false)
  content.innerHTML='<video></video>'
  await wait()
  check(true)
  tab.remove()
  await wait()
  assert.equal(seat.parentElement,null)
})
test('sidebar replacements reuse the swap button and app frame across missing and pending actions',async t=>{
  const {d,tabHost,slots,cleanup,calls}=harness(t)
  const surface=d.createElement('div')
  surface.dataset.dockkitSurface=''
  d.body.append(surface)
  function replace(pane='left'){
    const tab=d.createElement('div')
    tab.dataset.dockkitPane=pane
    tab.dataset.sidebarRightTab='native-tab'
    tab.innerHTML='<section data-textpreview-state="text"><header><span data-textpreview-path></span><button data-textpreview-tool="reload"></button><div class="actions"></div></header><div data-textpreview-content><article></article></div></section>'
    surface.replaceChildren(tab)
    return tab
  }
  function attach(tab,path){
    const actions=tab.querySelector('.actions')
    actions.innerHTML='<div data-open-path data-size="compact"><button data-open-path-open><span data-open-target-skeleton></span></button><button data-open-path-more><svg></svg></button></div>'
    actions.append(tabHost)
    slots['sidebar.right.tab.document.actions']({sessionId:'id',absolutePath:path})
    return tab.querySelector('[data-open-path-open]')
  }
  let tab=replace()
  const first=attach(tab,'/demo/b.png')
  first.innerHTML='<svg data-icon="photos"></svg>'
  await wait()
  const {swap,pick}=toolsOf(tab)
  const app=tab.querySelector('[data-session-open]')
  const glyph=app.querySelector('[data-icon]'),arrow=app.children[1]
  assert.equal(app.getAttribute('aria-hidden'),'true')
  assert.equal(app.querySelector('button'),null)
  pick(1)
  await wait()
  cleanup.pop()()
  tab=replace()
  await wait()
  assert.equal(tab.querySelector('[data-session-swap]').shadowRoot.getElementById('swap'),swap)
  assert.equal(swap.disabled,true)
  swap.click()
  assert.equal(calls.length,1)
  assert.equal(tab.querySelector('[data-session-open]'),app)
  const second=attach(tab,'/demo/draft 1.html')
  await wait()
  assert.equal(app.querySelector('[data-icon]'),glyph)
  assert.equal(swap.disabled,false)
  second.innerHTML='<svg data-icon="photos"></svg>'
  await wait()
  assert.equal(app.querySelector('[data-icon]'),glyph)
  second.innerHTML='<svg data-icon="browser"></svg>'
  await wait()
  assert.equal(tab.querySelector('[data-session-open]'),app)
  assert.equal(app.children[1],arrow)
  assert.equal(app.querySelector('[data-icon]').dataset.icon,'browser')
  swap.click()
  await wait()
  assert.equal(calls[1][0],'dsh-resource://file/session/id//demo/b.png')
  cleanup.pop()()
  tab=replace('right')
  await wait()
  assert.equal(tab.querySelector('[data-session-open]'),null)
  assert.equal(tab.querySelector('[data-session-swap]'),null)
})
for(const side of [false,true]){
  test('mark effects share the brush, isolate trial clicks and remember the pinned style, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root}=markHarness(t)
    const media={matches:true}
    w.matchMedia=()=>media
    const store=new Map()
    Object.defineProperty(w,'localStorage',{value:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}})
    const get=w.HTMLCanvasElement.prototype.getContext
    w.HTMLCanvasElement.prototype.getContext=function(){
      const ctx=get.call(this)
      ctx.createImageData=(w,h)=>({data:new Uint8ClampedArray(w*h*4)})
      return ctx
    }
    let image
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      image=tab.querySelector('img')
      tab.querySelector('[data-session-mark]').shadowRoot.querySelector('button').click()
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      image=root().querySelector('img.hero')
      root().querySelector('[title="画笔标记"]').click()
    }
    await wait()
    const current=dialog()
    const swatch=current.querySelector('.swatch')
    swatch.click();click('青绿');swatch.click()
    assert.equal(store.get('dsh-file-preview:brush-color'),'#20bc91')
    click('更多操作');click('标记动效')
    const gallery=current.querySelector('.mark-gallery').shadowRoot
    const modes=[...gallery.querySelectorAll('[data-mode]')]
    assert.deepEqual(modes.map(btn=>btn.textContent),['随机','收藏','固定'])
    assert.ok(modes.every(btn=>btn.title.length>5))
    assert.equal(modes[2].getAttribute('aria-pressed'),'true')
    assert.equal(gallery.querySelector('.current .sample').title,'固定并预览液滴 · 星沫')
    assert.equal(gallery.querySelectorAll('.item').length,12)
    modes[1].click()
    assert.ok(gallery.getElementById('try').disabled)
    gallery.querySelectorAll('.love')[9].click()
    assert.equal(gallery.getElementById('try').disabled,false)
    modes[2].click()
    gallery.querySelectorAll('.sample')[10].click()
    const settings=JSON.parse(store.get('dsh-file-preview:mark-effects:v1'))
    assert.deepEqual([settings.mode,settings.pin,settings.fav],[2,10,[9]])
    gallery.getElementById('field').dispatchEvent(new w.PointerEvent('pointerdown',{altKey:true,button:0,bubbles:true,composed:true}))
    gallery.getElementById('close').click()
    assert.equal(dialog(),current)
    assert.equal(current.querySelector('.mark-gallery'),null)
    assert.equal(current.querySelector('main').inert,false)
    click('退出标记')
    assert.equal(dialog(),undefined)
    media.matches=false
    image.dispatchEvent(new w.PointerEvent('pointermove',{clientX:19,clientY:26,altKey:true,bubbles:true,composed:true}))
    const tip=d.querySelector('[data-mark-tip]')||root()?.querySelector('[data-mark-tip]')
    assert.equal(tip.dataset.effect,'10')
    assert.ok(tip.querySelector('canvas.tiny'))
    w.dispatchEvent(new w.KeyboardEvent('keyup',{key:'Alt'}))
    assert.ok(!tip.isConnected)
  })
  test('edit individual marks, preserve selection on undo, and draw across unselected ink, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root}=markHarness(t)
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      tab.querySelector('[data-session-mark]').shadowRoot.querySelector('button').click()
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      root().querySelector('[title="画笔标记"]').click()
    }
    await wait()
    const ui=dialog(),layer=ui.querySelector('canvas+canvas'),left=side?500:0
    for(const el of [layer,ui.querySelector('main'),ui.querySelector('dialog')])
      el.getBoundingClientRect=()=>({left,top:0,width:800,height:450,right:left+800,bottom:450})
    const send=(type,x,y)=>layer.dispatchEvent(new w.PointerEvent('pointer'+type,{
      clientX:left+x,clientY:y,button:0,pointerId:1,bubbles:true,cancelable:true
    }))
    const drag=(x,y,u=x,v=y)=>{send('down',x,y);send('up',u,v)}
    const key=key=>w.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
    const smooth=ui.querySelector('[title=自动平滑]'),fill=ui.querySelector('.fill'),clear=ui.querySelector('[title=清空标记]')
    assert.equal(ui.querySelector('.bar button[title=方框],.bar button[title=画笔]'),null)
    assert.equal(smooth.getAttribute('aria-pressed'),'true')
    smooth.click()
    assert.equal(smooth.getAttribute('aria-pressed'),'false')
    smooth.click()
    send('down',100,100);send('move',250,100);send('move',250,230);send('move',100,230);send('up',104,102)
    drag(180,100)
    assert.equal(fill.disabled,false)
    click('填充')
    assert.equal(fill.getAttribute('aria-pressed'),'true')
    drag(170,160,370,210)
    drag(450,280,500,350)
    key('Escape')
    assert.equal(dialog(),ui)
    assert.equal(fill.getAttribute('aria-pressed'),'false')
    drag(370,220)
    key('Backspace')
    assert.equal(clear.disabled,true)
    click('撤销')
    assert.equal(fill.getAttribute('aria-pressed'),'true')
    click('删除标记')
    assert.equal(clear.disabled,true)
    drag(120,320,330,320)
    drag(150,320,150,150)
    drag(300,320)
    assert.equal(fill.disabled,true)
    key('Delete')
    assert.equal(clear.disabled,false)
    drag(150,190)
    key('Delete')
    assert.equal(clear.disabled,true)
  })
  test('held shape correction, restore, history and pause settings work in place, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root}=markHarness(t)
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      tab.querySelector('[data-session-mark]').shadowRoot.querySelector('button').click()
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      root().querySelector('[title="画笔标记"]').click()
    }
    await wait()
    const ui=dialog(),layer=ui.querySelector('canvas+canvas'),left=side?520:0
    for(const el of [layer,ui.querySelector('main'),ui.querySelector('dialog')])
      el.getBoundingClientRect=()=>new w.DOMRect(left,0,800,450)
    let time=1000
    w.performance.now=()=>time
    const send=(type,x,y)=>layer.dispatchEvent(new w.PointerEvent('pointer'+type,{
      clientX:left+x,clientY:y,button:0,pointerId:1,bubbles:true,cancelable:true
    }))
    const get=label=>ui.querySelector('.menu [title="'+label+'"]')
    const delay=ui.querySelector('.pause input')
    assert.equal(delay.value,'300')
    delay.value='150'
    delay.dispatchEvent(new w.Event('input'))
    assert.ok(get('撤销').disabled&&get('重做').disabled&&get('清空标记').disabled)
    const start=()=>{
      send('down',180,80);send('move',290,310);send('move',60,310);send('move',182,82)
      time+=160
    }
    start();send('up',182,82)
    assert.ok(!get('恢复手绘').hidden)
    assert.ok(!get('撤销').disabled&&get('重做').disabled)
    click('恢复手绘')
    assert.ok(!get('应用识别').hidden)
    click('撤销')
    assert.ok(!get('恢复手绘').hidden&&!get('重做').disabled)
    click('重做')
    assert.ok(!get('应用识别').hidden)
    click('应用识别')
    click('清空标记')
    start();send('move',182,82)
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}))
    send('up',182,82)
    assert.ok(get('恢复手绘').hidden&&!get('清空标记').disabled)
    click('清空标记')
    start();send('move',182,82);send('up',330,80)
    assert.ok(get('恢复手绘').hidden)
    click('自动平滑')
    assert.ok(delay.disabled)
    click('退出标记')
    assert.equal(dialog(),undefined)
  })
  test('multiple crops follow hover, allow multi-select and skip accepted files on retry, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root,target,draft,added}=markHarness(t)
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      tab.querySelector('[data-session-mark]').shadowRoot.querySelector('button').click()
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      root().querySelector('[title="画笔标记"]').click()
    }
    await wait()
    const ui=dialog(),layer=ui.querySelector('canvas+canvas')
    const left=side?600:0,top=side?76:0
    for(const el of [layer,ui.querySelector('main'),ui.querySelector('dialog')])
      el.getBoundingClientRect=()=>({left,top,width:800,height:450,right:left+800,bottom:top+450})
    const send=(type,x,y,shiftKey=false)=>layer.dispatchEvent(new w.PointerEvent('pointer'+type,{
      clientX:left+x,clientY:top+y,button:0,pointerId:1,bubbles:true,shiftKey,cancelable:true
    }))
    const paint=()=>new Promise(resolve=>w.requestAnimationFrame(resolve))
    let time=1000
    w.performance.now=()=>time
    const rect=(x,y,r,b)=>{
      send('down',x,y);time+=280;send('up',r,b)
      click('切换为截图')
    }
    send('down',100,385);send('up',500,385)
    rect(50,45,230,165)
    rect(155,110,395,270)
    rect(480,120,600,290)
    const batch=ui.querySelector('.batch')
    assert.equal(batch.textContent,'全部加入 3')
    click('撤销')
    assert.equal(batch.textContent,'全部加入 2')
    click('重做')
    assert.equal(batch.textContent,'全部加入 3')
    send('move',255,385)
    await paint()
    assert.equal(layer.title,'')
    const plus=async(x,y,shift=false)=>{
      send('move',x,y);await paint();await paint()
      assert.match(layer.title,/加入/)
      send('down',x,y,shift);send('up',x,y,shift)
      await paint()
    }
    await plus(207,68,true)
    await plus(577,143)
    assert.equal(batch.textContent,'加入所选 2')
    assert.equal(added.length,0)
    const sizes=[]
    w.HTMLCanvasElement.prototype.toBlob=function(fn){sizes.push([this.width,this.height]);fn(new w.Blob(['png']))}
    let attempt=0
    target.addEventListener('paste',()=>{
      if(++attempt!==2)draft.attachmentIds=[...draft.attachmentIds,'png'+attempt]
    })
    batch.click();await wait()
    assert.deepEqual(draft.attachmentIds,['old','png1'])
    assert.equal(batch.textContent,'加入所选 1')
    assert.match(ui.querySelector('[role=status]').textContent,/已加入 1 张/)
    batch.click();await wait()
    assert.equal(batch.textContent,'加入剩余 1')
    await plus(372,133)
    await wait()
    assert.deepEqual(draft.attachmentIds,['old','png1','png3','png4'])
    assert.deepEqual(sizes,[[360,240],[240,340],[240,340],[480,320]])
    assert.deepEqual(added.map(file=>file.name),[1,3,3,2].map(i=>'b-标记-'+i+'.png'))
    assert.equal(dialog(),undefined)
  })
  test('Option entry waits for a stroke, right drag edits it, hold creates a crop and pulling back cancels, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root,target,draft}=markHarness(t)
    let image
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      image=tab.querySelector('img')
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      image=root().querySelector('#stage .current img.hero')
    }
    const left=side?687:0,top=side?76:0
    const bounds=()=>({left,top,width:800,height:450,bottom:top+450,right:left+800})
    image.getBoundingClientRect=bounds
    let time=1000
    w.performance.now=()=>time
    const pointer=(el,type,x,y,button=0,altKey=false)=>el.dispatchEvent(new w.PointerEvent('pointer'+type,{
      clientX:x+left,clientY:y+top,pointerId:1,button,altKey,bubbles:true,composed:true,cancelable:true
    }))
    pointer(image,'move',100,85)
    const dot=()=>d.querySelector('[data-mark-tip]')||root()?.querySelector('[data-mark-tip]')
    const option=down=>w.dispatchEvent(new w.KeyboardEvent(down?'keydown':'keyup',{key:'Alt',altKey:down}))
    option(true)
    assert.equal(dot().tagName,'SPAN')
    assert.equal(dot().childElementCount,0)
    assert.equal(dot().style.left,left+100+'px')
    assert.equal(dot().style.top,top+85+'px')
    option(false)
    assert.ok(!dot())
    pointer(image,'move',100,85,0,true)
    assert.equal(dialog(),undefined)
    pointer(image,'down',100,85,0,true)
    await wait()
    const ui=dialog(),layer=ui.querySelector('canvas+canvas')
    assert.ok(ui.querySelector('dialog.ready.first-stroke'))
    pointer(image,'up',100,85)
    assert.equal(ui.querySelector('dialog.first-stroke'),null)
    for(const el of [layer,ui.querySelector('dialog'),ui.querySelector('main')])el.getBoundingClientRect=bounds
    const undo=ui.querySelector('[title=撤销]')
    assert.equal(undo.disabled,true)
    const swatch=ui.querySelector('.swatch')
    const toggleMix=async child=>{
      const el=swatch.querySelector(child)
      pointer(el,'down',20,150)
      pointer(el,'up',20,150)
      el.click()
      await new Promise(resolve=>w.requestAnimationFrame(resolve))
    }
    await toggleMix('b')
    assert.equal(ui.querySelector('#mix').hidden,false)
    assert.equal(swatch.getAttribute('aria-expanded'),'true')
    click('蓝')
    await toggleMix('small')
    assert.equal(ui.querySelector('#mix').hidden,true)
    assert.equal(swatch.getAttribute('aria-expanded'),'false')
    assert.equal(swatch.style.getPropertyValue('--paint'),'#2064fa')
    assert.equal(undo.disabled,true)
    pointer(layer,'down',100,85)
    pointer(layer,'up',280,85)
    assert.equal(undo.disabled,false)
    const tone=()=>ui.querySelector('.swatch').style.getPropertyValue('--paint')
    const start=tone()
    pointer(layer,'down',150,85,2)
    layer.dispatchEvent(new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}))
    assert.equal(ui.querySelector('.menu').hidden,true)
    pointer(layer,'move',210,53,2)
    assert.notEqual(tone(),start)
    assert.equal(ui.querySelector('.swatch small').textContent,'8 px')
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}))
    assert.equal(tone(),start)
    pointer(layer,'down',150,85,2)
    pointer(layer,'up',210,53,2)
    click('撤销')
    assert.equal(undo.disabled,false)
    click('撤销')
    assert.equal(undo.disabled,true)
    // Re-aim the same arrow twice, even with freehand smoothing disabled.
    click('自动平滑')
    pointer(layer,'down',300,80)
    pointer(layer,'move',500,80)
    time+=310
    pointer(layer,'move',120,240)
    pointer(layer,'up',300,320)
    pointer(layer,'down',300,190)
    pointer(layer,'up',300,190)
    assert.equal(ui.querySelector('.fill').disabled,true)
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Delete'}))
    assert.equal(ui.querySelector('[title=清空标记]').disabled,true)
    click('自动平滑')
    pointer(layer,'down',110,120,2)
    pointer(layer,'up',110,120,2)
    // Some platforms deliver contextmenu after pointerup.
    layer.dispatchEvent(new w.MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}))
    await new Promise(resolve=>w.requestAnimationFrame(resolve))
    assert.equal(ui.querySelector('#mix').hidden,false)
    assert.equal(ui.querySelector('.menu').hidden,true)
    layer.dispatchEvent(new w.WheelEvent('wheel',{altKey:true,deltaY:-100,bubbles:true,cancelable:true}))
    assert.equal(ui.querySelector('#mix').hidden,false)
    assert.equal(ui.querySelector('[title=自动平滑]').getAttribute('aria-pressed'),'true')
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}))
    pointer(layer,'down',100,120)
    time+=280
    pointer(layer,'up',300,240)
    const paint=()=>new Promise(resolve=>w.requestAnimationFrame(resolve))
    await paint()
    const mode=ui.querySelector('#mode')
    assert.equal(mode.hidden,false)
    const scroll=(el,deltaY,opts={})=>el.dispatchEvent(new w.WheelEvent('wheel',{
      deltaY,clientX:left+180,clientY:top+165,bubbles:true,cancelable:true,...opts
    }))
    const size=()=>ui.querySelector('.measure').textContent
    assert.equal(scroll(layer,80),false)
    assert.equal(size(),'400 × 240')
    assert.equal(scroll(layer,16),false)
    click('撤销')
    assert.equal(size(),'')
    click('重做')
    assert.equal(size(),'400 × 240')
    assert.equal(scroll(mode,-65,{altKey:true}),true)
    assert.equal(size(),'400 × 240')
    assert.equal(scroll(mode,-65),false)
    assert.equal(size(),'')
    ui.querySelector('#asCrop').click()
    await paint()
    assert.equal(ui.querySelector('.measure').textContent,'400 × 240')
    // The handle is inside the hovered screenshot, away from its resize corner.
    pointer(layer,'down',277,143)
    pointer(layer,'move',415,245)
    pointer(layer,'up',280,145)
    time+=300
    await paint()
    assert.deepEqual(draft.attachmentIds,['old'])
    target.addEventListener('paste',()=>draft.attachmentIds=[...draft.attachmentIds,'clipped'])
    pointer(layer,'down',277,143)
    pointer(layer,'up',277,143)
    await wait()
    assert.deepEqual(draft.attachmentIds,['old','clipped'])
    assert.equal(dialog(),undefined)
    assert.ok(image.isConnected)
  })
  test('Option wheel never starts or switches tools, only More opens actions, crop and cancel preserve the preview, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root,target,draft}=markHarness(t)
    let image
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      image=tab.querySelector('img')
    }else{
      point(d.querySelector('span'));space()
      root().querySelectorAll('.thumb')[2].click()
      await wait()
      image=root().querySelector('#stage .current img.hero')
    }
    const port=image.parentElement
    port.scrollLeft=34;port.scrollTop=48
    image.style.cursor=side?'grabbing':'grab'
    image.style.transform='scale(2)'
    const snapshot=()=>[port.scrollLeft,port.scrollTop,image.style.cssText,image.src]
    const original=snapshot()
    const event={bubbles:true,composed:true,cancelable:true,altKey:true,clientX:10,clientY:10}
    const wheel=el=>el.dispatchEvent(new w.WheelEvent('wheel',{...event,deltaY:100}))
    const right=el=>el.dispatchEvent(new w.MouseEvent('contextmenu',{...event,altKey:false,button:2}))
    const smooth=()=>dialog().querySelector('[title=自动平滑]').getAttribute('aria-pressed')
    image.dispatchEvent(new w.WheelEvent('wheel',{...event,altKey:false,deltaY:20}))
    assert.equal(dialog(),undefined)
    assert.equal(wheel(image),true)
    assert.equal(dialog(),undefined)
    image.dispatchEvent(new w.PointerEvent('pointerdown',{...event,pointerId:1}))
    image.dispatchEvent(new w.PointerEvent('pointerup',{...event,pointerId:1}))
    await wait()
    const layer=dialog().querySelector('canvas+canvas')
    assert.equal(dialog().querySelector('dialog').classList.contains('side'),side)
    assert.equal(wheel(layer),true)
    assert.equal(smooth(),'true')
    click('自动平滑')
    assert.equal(wheel(layer),true)
    assert.equal(smooth(),'false')
    let time=1000
    w.performance.now=()=>time
    layer.getBoundingClientRect=()=>({left:0,top:0,width:800,height:450})
    const pointer=(x,y)=>({pointerId:1,button:0,clientX:x,clientY:y,preventDefault(){}})
    layer.onpointerdown(pointer(30,40))
    time+=280
    layer.onpointermove(pointer(180,140))
    const scroll=deltaY=>layer.dispatchEvent(new w.WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}))
    assert.equal(scroll(90),false)
    layer.onpointerup(pointer(180,140))
    assert.equal(dialog().querySelector('.measure').textContent,'300 × 200')
    click('切换为方框')
    click('切换为截图')
    layer.onpointerdown(pointer(180,140))
    layer.onpointerup(pointer(200,160))
    const size=()=>dialog().querySelector('.measure').textContent
    assert.equal(size(),'340 × 240')
    click('撤销')
    assert.equal(size(),'300 × 200')
    click('重做')
    assert.equal(smooth(),'false')
    layer.onpointerdown(pointer(70,80))
    layer.onpointerup(pointer(150,130))
    let exported
    w.HTMLCanvasElement.prototype.toBlob=function(fn){exported=[this.width,this.height];fn(new w.Blob(['png']))}
    target.addEventListener('paste',()=>draft.attachmentIds=[...draft.attachmentIds,'crop'])
    assert.equal(right(layer),false)
    assert.equal(right(dialog().querySelector('main')),false)
    assert.equal(dialog().querySelector('[role=menu]').hidden,true)
    click('更多操作')
    assert.equal(dialog().querySelector('[role=menu]').hidden,false)
    click('添加到对话')
    await wait()
    assert.deepEqual(exported,[340,240])
    assert.deepEqual(draft.attachmentIds,['old','crop'])
    assert.equal(dialog(),undefined)
    assert.deepEqual(snapshot(),original)
    // Release before the async capture finishes. Neither endpoint may be lost.
    image.dispatchEvent(new w.PointerEvent('pointerdown',{...event,pointerId:2}))
    image.dispatchEvent(new w.PointerEvent('pointerup',{...event,pointerId:2,altKey:false,clientX:36}))
    await wait()
    assert.equal(smooth(),'false')
    assert.equal(dialog().querySelector('[title=撤销]').disabled,false)
    assert.equal(dialog().querySelector('.selection').hidden,true)
    right(dialog().querySelector('canvas+canvas'))
    assert.equal(dialog().querySelector('[role=menu]').hidden,true)
    // Option alone temporarily restores the pointer. Only the next
    // primary click exits, even with existing marks.
    const canvas=dialog().querySelector('canvas+canvas')
    const paint=()=>new Promise(resolve=>w.requestAnimationFrame(resolve))
    const option=held=>w.dispatchEvent(new w.KeyboardEvent(held?'keydown':'keyup',{key:'Alt',altKey:held}))
    option(true)
    await paint()
    assert.equal(canvas.style.cursor,image.style.cursor)
    assert.ok(dialog().querySelector('[data-mark-tip]'))
    option(false)
    assert.equal(dialog().querySelector('[data-mark-tip]'),null)
    await paint()
    assert.equal(dialog().querySelector('[title=撤销]').disabled,false)
    option(true)
    canvas.dispatchEvent(new w.PointerEvent('pointerdown',{...event,pointerId:3,button:0}))
    canvas.dispatchEvent(new w.PointerEvent('pointermove',{...event,pointerId:3,clientX:100}))
    canvas.dispatchEvent(new w.PointerEvent('pointerup',{...event,pointerId:3,button:0}))
    assert.equal(dialog().querySelector('[title=撤销]').disabled,false)
    for(const type of ['pointerdown','pointerup']){
      assert.equal(canvas.dispatchEvent(new w.PointerEvent(type,{...event,pointerId:3,button:0})),false)
    }
    assert.equal(dialog(),undefined)
    option(false)
    for(const type of ['pointerdown','pointerup'])
      image.dispatchEvent(new w.PointerEvent(type,{...event,pointerId:4,button:0}))
    await wait()
    assert.equal(dialog().querySelector('[title=撤销]').disabled,true)
    click('更多操作')
    for(const label of ['取消','放大','缩小','适应窗口'])
      assert.equal(dialog().querySelector('.menu [title="'+label+'"]'),null)
    click('退出标记')
    assert.equal(dialog(),undefined)
    assert.equal(image.isConnected,true)
    assert.deepEqual(snapshot(),original)
    assert.deepEqual(draft.attachmentIds,['old','crop'])
  })
  test('mark zoom survives scrollbar changes and resizing until fit is restored, sidebar='+side,async t=>{
    const {w,d,mountNative,dialog,click,point,space,root}=markHarness(t)
    let notify,viewportWidth=680
    w.ResizeObserver=class{
      constructor(fn){this.fn=fn}
      observe(node){
        if(node.localName==='img')notify=this.fn
      }
      disconnect(){}
    }
    w.HTMLElement.prototype.getBoundingClientRect=function(){
      const width=this.localName==='img'?viewportWidth-24:viewportWidth
      return {left:0,top:0,right:width,bottom:600,width,height:600}
    }
    if(side){
      const tab=mountNative('/demo/b.png')
      tab.querySelector('article').innerHTML='<div data-image-preview><img></div>'
      await wait()
      tab.querySelector('[data-session-mark]').shadowRoot.querySelector('button').click()
    }else{
      point(d.querySelector('span'));space()
      const viewer=root()
      viewer.querySelectorAll('.thumb')[2].click()
      await wait()
      viewer.querySelector('[title="画笔标记"]').click()
    }
    await wait()
    const main=dialog().querySelector('main'),figure=main.querySelector('figure')
    let bar=0
    Object.defineProperty(main,'clientWidth',{get:()=>viewportWidth-bar})
    const width=()=>parseFloat(figure.style.width)
    assert.equal(width(),656)
    figure.dispatchEvent(new w.WheelEvent('wheel',{deltaY:-120,metaKey:true,bubbles:true,cancelable:true}))
    const enlarged=width()
    assert.ok(enlarged>656)
    bar=16
    main.scrollLeft=64
    notify()
    assert.equal(width(),enlarged)
    assert.equal(main.scrollLeft,64)
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'=',metaKey:true}))
    const manual=width()
    assert.ok(manual>enlarged)
    viewportWidth=540
    notify()
    assert.equal(width(),manual)
    w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'0',metaKey:true}))
    assert.equal(width(),516)
    bar=0
    viewportWidth=600
    notify()
    assert.equal(width(),576)
  })
}
test('middle drag pans a marked image while zooming without creating a stroke or clearing redo',async t=>{
  const {d,w,point,space,root,dialog}=markHarness(t)
  point(d.querySelector('span'));space()
  const viewer=root()
  viewer.querySelectorAll('.thumb')[2].click()
  await wait()
  viewer.querySelector('[title="画笔标记"]').click()
  await wait()
  const layer=dialog().querySelector('canvas+canvas'),main=layer.closest('main')
  const undo=dialog().querySelector('[title="撤销"]'),redo=dialog().querySelector('[title="重做"]')
  const pointer=(x,y,button=1)=>({pointerId:4,button,clientX:x,clientY:y,preventDefault(){}})
  const wheel=opts=>layer.dispatchEvent(new w.WheelEvent('wheel',{deltaY:-200,bubbles:true,cancelable:true,...opts}))
  const width=()=>parseFloat(layer.parentElement.style.width)
  const fit=width()
  assert.equal(wheel({}),true)
  assert.equal(wheel({metaKey:true}),false)
  assert.ok(width()>fit)
  layer.onpointerdown(pointer(60,60,0))
  layer.onpointerup(pointer(80,80,0))
  undo.click()
  layer.onpointerdown(pointer(200,200))
  assert.ok(main.classList.contains('pan'))
  const x=main.scrollLeft,y=main.scrollTop
  layer.onpointermove(pointer(125,150))
  assert.deepEqual([main.scrollLeft-x,main.scrollTop-y],[75,50])
  const before=width()
  assert.equal(wheel({metaKey:true}),false)
  assert.ok(width()>before)
  const next=main.scrollLeft
  layer.onpointerup(pointer(105,150))
  assert.equal(main.scrollLeft-next,20)
  assert.ok(!main.classList.contains('pan'))
  assert.ok(undo.disabled&&!redo.disabled)
  layer.onpointerdown(pointer(100,100))
  layer.onpointercancel(pointer(100,100))
  assert.ok(!main.classList.contains('pan'))
  layer.onpointerdown(pointer(60,60,0))
  layer.onpointerup(pointer(80,80,0))
  assert.ok(!undo.disabled&&redo.disabled)
})
test('fullscreen marking keeps original resolution, retries refused paste and appends to the exact draft only',async t=>{
  const {d,point,space,root,dialog,click,draft,added,target}=markHarness(t)
  point(d.querySelector('span'));space()
  const viewer=root()
  viewer.querySelectorAll('.thumb')[2].click()
  await wait()
  const mark=viewer.querySelector('[title="画笔标记"]')
  assert.equal(mark.hidden,false)
  mark.click()
  await wait()
  const layer=dialog().querySelector('canvas+canvas')
  assert.deepEqual([layer.width,layer.height],[1600,900])
  space()
  assert.ok(viewer.host.isConnected)
  target.addEventListener('paste',e=>e.preventDefault())
  click('添加到对话')
  await wait()
  assert.match(dialog().querySelector('[role=status]').textContent,/未添加/)
  assert.ok(viewer.host.isConnected)
  assert.equal(added[0].name,'b-标记.png')
  assert.equal(added[0].type,'image/png')
  target.addEventListener('paste',()=>draft.attachmentIds=[...draft.attachmentIds,'new'])
  click('添加到对话')
  await wait()
  assert.deepEqual(draft.attachmentIds,['old','new'])
  assert.equal(target.textContent,'已有草稿')
  assert.equal(dialog(),undefined)
  assert.equal(viewer.host.isConnected,true)
  assert.equal(viewer.querySelector('#stage .current img').alt,'b.png')
})
test('sidebar marking handles reversible clear, exits immediately and never falls back to another session',async t=>{
  const {mountNative,dialog,click,target,added,w}=markHarness(t)
  const tab=mountNative('/demo/b.png')
  const surface=tab.querySelector('article')
  surface.innerHTML='<div data-image-preview><img></div>'
  await wait()
  const tool=[...tab.querySelectorAll('header span')].map(el=>el.shadowRoot?.querySelector('[title="画笔标记"]')).find(Boolean)
  tool.click()
  await wait()
  const layer=dialog().querySelector('canvas+canvas')
  layer.onpointerdown({pointerId:1,button:0,clientX:10,clientY:10,preventDefault(){}})
  layer.onpointerup({pointerId:1,clientX:50,clientY:30})
  const clear=dialog().querySelector('[title="清空标记"]')
  assert.equal(clear.disabled,false)
  clear.click()
  assert.equal(clear.disabled,true)
  click('撤销')
  assert.equal(clear.disabled,false)
  click('重做')
  assert.equal(clear.disabled,true)
  click('撤销')
  target.remove()
  click('添加到对话')
  await wait()
  assert.match(dialog().querySelector('[role=status]').textContent,/原会话/)
  assert.equal(added.length,0)
  dialog().querySelector('dialog').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(dialog(),undefined)
  tool.click()
  await wait()
  const fresh=dialog().querySelector('canvas+canvas')
  fresh.onpointerdown({pointerId:2,button:0,clientX:12,clientY:13,preventDefault(){}})
  fresh.onpointerup({pointerId:2,clientX:40,clientY:30})
  click('退出标记')
  assert.equal(dialog(),undefined)
  assert.ok(surface.isConnected)
})
test('native PDF marks the most visible page in the actual scrollport and refuses an unpainted page',async t=>{
  const {mountNative,dialog,click}=markHarness(t)
  const tab=mountNative('/demo/report.pdf')
  tab.querySelector('article').innerHTML='<div data-document-zoom-scrollport><section data-pdf-preview><div data-pdf-page="1"><canvas></canvas></div><div data-pdf-page="2"><canvas width="500" height="700"></canvas></div></section></div>'
  const [a,b]=tab.querySelectorAll('[data-pdf-page]')
  for(const [el,top,bottom] of [[a,-85,15],[b,20,120],[a.parentNode,-85,120]]){
    el.getBoundingClientRect=()=>({left:0,right:70,top,bottom})
  }
  await wait()
  const tool=tab.querySelector('header span').shadowRoot.querySelector('button')
  tool.click()
  await wait()
  assert.equal(dialog().querySelector('strong').textContent,'report-第2页-标记.png')
  assert.equal(dialog().querySelector('canvas').height,700)
  click('退出标记')
  b.replaceChildren()
  tool.click()
  await wait()
  assert.match(dialog().querySelector('main').textContent,/还未绘制/)
  assert.equal(dialog().querySelector('[title="添加到对话"]').disabled,true)
})
test('native long text captures the parent viewport at its current scroll offset',async t=>{
  const {mountNative,dialog,w}=markHarness(t)
  const tab=mountNative('/demo/long.txt')
  const article=tab.querySelector('article')
  article.dataset.textpreviewBody=''
  article.innerHTML='<div data-textpreview-plain><pre data-textpreview-page="1"><div>offscreen</div><div>current</div></pre></div>'
  const doc=article.firstChild,pre=doc.firstChild
  Object.defineProperty(doc,'clientHeight',{value:25000})
  for(const [node,top,bottom] of [[article,10,310],[doc,-990,24010],[pre,-990,24010],
    [pre.firstChild,-990,-970],[pre.lastChild,20,50]]){
    node.getBoundingClientRect=()=>({left:0,right:400,top,bottom,width:400,height:bottom-top})
  }
  let svg
  w.Image=class{async decode(){svg=decodeURIComponent(this.src)}}
  await wait()
  tab.querySelector('header span').shadowRoot.querySelector('button').click()
  await wait()
  assert.equal(dialog().querySelector('canvas').height,600)
  assert.match(svg,/top: -1000px/)
  assert.match(svg,/current/)
  assert.doesNotMatch(svg,/offscreen/)
})

function htmlPort(w,frame,gestures){
  let channel
  w.MessageChannel=class{
    constructor(){
      channel=this
      this.port1={close:()=>this.closed=true,postMessage:value=>this.editing=value}
      this.port2={}
    }
  }
  w.ImageBitmap=class{
    constructor(width=800,height=500){this.width=width;this.height=height}
    close(){this.closed=true}
  }
  const requests=[]
  Object.defineProperty(frame,'contentWindow',{value:{postMessage(message,target,ports){
    if(gestures&&message==='dsh:mark-port'){
      gestures.push(channel)
      return
    }
    assert.equal(message,'dsh-file-preview:snapshot')
    assert.equal(target,'*')
    assert.equal(ports[0],channel.port2)
    requests.push(channel)
  }}})
  return requests
}

test('live HTML forwards a quick Option stroke during capture and ignores page output commands',async t=>{
  const {root,w}=showText(t,'page.html','<input value="initial">')
  await wait()
  const viewer=root(),frame=viewer.querySelector('iframe'),gestures=[]
  const requests=htmlPort(w,frame,gestures)
  frame.dispatchEvent(new w.Event('load'))
  const editor=()=>viewer.querySelector('[data-preview-mark]')?.shadowRoot
  const relay=type=>gestures[0].port1.onmessage({data:{type,button:0,pointerId:1,clientX:type==='pointerdown'?5:30,clientY:20}})
  relay('pointerdown')
  relay('pointermove')
  relay('pointerup')
  assert.equal(gestures[0].editing,true)
  requests[0].port1.onmessage({data:{bitmap:new w.ImageBitmap()}})
  await wait()
  const undo=editor().querySelector('[title=撤销]')
  assert.equal(undo.disabled,false)
  relay('add')
  relay('cancel')
  assert.ok(editor())
  relay('undo')
  assert.equal(undo.disabled,true)
  relay('escape')
  assert.equal(editor(),undefined)
  assert.equal(gestures[0].editing,false)
  assert.equal(viewer.querySelector('iframe'),frame)
  // A stale frame cannot request capture through the old wheel message.
  gestures[0].port1.onmessage({data:{type:'wheel',deltaY:100,clientX:15,clientY:15}})
  assert.equal(editor(),undefined)
  assert.equal(requests.length,1)
  // Keep an immediate stroke after button entry while the bitmap is in transit.
  viewer.querySelector('[title="画笔标记"]').click()
  const overlay=editor().querySelector('dialog')
  for(const [type,x] of [['pointerdown',10],['pointerup',45]]){
    overlay.dispatchEvent(new w.PointerEvent(type,{pointerId:3,clientX:x,clientY:x,composed:true,bubbles:true}))
  }
  requests[1].port1.onmessage({data:{bitmap:new w.ImageBitmap()}})
  await wait()
  assert.equal(editor().querySelector('[title=自动平滑]').getAttribute('aria-pressed'),'true')
  assert.equal(editor().querySelector('[title=撤销]').disabled,false)
  editor().querySelector('[title=退出标记]').click()
  relay('escape')
  assert.equal(viewer.host.isConnected,true)
})

test('fullscreen HTML uses a per-click bitmap port and leaves the live frame intact on exit or cancellation',async t=>{
  const {root,d,w}=showText(t,'page.html','<input value="initial">')
  await wait()
  const viewer=root(),frame=viewer.querySelector('iframe')
  frame.dispatchEvent(new w.Event('load'))
  const requests=htmlPort(w,frame)
  const src=frame.srcdoc
  const editor=()=>viewer.querySelector('[data-preview-mark]')?.shadowRoot
  const pen=viewer.querySelector('[title="画笔标记"]')
  assert.ok(!pen.hidden)
  pen.click()
  const bitmap=new w.ImageBitmap()
  requests[0].port1.onmessage({data:{bitmap}})
  await wait()
  assert.ok(bitmap.closed&&requests[0].closed)
  assert.equal(editor().querySelector('canvas').width,800)
  editor().querySelector('[title="退出标记"]').click()
  assert.equal(viewer.querySelector('iframe'),frame)
  assert.equal(frame.srcdoc,src)
  pen.click()
  const oversized=new w.ImageBitmap(9000,3000)
  requests[1].port1.onmessage({data:{bitmap:oversized}})
  await wait()
  assert.ok(oversized.closed)
  assert.equal(editor().querySelector('canvas'),null)
  assert.ok(editor().querySelector('[title="添加到对话"]').disabled)
  editor().querySelector('[title="退出标记"]').click()
  pen.click()
  editor().querySelector('[title="退出标记"]').click()
  assert.ok(requests[2].closed)
  assert.equal(editor(),undefined)
  assert.equal(viewer.querySelector('iframe'),frame)
})

for(const interactive of [false,true]){
  test('direct sidebar HTML preserves the host script setting and offers marking, interactive='+interactive,async t=>{
    const {w,d,workspace,tabHost,slots,definitions,mountNative}=harness(t)
    const tab=mountNative('/demo/draft 1.html')
    tab.querySelector('article').append(tabHost)
    tabHost.dataset.sessionDocument=''
    const definition=definitions.find(def=>def.extensions.includes('html'))
    const events=[]
    const address='dsh-resource://file/session/id//demo/draft%201.html'
    workspace.readBytes=()=>({ok:true,value:{version:'current',data:new TextEncoder().encode('<script>window.ran=true</script><div>display</div>')}})
    slots[definition.id]({
      useTabInfo:()=>({tab:{id:'tab',contentId:address,signal:new w.AbortController().signal}}),
      actions:{selected:()=>events.push('native')},
      useInteractivePreview:fn=>fn(interactive),resourceAddress:address,
      content:{kind:'renderer',revision:0,loaded:v=>events.push(v),failed:()=>events.push('error')}
    })
    await wait()
    const frame=tabHost.shadowRoot.querySelector('iframe')
    assert.equal(frame.getAttribute('sandbox'),interactive?'allow-scripts':'allow-same-origin')
    assert.equal(frame.srcdoc.includes('window.ran=true'),interactive)
    frame.dispatchEvent(new w.Event('load'))
    await wait()
    const pen=[...tab.querySelectorAll('header span')].map(el=>el.shadowRoot?.querySelector('[title="画笔标记"]')).find(Boolean)
    assert.ok(pen)
    if(interactive){
      const requests=htmlPort(w,frame)
      pen.click()
      requests[0].port1.onmessage({data:{bitmap:new w.ImageBitmap()}})
      await wait()
      const editor=d.querySelector('[data-preview-mark]').shadowRoot
      assert.ok(editor.querySelector('canvas'))
      editor.querySelector('[title="退出标记"]').click()
      assert.equal(tabHost.shadowRoot.querySelector('iframe'),frame)
    }
    assert.deepEqual(events,['current'])
  })
}

test('HTML snapshot serializes current form and scroll state without mutating the document or exposing password values',async t=>{
  const {w,root}=showText(t,'sample.html','<main>page</main>')
  await wait()
  const boot=root().querySelector('iframe').srcdoc.match(/<script>([\s\S]*?)<\/script>/)[1]
  const dom=new JSDOM('<!doctype html><body><input value="old"><input type="password" value="secret"><input type="checkbox"><select><option>A</option><option>B</option></select><section><div>row</div></section></body>',{runScripts:'outside-only'})
  const win=dom.window,doc=win.document
  t.after(()=>win.close())
  doc.getAnimations=()=>[]
  win.HTMLCanvasElement.prototype.getContext=()=>({drawImage(){}})
  let svg
  win.HTMLImageElement.prototype.decode=async function(){svg=decodeURIComponent(this.src)}
  const bitmap={}
  win.createImageBitmap=async()=>bitmap
  win.eval(boot)
  const input=doc.querySelector('input'),section=doc.querySelector('section')
  input.value='edited'
  doc.querySelector('[type=checkbox]').checked=true
  doc.querySelector('select').selectedIndex=1
  section.scrollTop=80
  win.scrollY=140
  const before=doc.body.innerHTML
  const replies=[]
  const request=source=>win.dispatchEvent(new win.MessageEvent('message',{
    source,data:'dsh-file-preview:snapshot',ports:[{postMessage:data=>replies.push(data),close(){}}]
  }))
  request(w)
  await wait()
  assert.equal(replies.length,0)
  request(win.parent)
  await wait()
  assert.equal(replies[0].bitmap,bitmap)
  assert.match(svg,/value="edited"/)
  assert.match(svg,/checked=""/)
  assert.match(svg,/selected="">B/)
  assert.match(svg,/top: -140px/)
  assert.match(svg,/translate: 0px -80px/)
  assert.doesNotMatch(svg,/secret/)
  assert.equal(doc.body.innerHTML,before)
  assert.equal(section.scrollTop,80)
  assert.equal(input.value,'edited')
})

test('confirmed sidebar HTML attachment follows the host script toggle and retains the pen in static mode',async t=>{
  const entries=filesForSwitching()
  entries[0].event.data.content[0].attachment.name='form.html'
  let enabled=true,change
  const {mount,tabHost,binding,w}=harness(t,entries,{},{
    setup(ctx,services){
      services.configForms={developerTools:{enabled:{
        getSnapshot:()=>enabled,subscribe:fn=>{change=fn;return ()=>{change=null}}
      }}}
    }
  })
  binding.session.readAttachment=()=>({ok:true,value:{data:new TextEncoder().encode('<script>window.ran=true</script><input>')}})
  mount()
  await wait()
  const root=tabHost.shadowRoot
  const frame=root.querySelector('iframe')
  assert.equal(frame.getAttribute('sandbox'),'allow-scripts')
  assert.match(frame.srcdoc,/dsh-file-preview:snapshot/)
  frame.dispatchEvent(new w.Event('load'))
  const pen=root.querySelector('[title="画笔标记"]')
  assert.equal(root.getElementById('expand').nextElementSibling,pen)
  assert.equal(pen.getAttribute('aria-disabled'),'false')
  enabled=false
  change()
  assert.equal(pen.hidden,false)
  assert.equal(pen.getAttribute('aria-disabled'),'true')
  await wait()
  const replacement=root.querySelector('.pending iframe')
  assert.equal(replacement.getAttribute('sandbox'),'allow-same-origin')
  assert.doesNotMatch(replacement.srcdoc,/window.ran=true/)
  replacement.dispatchEvent(new w.Event('load'))
  assert.equal(root.querySelector('[title="画笔标记"]'),pen)
  assert.equal(pen.getAttribute('aria-disabled'),'false')
  assert.equal(frame.isConnected,false)
})

function composerHarness(t){
  const store=new Map(),released=[],published=[]
  let input
  const env=markHarness(t,(services,w,draft,scope)=>{
    const image=(id,file)=>{
      const a={kind:'image',id,file,previewUrl:'blob:'+id}
      store.set(id,a)
      return a
    }
    for(const id of ['first','second'])image(id,new w.File(['old'],id+'.jpg',{type:'image/jpeg'}))
    store.set('doc',{kind:'file',id:'doc'})
    Object.assign(draft,{attachmentIds:['first','doc','second'],phase:'plain',draft:'已有草稿'})
    input={state:{getSnapshot:()=>draft},attachmentIds:draft.attachmentIds,publish(){
      draft.attachmentIds=this.attachmentIds
      published.push([...this.attachmentIds])
    }}
    services.conversation={
      input:{for(ctx){assert.equal(ctx,scope);return input}},
      resolveDraftAttachments:ids=>ids.map(id=>store.get(id)).filter(Boolean),
      createDrafts(id,files,upload){
        assert.equal(id,'id')
        assert.equal(upload,true)
        return files.map(file=>image('edited'+published.length,file))
      },
      releaseDraftAttachment(id){released.push(id);store.delete(id)}
    }
  })
  env.binding.session.getSnapshot=()=>({subagent:null})
  const card=env.target.parentElement
  card.dataset.composerSession='id'
  card.insertAdjacentHTML('afterbegin','<button aria-busy="false"><img src="blob:first"></button><button aria-busy="true"><img src="blob:second"></button>')
  env.target.addEventListener('paste',()=>{
    const file=env.added.at(-1),id='crop'+env.added.length
    store.set(id,{kind:'image',id,file,previewUrl:'blob:'+id})
    input.attachmentIds=[...input.attachmentIds,id]
    input.publish()
  })
  const open=async()=>{
    card.querySelectorAll('img')[1].click()
    await wait()
  }
  const mark=async()=>{
    env.root().querySelector('[title="画笔标记"]').click()
    await wait()
    const ui=env.dialog(),layer=ui.querySelector('canvas+canvas')
    for(const el of [layer,ui.querySelector('main'),ui.querySelector('dialog')])
      el.getBoundingClientRect=()=>({left:0,top:0,width:800,height:450,right:800,bottom:450})
    const point=(x,y)=>({pointerId:1,button:0,clientX:x,clientY:y,preventDefault(){}})
    return (x,y,hold=false)=>{
      let time=1000
      env.w.performance.now=()=>time
      layer.onpointerdown(point(x,y))
      if(hold)time+=280
      layer.onpointerup(point(x+180,y+110))
    }
  }
  return {...env,store,released,published,input,open,mark}
}
async function hoverDraftAction(env,x,y,label){
  const layer=env.dialog().querySelector('canvas+canvas')
  const point={pointerId:1,button:0,clientX:x,clientY:y,preventDefault(){}}
  layer.onpointermove(point)
  for(let i=0;i<2;i++)await new Promise(resolve=>env.w.requestAnimationFrame(resolve))
  assert.match(layer.title,label)
  layer.onpointerdown(point)
  layer.onpointerup(point)
  await wait()
}
test('composer gallery discards on exit and saves only the marked slot with no confirmation',async t=>{
  const {w,root,target,dialog,click,draft,added,open,mark,store,published,released}=composerHarness(t)
  await open()
  const viewer=root(),cells=viewer.querySelectorAll('.thumb')
  assert.equal(cells.length,2)
  assert.equal(viewer.querySelector('#older').hidden,true)
  assert.equal(viewer.querySelector('#openSide'),null)
  const name=()=>viewer.querySelector('#name').textContent
  assert.equal(name(),'second.jpg')
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowUp'}))
  await wait()
  assert.equal(name(),'first.jpg')
  cells[1].click()
  await wait()
  const hero=viewer.querySelector('.current img.hero')
  const draw=await mark()
  assert.equal(viewer.querySelector('#viewer').inert,true)
  assert.ok(dialog().querySelector('[title="添加到对话"]').hidden)
  assert.equal(dialog().querySelector('footer [title="保存到草稿"]'),null)
  assert.equal(dialog().querySelector('.batch').hidden,true)
  draw(80,75)
  click('退出标记')
  assert.equal(dialog(),undefined)
  assert.deepEqual(published,[])
  assert.deepEqual(released,[])
  ;(await mark())(120,90)
  w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',metaKey:true}))
  assert.equal(dialog().querySelector('.confirm'),null)
  await wait()
  assert.equal(dialog(),undefined)
  assert.deepEqual(published,[['first','doc','edited0']])
  assert.deepEqual(released,['second'])
  assert.equal(draft.draft,target.textContent)
  assert.equal(store.get('edited0').file.name,'second.png')
  assert.equal(store.get('edited0').file.type,'image/png')
  assert.equal(viewer.querySelector('#viewer').inert,false)
  assert.equal(hero.src,'blob:edited0')
  assert.equal(hero.isConnected,true)
  assert.deepEqual(added,[])
  cells[0].click()
  await wait()
  cells[1].click()
  await wait()
  assert.equal(viewer.querySelector('.current img.hero').src,'blob:edited0')
})
test('composer rejects a busy or failed replacement, rolls back and keeps the ink for retry',async t=>{
  const {open,mark,input,draft,dialog,click,published,released,store}=composerHarness(t)
  await open()
  ;(await mark())(50,60)
  async function save(){
    click('保存到草稿')
    await wait()
    assert.equal(dialog().querySelector('[title=撤销]').disabled,false)
    assert.deepEqual(draft.attachmentIds,['first','doc','second'])
    assert.deepEqual(published,[])
    assert.ok(store.has('second'))
  }
  draft.phase='sending'
  await save()
  assert.deepEqual(released,[])
  draft.phase='plain'
  input.publish=()=>{throw Error('failed')}
  await save()
  assert.equal(input.attachmentIds,draft.attachmentIds)
  assert.deepEqual(released,['edited0'])
})
test('the check by a draft stroke replaces its image directly',async t=>{
  const env=composerHarness(t)
  await env.open()
  ;(await env.mark())(100,100)
  await hoverDraftAction(env,307,237,/保存到草稿/)
  assert.equal(env.dialog(),undefined)
  assert.deepEqual(env.published,[['first','doc','edited0']])
  assert.deepEqual(env.released,['second'])
})
test('draft crops append to the composer and its private rail, keeping the original selected',async t=>{
  const env=composerHarness(t)
  const {open,mark,dialog,click,published,w,root,store,released}=env
  await open()
  const frame=async()=>{
    ;(await mark())(100,100,true)
    return dialog().querySelector('.measure').textContent
  }
  assert.equal(await frame(),'')
  click('切换为截图')
  click('退出标记')
  assert.equal(await frame(),'360 × 220')
  click('切换为方框')
  click('退出标记')
  assert.equal(await frame(),'')
  click('切换为截图')
  const hero=root().querySelector('.current img.hero')
  let size
  w.HTMLCanvasElement.prototype.toBlob=function(fn){size=[this.width,this.height];fn(new w.Blob(['png']))}
  await hoverDraftAction(env,257,123,/加入/)
  assert.equal(dialog(),undefined)
  assert.deepEqual(size,[360,220])
  assert.deepEqual(published,[['first','doc','second','crop1']])
  assert.deepEqual(released,[])
  assert.equal(store.get('second').file.name,'second.jpg')
  assert.equal(root().querySelector('.current img.hero'),hero)
  assert.equal(hero.src,'blob:second')
  const cells=root().querySelectorAll('.thumb')
  assert.equal(cells.length,3)
  cells[2].click()
  await wait()
  assert.equal(root().querySelector('.current img.hero').src,'blob:crop1')
})

test('hover opens one marking submenu, protects the crossing and releases the canvas immediately',async t=>{
  const {d,root,w,point,space,dialog}=markHarness(t)
  point(d.querySelector('span'));space()
  root().querySelectorAll('.thumb')[2].click()
  await wait()
  const advance=fanFrames(w)
  root().querySelector('[title="画笔标记"]').click()
  await wait()
  advance(40)
  const ui=dialog(),get=s=>ui.querySelector(s)
  const swatch=get('.swatch'),more=get('[title=更多操作]'),bridge=get('.menu-bridge')
  const mouse=(el,type,opts={})=>el.dispatchEvent(new w.PointerEvent(type,{pointerType:'mouse',...opts}))
  const enter=el=>mouse(el,'pointerenter'),leave=el=>mouse(el,'pointerleave')
  const tick=async(ms=135)=>{await new Promise(resolve=>w.setTimeout(resolve,ms));advance(35)}
  const expanded=el=>el.getAttribute('aria-expanded')==='true'
  get('dialog').getBoundingClientRect=()=>new w.DOMRect(0,0,800,600)
  get('footer').getBoundingClientRect=()=>new w.DOMRect(235,544,330,46)
  enter(more);leave(more)
  mouse(swatch,'pointerenter',{pointerType:'touch'})
  await tick()
  assert.ok(!expanded(more)&&!expanded(swatch))
  enter(swatch)
  await tick()
  assert.ok(expanded(swatch)&&!bridge.hidden)
  assert.ok(!get('.hint'))
  mouse(swatch,'click',{detail:1,bubbles:true})
  leave(swatch);enter(bridge)
  await tick(230)
  assert.ok(expanded(swatch))
  leave(bridge);enter(get('#mix'))
  get('[title=青绿]').click()
  leave(get('#mix'));enter(more)
  await tick()
  assert.ok(!expanded(swatch)&&expanded(more))
  assert.equal(swatch.style.getPropertyValue('--paint'),'#20bc91')
  const disabledUndo=get('.menu [title=撤销]')
  assert.ok(disabledUndo.disabled)
  assert.equal(disabledUndo.style.opacity,'')
  assert.equal(disabledUndo.style.getPropertyValue('--enter'),'1')
  const thread=get('.menu').previousElementSibling
  const initial=thread.firstChild.getAttribute('d')
  mouse(more,'pointermove',{bubbles:true,clientX:52,clientY:550})
  advance(8)
  assert.notEqual(thread.firstChild.getAttribute('d'),initial)
  assert.match(thread.style.transform,/rotate\(-90deg\)/)
  assert.ok(Number(thread.style.opacity)>0&&Number(thread.style.opacity)<0.5)
  leave(more);enter(get('.menu'))
  await tick(225)
  assert.ok(expanded(more))
  leave(get('.menu'))
  await tick(225)
  assert.ok(!expanded(more)&&get('.menu').hidden&&bridge.hidden)
  enter(swatch)
  await tick()
  const press=new w.PointerEvent('pointerdown',{pointerType:'mouse',bubbles:true,cancelable:true})
  get('[title=自动平滑]').dispatchEvent(press)
  assert.equal(press.defaultPrevented,false)
  assert.ok(!expanded(swatch)&&bridge.hidden)
})

test('toolbar and popup retract before the editor is removed, with no tracking light',async t=>{
  const {d,root,w,point,space,dialog,click}=markHarness(t)
  point(d.querySelector('span'));space()
  root().querySelectorAll('.thumb')[2].click()
  await wait()
  const advance=fanFrames(w)
  root().querySelector('[title="画笔标记"]').click()
  await wait()
  const ui=dialog(),footer=ui.querySelector('footer')
  const shape=()=>footer.style.getPropertyValue('--shape')
  advance(5)
  const forming=shape()
  assert.ok(forming)
  advance(35)
  const open=shape()
  assert.notEqual(open,forming)
  footer.dispatchEvent(new w.PointerEvent('pointermove',{clientX:15,clientY:20}))
  advance(4)
  assert.equal(footer.style.getPropertyValue('--glint'),'')
  // Provide actual clearance above the toolbar for the connecting strand.
  ui.querySelector('dialog').getBoundingClientRect=()=>new w.DOMRect(0,0,800,600)
  footer.getBoundingClientRect=()=>new w.DOMRect(235,544,330,46)
  click('更多操作')
  advance(5)
  const neck=ui.querySelector('.menu').previousElementSibling
  assert.ok(Number(neck.style.opacity)>0)
  click('更多操作')
  advance(24)
  assert.ok(ui.querySelector('.menu').hidden)
  click('退出标记')
  advance(4)
  assert.equal(dialog(),ui)
  assert.notEqual(shape(),open)
  advance(25)
  await Promise.resolve()
  assert.equal(dialog(),undefined)
})

test('multiple draft screenshots are appended in order without replacing any earlier slot',async t=>{
  const env=composerHarness(t)
  await env.open()
  const draw=await env.mark()
  draw(100,100,true)
  env.click('切换为截图')
  draw(420,150,true)
  const batch=env.dialog().querySelector('.batch')
  assert.equal(batch.hidden,false)
  assert.equal(batch.textContent,'全部加入 2')
  batch.click()
  await wait()
  assert.equal(env.dialog(),undefined)
  assert.deepEqual(env.draft.attachmentIds,['first','doc','second','crop1','crop2'])
  assert.deepEqual(env.released,[])
  assert.equal(env.root().querySelectorAll('.thumb').length,4)
  assert.equal(env.root().querySelector('.current img.hero').src,'blob:second')
})
