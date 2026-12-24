import {parseModel} from './model-data.js'

function decode(bytes,type,signal){
  if(bytes.byteLength>64*1024*1024)throw Error('模型超过 64 MiB 预览上限')
  const local=()=>{
    signal.throwIfAborted()
    if(bytes.byteLength>4*1024*1024)throw Error('无法启用后台解析，请用建模软件打开大文件')
    return parseModel(bytes,type)
  }
  if(typeof Worker==='undefined')return local()
  // Escape/flip cancels CPU work too. A host that blocks blob workers can
  // still display small files. Never detach the host's attachment buffer.
  const code='onmessage=({data})=>{try{const mesh=('+parseModel+')(data.bytes,data.type);postMessage({mesh},[mesh.buffer])}catch(e){postMessage({error:e.message})}}'
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
  let worker,cancel
  try{worker=new Worker(url)}
  catch{return local()}
  finally{URL.revokeObjectURL(url)}
  return new Promise((resolve,reject)=>{
    cancel=()=>reject(signal.reason)
    signal.addEventListener('abort',cancel,{once:true})
    worker.onmessage=({data})=>data.mesh?resolve(data.mesh):reject(Error(data.error))
    worker.onerror=e=>{e.preventDefault();try{resolve(local())}catch(err){reject(err)}}
    const copy=new Uint8Array(bytes)
    worker.postMessage({bytes:copy,type},[copy.buffer])
  }).finally(()=>{
    worker.terminate()
    signal.removeEventListener('abort',cancel)
  })
}

const vertex=`#version 300 es
in vec3 position;
uniform vec2 angles, size;
out vec3 point;
void main(){
  vec2 c=cos(angles), s=sin(angles);
  vec3 p=position;
  p.xz=mat2(c.x,-s.x,s.x,c.x)*p.xz;
  p.yz=mat2(c.y,s.y,-s.y,c.y)*p.yz;
  point=p;
  gl_Position=vec4(p.xy*size,-p.z*0.45,1.);
}`
// Derive geometric normals even for STL exports with zeroed normals.
const fragment=`#version 300 es
precision highp float;
in vec3 point;
out vec4 pixel;
void main(){
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));
  vec3 key=normalize(vec3(-0.58,0.8,0.62));
  float diffuse=max(dot(n,key),0.);
  float spec=pow(max(dot(n,normalize(key+vec3(0.,0.,1.))),0.),28.);
  float rim=pow(1.-clamp(n.z,0.,1.),3.);
  vec3 base=mix(vec3(.34,.36,.40),vec3(.675,.69,.71),n.y*.5+.5);
  pixel=vec4(base+vec3(.23,.215,.19)*diffuse+.075*spec+.035*rim,1.);
}`

export async function showModel(canvas,bytes,file,signal,fail){
  const mesh=await decode(bytes,file.type,signal)
  signal.throwIfAborted()
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true})
  if(!gl)throw Error('当前环境无法启用 WebGL 2')
  const program=gl.createProgram(),buffer=gl.createBuffer()
  let frame=0,observer,disposed=false
  function release(){
    if(disposed)return
    disposed=true
    cancelAnimationFrame(frame)
    observer?.disconnect()
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  signal.addEventListener('abort',release,{once:true})
  canvas.addEventListener('webglcontextlost',()=>{
    if(disposed)return
    release()
    fail('图形设备连接中断，请重新打开模型')
  },{signal})
  try{
    for(const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(kind)
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      gl.attachShader(program,shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('当前设备无法渲染模型')
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.STATIC_DRAW)
    const pos=gl.getAttribLocation(program,'position')
    gl.enableVertexAttribArray(pos)
    gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0)
    gl.enable(gl.DEPTH_TEST)
    const size=gl.getUniformLocation(program,'size'),angles=gl.getUniformLocation(program,'angles')
    const count=mesh.length/3
    file.dimensions=(count/3).toLocaleString('zh-CN')+' 个三角面'
    let yaw,pitch,zoom,drag
    function paint(){
      frame=0
      if(disposed)return
      const w=canvas.clientWidth,h=canvas.clientHeight
      if(!w||!h)return
      const scale=Math.min(devicePixelRatio||1,2,3000/Math.max(w,h))
      const cw=Math.round(w*scale),ch=Math.round(h*scale)
      if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch}
      gl.viewport(0,0,cw,ch)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      const fit=.88*Math.min(w,h)*zoom
      gl.uniform2f(size,fit/w,fit/h)
      gl.uniform2f(angles,yaw,pitch)
      gl.drawArrays(gl.TRIANGLES,0,count)
    }
    const request=()=>{if(!disposed&&!frame)frame=requestAnimationFrame(paint)}
    const reset=()=>{yaw=-.48;pitch=.32;zoom=1;drag=null}
    reset();paint()
    if(gl.getError()!==gl.NO_ERROR)throw Error('设备无法显示此模型')
    observer=new ResizeObserver(request)
    observer.observe(canvas)
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||drag)return
      canvas.setPointerCapture(e.pointerId)
      drag={id:e.pointerId,x:e.clientX,y:e.clientY}
    },{signal})
    canvas.addEventListener('pointermove',e=>{
      if(drag?.id!==e.pointerId)return
      yaw+=(e.clientX-drag.x)*.009
      pitch+=(e.clientY-drag.y)*.009
      drag.x=e.clientX;drag.y=e.clientY
      request()
    },{signal})
    canvas.addEventListener('lostpointercapture',()=>{drag=null},{signal})
    canvas.addEventListener('wheel',e=>{
      if(e.ctrlKey||e.metaKey)return
      e.preventDefault()
      const d=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?300:1)
      zoom=Math.min(12,Math.max(.2,zoom*Math.exp(-Math.max(-160,Math.min(160,d))*.002)))
      request()
    },{signal,passive:false})
    canvas.addEventListener('dblclick',()=>{reset();request()},{signal})
  }catch(error){release();throw error}
}
