import {test} from 'node:test'
import assert from 'node:assert/strict'
import {adjustArrow,adjustInk,grips,markBounds,deleteSpot} from '../src/mark-edit.js'
import {arrow,fillable,nearestInk,stroke,trackClosure} from '../src/mark-ink.js'
import {cropSet} from '../src/mark-crops.js'

test('loop snapping uses display pixels, rejects retracing, and releases outside a wider radius',()=>{
  for(const scale of [.25,1,3]){
    const m={pts:[{x:0,y:0}],width:4,fill:true}
    const add=(x,y)=>{
      const p={x:x/scale,y:y/scale}
      trackClosure(m,p,scale)
      m.pts.push(p)
    }
    add(80,0);add(2,0)
    assert.equal(m.closed,false)
    add(90,0);add(100,90);add(10,100);add(14,0)
    assert.equal(m.closed,false)
    add(10,0);add(15,0)
    assert.equal(fillable(m),true)
    assert.equal(nearestInk([m],{x:50/scale,y:50/scale},scale)?.m,m)
    add(22,0)
    assert.equal(fillable(m),false)
    assert.equal(nearestInk([m],{x:50/scale,y:50/scale},scale),undefined)
  }
})

test('settled export fills only closed paths and never includes the transient gradient',()=>{
  const pts=[{x:0,y:0},{x:80,y:0},{x:80,y:80},{x:1,y:1}]
  const m={pts,fill:true,color:'#aabbcc',width:4}
  const calls=[]
  const ctx=new Proxy({globalAlpha:1},{get:(o,k)=>o[k]??(()=>calls.push(k))})
  stroke(ctx,m)
  assert.ok(!calls.includes('fill'))
  stroke(ctx,{...m,closed:true})
  assert.ok(calls.includes('closePath'))
  stroke(ctx,{...m,amount:1,form:{type:'oval',pts}})
  assert.equal(calls.filter(x=>x==='fill').length,2)
  assert.ok(!calls.includes('createRadialGradient'))
})

test('resizing uses original geometry and does not invalidate unrelated crop attachments',()=>{
  const pts=[{x:20,y:20},{x:50,y:25},{x:55,y:70}]
  const original={pts,width:4,amount:1,form:{type:'curve',pts:pts.map(p=>({...p}))}}
  const changed={...original}, b=markBounds(original)
  const frame=x=>({crop:true,box:{x,y:0,w:100,h:100},pts:[]})
  const a=frame(0),c=frame(120),set=cropSet()
  set.sync([a,c,original]);set.accept(a);set.accept(c)
  adjustInk(changed,original,b,{...b,w:60,h:75})
  assert.deepEqual(changed.form.pts.at(-1),{x:80,y:95})
  assert.notEqual(changed.pts,original.pts)
  assert.notEqual(changed.form,original.form)
  set.sync([a,c,changed])
  assert.deepEqual(set.pending,[a])
  adjustInk(changed,original,b,{...b,x:145})
  set.sync([a,c,changed])
  assert.deepEqual(set.pending,[a,c])
  set.sync([a,c,original])
  assert.deepEqual(set.pending,[])
  assert.deepEqual(markBounds(original),b)
})

test('arrow endpoint edit keeps the opposite end fixed, updates head angle and clamps to the image',()=>{
  const pts=[{x:10,y:20},{x:30,y:18},{x:100,y:20}]
  const source={pts,amount:1,form:arrow(pts)},m={...source}
  adjustArrow(m,source,'end',-90,120,{w:120,h:80},1)
  assert.deepEqual(grips(m,null,p=>p),[{x:10,y:20,edge:'start'},{x:10,y:80,edge:'end'}])
  assert.equal(m.form.chord,60)
  assert.equal(m.form.ang,Math.PI/2)
  assert.equal(source.form.ang,0)
})

test('delete action avoids the crop dimensions and tools even when close to the viewport edge',()=>{
  const rect={left:0,top:0,right:400,bottom:300}
  const pos=deleteSpot(50,280,60,260,rect,p=>p.x<70,{x:50,y:31,w:80})
  assert.deepEqual(pos,{x:312,y:60})
})

test('a filled outline does not mask a stroke inside it or pick the box placement diagonal',()=>{
  const box={box:{x:0,y:0,w:100,h:100},closed:true,width:4,pts:[
    {x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100},{x:0,y:0},{x:100,y:100}
  ]}
  const p={x:50,y:50}
  assert.equal(nearestInk([box],p,1),undefined)
  const line={width:4,pts:[{x:25,y:50},{x:75,y:50}]}
  box.fill=true
  assert.equal(nearestInk([line,box],p,1).m,line)
  assert.equal(nearestInk([line,box],{x:50,y:25},1).m,box)
})
