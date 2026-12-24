import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseModel} from '../src/model-data.js'
import {classify} from '../src/session.js'
import {originFrame} from '../src/origin.js'

test('3D file types are grouped independently of code and text',()=>{
  for(const name of ['a.StL','a.obj','b.GLB'])assert.equal(classify(name,'text/plain').kind,'3D 模型')
  assert.equal(classify('info.stl.md').kind,'文档')
})
test('origin crop exactly covers both a wide filename and a portrait thumbnail',()=>{
  const to={left:200,top:70,width:820,height:650}
  for(const [width,height] of [[120,18],[82,120],[332,68]]){
    const frame=originFrame({width,height,left:24,top:33},to,10)
    const [y,x,r]=Array.from(frame.clipPath.matchAll(/([\d.]+)px/g),m=>Number(m[1]))
    const scale=Number(frame.transform.match(/scale\((.+)\)/)[1])
    assert.ok(Math.abs((to.width-x*2)*scale-width)<1e-6)
    assert.ok(Math.abs((to.height-y*2)*scale-height)<1e-6)
    assert.equal(r*scale,10)
  }
})
test('binary and ASCII STL have identical normalized positions even with a solid header',()=>{
  const b=Buffer.alloc(134)
  b.write('solid')
  b.writeUInt32LE(1,80)
  b.writeFloatLE(1,108)
  b.writeFloatLE(1,124)
  const a=Buffer.from('solid test\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendsolid')
  assert.deepEqual(parseModel(a,'STL'),parseModel(b,'STL'))
  assert.throws(()=>parseModel(b.subarray(0,125),'STL'))
  b.writeFloatLE(NaN,96)
  assert.throws(()=>parseModel(b,'STL'))
})
test('OBJ handles faces with negative and slashed indices, ignores external materials',()=>{
  const obj=Buffer.from('mtllib never.mtl\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf -4//1 -3/2/1 -2 -1\n')
  assert.equal(parseModel(obj,'OBJ').length,18)
  assert.throws(()=>parseModel(Buffer.from('v 0 0 0\nf 1 2 3'),'OBJ'))
})
function glb(change=()=>{}){
  const doc={asset:{version:'2.0'},buffers:[{byteLength:40}],bufferViews:[
      {buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:3}],
    accessors:[{bufferView:0,type:'VEC3',componentType:5126,count:3},
      {bufferView:1,type:'SCALAR',componentType:5121,count:3}],
    scenes:[{nodes:[0]}],nodes:[{scale:[2,1,1],children:[1]},{mesh:0,translation:[1,2,3]}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}]}
  change(doc)
  let text=JSON.stringify(doc)
  while(text.length%4)text+=' '
  const b=Buffer.alloc(text.length+28+40)
  ;[0x46546c67,2,b.length,text.length,0x4e4f534a].forEach((v,i)=>b.writeUInt32LE(v,4*i))
  b.write(text,20)
  b.writeUInt32LE(40,text.length+20)
  b.writeUInt32LE(0x004e4942,text.length+24)
  b.writeFloatLE(1,text.length+40)
  b.writeFloatLE(1,text.length+56)
  b.set([0,1,2],text.length+64)
  return b
}
test('GLB reads embedded indexed mesh and applies parent transforms',()=>{
  const data=parseModel(glb(),'GLB')
  assert.equal(data.length,9)
  assert.equal(data[3],data[7]*2)
  assert.equal(data[0],-data[3])
})
test('GLB rejects cycles, missing geometry, unsupported encodings and external buffers',()=>{
  for(const change of [
    d=>d.nodes[1].children=[0],d=>d.bufferViews[0].byteLength=20,
    d=>d.meshes[0].primitives[0].extensions={KHR_draco_mesh_compression:{}},
    d=>d.buffers[0].uri='external.bin',d=>d.accessors[1].count=99999999,
  ])assert.throws(()=>parseModel(glb(change),'GLB'))
})
