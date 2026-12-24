// Self-contained so a worker can parse untrusted geometry without a DOM,
// network requests, or access to workspace paths. Output: triangle positions.
export function parseModel(bytes,type){
  const check=(ok,message='模型数据损坏或不完整')=>{if(!ok)throw Error(message)}
  const limit=9000000, large='模型过大，预览上限为 64 MiB、100 万个三角面'
  check(bytes.byteLength<=64*1024*1024,large)
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const uint=i=>view.getUint32(i,true)
  const floats=i=>view.getFloat32(i,true)
  let data=new Float32Array(0),used=0
  function reserve(size){
    check(used+size<=limit,large)
    if(used+size<=data.length)return
    const next=new Float32Array(Math.min(limit,Math.max(4096,used+size,data.length*2)))
    next.set(data);data=next
  }
  function add(x,y,z){
    check(Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(z))
    data[used++]=x;data[used++]=y;data[used++]=z
  }
  if(type==='STL'&&view.byteLength>=84&&84+50*uint(80)===view.byteLength){
    const count=uint(80)
    reserve(count*9)
    for(let i=0;i<count;i++){
      for(let p=96+i*50,j=0;j<3;j++,p+=12)add(floats(p),floats(p+8),-floats(p+4))
    }
  }else if(type==='STL'||type==='OBJ'){
    const stl=type==='STL',text=new TextDecoder().decode(bytes)
    let vertices=new Float32Array(3072),length=0
    for(let start=0;start<text.length;){
      const end=text.indexOf('\n',start)
      const line=text.slice(start,end<0?text.length:end).trim()
      start=end<0?text.length:end+1
      check(line.length<65536)
      if(stl ? !/^vertex\s/i.test(line) : !/^(v|f)\s/.test(line))continue
      const fields=line.split('#')[0].trim().split(/\s+/)
      check(fields.length>=4)
      if(stl){
        reserve(3);add(+fields[1],+fields[3],-fields[2])
      }else if(fields[0]==='v'){
        check(length+3<=limit,large)
        if(length===vertices.length){
          const next=new Float32Array(Math.min(limit,2*length))
          next.set(vertices);vertices=next
        }
        for(let k=1;k<=3;k++)vertices[length++]=+fields[k]
      }else{
        const face=fields.slice(1).map(ref=>{
          const n=Number(ref.split('/')[0]),i=n<0?length+n*3:(n-1)*3
          check(Number.isInteger(n)&&i>=0&&i<length)
          return i
        })
        reserve((face.length-2)*9)
        for(let i=2;i<face.length;i++)
          for(const p of [face[0],face[i-1],face[i]])add(vertices[p],vertices[p+1],vertices[p+2])
      }
    }
  }else if(type==='GLB'){
    const unsupported='仅支持内嵌、未压缩的 GLB 2.0 静态三角网格'
    const index=n=>Number.isSafeInteger(n)&&n>=0
    check(view.byteLength>=28&&uint(0)===0x46546c67&&uint(4)===2&&uint(8)===view.byteLength&&uint(16)===0x4e4f534a,unsupported)
    const jsonEnd=20+uint(12),base=jsonEnd+8
    check(jsonEnd<8*1024*1024&&base<=view.byteLength&&uint(jsonEnd+4)===0x004e4942,unsupported)
    const doc=JSON.parse(new TextDecoder().decode(bytes.subarray(20,jsonEnd)))
    const size=uint(jsonEnd)
    check(base+size<=view.byteLength&&doc.asset?.version==='2.0'&&doc.buffers?.[0]&&doc.buffers[0].uri==null,unsupported)
    function accessor(id,position){
      const a=doc.accessors?.[id],v=doc.bufferViews?.[a?.bufferView]
      check(index(id)&&a&&v&&v.buffer===0&&!a.sparse&&!v.extensions?.EXT_meshopt_compression,unsupported)
      const t=a.componentType
      check(position?t===5126&&a.type==='VEC3':[5121,5123,5125].includes(t)&&a.type==='SCALAR',unsupported)
      const bytesPer=position?12:t===5121?1:t===5123?2:4
      const stride=v.byteStride??bytesPer,off=a.byteOffset??0,start=v.byteOffset??0
      check(index(a.count)&&a.count>0&&index(stride)&&stride>=bytesPer&&index(off)&&index(start)&&index(v.byteLength))
      check(start+v.byteLength<=size&&off+(a.count-1)*stride+bytesPer<=v.byteLength)
      return {count:a.count,get:i=>{
        check(i<a.count)
        const p=base+start+off+i*stride
        return position?p:t===5121?view.getUint8(p):t===5123?view.getUint16(p,true):uint(p)
      }}
    }
    function transform(node){
      if(node.matrix){
        check(Array.isArray(node.matrix)&&node.matrix.length===16&&node.matrix.every(Number.isFinite))
        return node.matrix
      }
      const [x,y,z,w]=node.rotation||[0,0,0,1],[a,b,c]=node.scale||[1,1,1]
      const [u,v,q]=node.translation||[0,0,0]
      return [
        a*(1-2*(y*y+z*z)),a*2*(x*y+z*w),a*2*(x*z-y*w),0,
        b*2*(x*y-z*w),b*(1-2*(x*x+z*z)),b*2*(y*z+x*w),0,
        c*2*(x*z+y*w),c*2*(y*z-x*w),c*(1-2*(x*x+y*y)),0,
        u,v,q,1
      ]
    }
    const visited=new Set()
    function draw(id,parent,depth){
      check(index(id)&&!visited.has(id)&&depth<100&&visited.size<50000)
      visited.add(id)
      const node=doc.nodes[id]
      check(node&&node.skin==null,unsupported)
      const local=transform(node)
      const m=parent?local.map((_,i)=>{
        const r=i%4,c=i-r
        return parent[r]*local[c]+parent[r+4]*local[c+1]+parent[r+8]*local[c+2]+parent[r+12]*local[c+3]
      }):local
      if(node.mesh!=null)for(const primitive of doc.meshes[node.mesh].primitives){
        check((primitive.mode??4)===4&&!primitive.extensions?.KHR_draco_mesh_compression,unsupported)
        const pos=accessor(primitive.attributes.POSITION,true)
        const indices=primitive.indices==null?null:accessor(primitive.indices,false)
        const count=indices?.count??pos.count
        check(count%3===0)
        reserve(count*3)
        for(let j=0;j<count;j++){
          const p=pos.get(indices?indices.get(j):j)
          const x=floats(p),y=floats(p+4),z=floats(p+8)
          add(m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14])
        }
      }
      for(const child of node.children||[])draw(child,m,depth+1)
    }
    for(const id of doc.scenes?.[doc.scene??0]?.nodes||[])draw(id,null,0)
  }
  check(used&&used%9===0,'没有可预览的三角网格')
  // A bounding sphere keeps all corners in view throughout a rotation.
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
  for(let i=0;i<used;i++){
    const k=i%3
    lo[k]=Math.min(lo[k],data[i]);hi[k]=Math.max(hi[k],data[i])
  }
  const center=lo.map((x,i)=>(x+hi[i])/2)
  let radius=0
  for(let i=0;i<used;i+=3){
    let d=0
    for(let j=0;j<3;j++){const delta=data[i+j]-center[j];data[i+j]=delta;d+=delta*delta}
    radius=Math.max(radius,d)
  }
  radius=Math.sqrt(radius)
  check(radius>0&&Number.isFinite(radius)&&radius<=3.4e38)
  for(let i=0;i<used;i++)data[i]/=radius
  return data.subarray(0,used)
}
