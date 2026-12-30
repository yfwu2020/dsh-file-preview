import {test} from 'node:test'
import assert from 'node:assert/strict'
import {infer,stroke,nearestInk} from '../src/mark-ink.js'

test('holding at the end of a stroke recognizes shapes in display pixels without changing the samples',()=>{
  const line=[{x:10,y:20},{x:63,y:23},{x:110,y:20}]
  const original=structuredClone(line)
  assert.equal(infer(line,.25),undefined)
  const shape=infer(line,1)
  assert.equal(shape.type,'arrow')
  assert.deepEqual(shape.pts[1],{x:60,y:20})
  assert.deepEqual(line,original)
  const oval=Array.from({length:37},(_,i)=>({x:60+50*Math.cos(i*Math.PI/18),y:40+30*Math.sin(i*Math.PI/18)}))
  assert.equal(infer(oval,1).type,'oval')
  const box=[{x:15,y:10},{x:150,y:10},{x:150,y:70},{x:15,y:70},{x:15,y:10}]
  assert.deepEqual(infer(box,1).box,{x:15,y:10,w:135,h:60})
})

test('the screenshot border and its fill never enter the exported drawing',()=>{
  const m={box:{x:0,y:0,w:100,h:80},width:4,color:'red',crop:true,fill:true}
  const calls=[]
  const ctx=new Proxy({},{get:(_,name)=>()=>calls.push(name)})
  stroke(ctx,m)
  assert.deepEqual(calls,[])
  stroke(ctx,{...m,crop:false})
  assert.ok(calls.includes('stroke')&&calls.includes('fill'))
})

test('hover follows earlier ink and actual box edges without treating the diagonal as ink',()=>{
  const first={width:4,pts:[{x:0,y:80},{x:300,y:80}]}
  const frame={width:4,crop:true,box:{x:0,y:0,w:200,h:200},pts:[
    {x:0,y:0},{x:200,y:0},{x:200,y:200},{x:0,y:200},{x:0,y:0},{x:200,y:200}
  ]}
  const latest={width:4,pts:[{x:230,y:40},{x:230,y:190}]}
  const marks=[first,frame,latest]
  assert.deepEqual(nearestInk(marks,{x:90,y:83},2),{m:first,anchor:{x:90,y:80}})
  assert.equal(nearestInk(marks,{x:230,y:80},2).m,latest)
  assert.equal(nearestInk(marks,{x:200,y:152},2).m,frame)
  assert.equal(nearestInk(marks,{x:200,y:152},2,false),undefined)
  assert.equal(nearestInk(marks,{x:120,y:120},2),undefined)
})

test('pausing smooths a noisy open curve while retaining endpoints, bends and raw samples',()=>{
  const pts=Array.from({length:121},(_,i)=>({x:2*i,y:36*Math.sin(i*Math.PI/60)+3*Math.sin(i*1.8)}))
  const raw=structuredClone(pts),smooth=infer(pts,1)
  assert.equal(smooth.type,'curve')
  assert.equal(smooth.pts.length,pts.length)
  assert.deepEqual(pts,raw)
  assert.deepEqual(smooth.pts[0],pts[0])
  assert.deepEqual(smooth.pts.at(-1),pts.at(-1))
  assert.ok(smooth.pts[30].y>25&&smooth.pts[90].y< -25)
  const roughness=ps=>ps.slice(1,-1).reduce((sum,p,i)=>sum+Math.abs(2*p.y-ps[i].y-ps[i+2].y),0)
  assert.ok(roughness(smooth.pts)<roughness(pts)*.2)
  const bend=Array.from({length:31},(_,i)=>({x:4*i,y:10*Math.sin(i*Math.PI/30)}))
  assert.equal(infer(bend,1).type,'curve')
})

test('turning off smoothing preserves unrecognized strokes while keeping shape recognition',()=>{
  const pts=[{x:5,y:2},{x:18,y:23},{x:43,y:39},{x:58,y:16},{x:83,y:20}]
  const original=structuredClone(pts)
  assert.equal(infer(pts,1).type,'curve')
  assert.equal(infer(pts,1,false),undefined)
  assert.deepEqual(pts,original)
  assert.equal(infer([{x:0,y:0},{x:180,y:0}],1,false).type,'arrow')
  const box=[{x:0,y:0},{x:200,y:0},{x:200,y:120},{x:0,y:120},{x:0,y:0}]
  assert.equal(infer(box,1,false).type,'rect')
})
