// Serialized into the sandbox. The live document must not be edited, moved,
// reloaded or scrolled. Also used for our script-free, same-origin srcdoc.
export async function snapshotHTML(doc){
  const win=doc.defaultView
  const w=win.innerWidth,h=win.innerHeight
  if(!w||!h||w*h>16000000||Math.max(w,h)>8192||doc.getElementsByTagName('*').length>30000)throw Error()
  const scale=Math.min(2,8192/Math.max(w,h),Math.sqrt(16000000/(w*h)))
  const canvas=doc.createElement('canvas')
  canvas.width=Math.floor(w*scale)
  canvas.height=Math.floor(h*scale)
  // Import into a document with no browsing context or custom element registry.
  const inert=doc.implementation.createHTMLDocument('')
  const root=inert.importNode(doc.documentElement,true)
  const original=doc.documentElement.querySelectorAll('*')
  const copies=root.querySelectorAll('*')
  const scrolled=[],clones=new WeakMap()
  let partial=false,pixels=0
  const set=(el,key,value)=>el.style.setProperty(key,value,'important')
  function picture(node,copy){
    const r=node.getBoundingClientRect()
    if(!r.width||!r.height||r.bottom<=0||r.right<=0||r.top>=h||r.left>=w)return
    const width=node.videoWidth||node.naturalWidth||node.width
    const height=node.videoHeight||node.naturalHeight||node.height
    if(!width||!height||(pixels+=width*height)>24000000){partial=true;return}
    const bitmap=doc.createElement('canvas')
    bitmap.width=width
    bitmap.height=height
    try{
      const g=bitmap.getContext('2d')
      g.drawImage(node,0,0,width,height)
      if(node.localName==='canvas'){
        // WebGL can discard the back buffer immediately after presentation.
        // Do not change context creation or request a redraw from the page.
        const sample=doc.createElement('canvas')
        sample.width=sample.height=32
        const ctx=sample.getContext('2d')
        ctx.drawImage(bitmap,0,0,32,32)
        if(!ctx.getImageData(0,0,32,32).data.some((v,i)=>i%4!==3&&v))partial=true
      }
      const src=bitmap.toDataURL()
      if(node.localName==='img')copy.setAttribute('src',src)
      else{
        // Keep canvas-specific selectors, intrinsic size and transforms.
        const style=win.getComputedStyle(node)
        set(copy,'width',style.width)
        set(copy,'height',style.height)
        set(copy,'background-image','url("'+src+'")')
        set(copy,'background-size','100% 100%')
        set(copy,'background-repeat','no-repeat')
        copy.removeAttribute('poster')
        copy.removeAttribute('src')
      }
    }catch{partial=true}
    finally{bitmap.width=0}
  }
  for(let i=0;i<original.length;i++){
    const node=original[i],copy=copies[i],tag=node.localName
    clones.set(node,copy)
    if(/^(script|meta|base|iframe|object|embed|source|noscript)$/.test(tag)){copy.remove();continue}
    for(const attr of [...copy.attributes]){
      if(/^on/i.test(attr.name)||attr.name==='nonce')copy.removeAttribute(attr.name)
    }
    if(tag==='input'){
      if(node.type==='password'||node.type==='file')copy.removeAttribute('value')
      else copy.setAttribute('value',node.value)
      copy.toggleAttribute('checked',node.checked)
    }else if(tag==='textarea')copy.textContent=node.value
    else if(tag==='option')copy.toggleAttribute('selected',node.selected)
    else if(tag==='img'){
      copy.removeAttribute('srcset')
      copy.removeAttribute('loading')
      if(node.currentSrc.startsWith('data:'))copy.src=node.currentSrc
      else picture(node,copy)
    }else if(tag==='canvas'||tag==='video')picture(node,copy)
    else if(tag==='style'&&node.sheet){
      // CSS-in-JS can populate a sheet exclusively through insertRule.
      try{copy.textContent=Array.from(node.sheet.cssRules,rule=>rule.cssText).join('\n')}catch{}
    }else if(tag==='link'&&node.rel==='stylesheet'&&node.href.startsWith('data:text/css;base64,')){
      const style=inert.createElement('style')
      style.textContent=new TextDecoder().decode(Uint8Array.from(atob(node.href.split(',')[1]),x=>x.charCodeAt(0)))
      copy.replaceWith(style)
    }
    if(node!==doc.scrollingElement&&(node.scrollTop||node.scrollLeft))scrolled.push([node,copy])
  }
  // Freeze the animated properties at the moment of capture on the copy only.
  for(const animation of doc.getAnimations()){
    const effect=animation.effect,target=effect?.target
    if(!target||!effect.getKeyframes)continue
    const copy=clones.get(target)
    if(!copy)continue
    const style=win.getComputedStyle(target)
    for(const key of new Set(effect.getKeyframes().flatMap(frame=>Object.keys(frame)))){
      if(['offset','computedOffset','easing','composite'].includes(key))continue
      const prop=key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
      set(copy,prop,style.getPropertyValue(prop))
    }
    set(copy,'animation','none')
    set(copy,'transition','none')
  }
  // Scroll offsets are not serialized. Translate the content, leaving each
  // scroll container, its background, and its clipping rectangle in place.
  for(const [node,copy] of scrolled){
    const x=-node.scrollLeft,y=-node.scrollTop
    for(const child of node.children){
      const el=clones.get(child)
      if(!el?.style||win.getComputedStyle(child).position==='fixed')continue
      set(el,'translate',x+'px '+y+'px')
    }
    for(const text of [...copy.childNodes]){
      if(text.nodeType!==3||!text.data.trim())continue
      const span=inert.createElement('span')
      text.replaceWith(span)
      span.append(text)
      span.style.cssText='position:relative;left:'+x+'px;top:'+y+'px'
    }
    set(copy,'overflow','hidden')
  }
  // fitHTML scales fixed-width sheets with CSS zoom. Scroll offsets are
  // viewport pixels, but the root's inset properties are pre-zoom lengths.
  const rootStyle=win.getComputedStyle(doc.documentElement)
  const zoom=Number(rootStyle.zoom)||1
  set(root,'position','absolute')
  set(root,'top',-win.scrollY/zoom+'px')
  set(root,'left',-win.scrollX/zoom+'px')
  set(root,'width',rootStyle.width)
  const content=new XMLSerializer().serializeToString(root)
  if(content.length>64000000)throw Error()
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+
    '<foreignObject width="100%" height="100%">'+content+'</foreignObject></svg>'
  const image=doc.createElement('img')
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  await image.decode()
  const g=canvas.getContext('2d')
  g.drawImage(image,0,0,canvas.width,canvas.height)
  return {bitmap:await createImageBitmap(canvas),partial}
}

// Only the requesting parent receives a bitmap. No document content, URLs,
// arbitrary commands, or file access cross the sandbox boundary.
export function listenForSnapshot(snapshot){
  window.addEventListener('message',async event=>{
    if(event.source!==parent||event.data!=='dsh-file-preview:snapshot'||!event.ports?.[0])return
    const port=event.ports[0]
    try{
      const result=await snapshot(document)
      port.postMessage(result,[result.bitmap])
    }catch{port.postMessage(null)}
    finally{port.close()}
  })
}

function requestBitmap(frame,signal){
  return new Promise((resolve,reject)=>{
    const {port1,port2}=new MessageChannel()
    function finish(result){
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      frame.removeEventListener('load',cancel)
      port1.close()
      if(result)resolve(result)
      else reject(Error('网页快照失败，请等待页面加载完成后重试'))
    }
    const cancel=()=>finish(null)
    const timer=setTimeout(cancel,6000)
    signal.addEventListener('abort',cancel,{once:true})
    frame.addEventListener('load',cancel,{once:true})
    port1.onmessage=event=>finish(event.data)
    port1.onmessageerror=cancel
    try{frame.contentWindow.postMessage('dsh-file-preview:snapshot','*',[port2])}
    catch{cancel()}
  })
}

export async function captureHTML(frame,signal){
  const doc=frame.contentDocument
  let result
  if(frame.getAttribute('sandbox')==='allow-same-origin'){
    if(doc?.URL!=='about:srcdoc')throw Error('请等待网页加载完成')
    try{result=await snapshotHTML(doc)}
    catch{throw Error('无法生成网页快照，请确认页面内容已加载')}
  }else result=await requestBitmap(frame,signal)
  const {bitmap,partial}=result
  if(!(bitmap instanceof ImageBitmap))throw Error('无法读取网页快照')
  try{
    signal.throwIfAborted()
    const {width,height}=bitmap
    if(!frame.isConnected||!width||!height||width*height>16000000||Math.max(width,height)>8192)throw Error('网页快照不可用')
    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=height
    const g=canvas.getContext('2d')
    g.fillStyle=getComputedStyle(frame).backgroundColor
    g.fillRect(0,0,width,height)
    g.drawImage(bitmap,0,0)
    g.getImageData(0,0,1,1)
    return {canvas,partial:partial===true}
  }finally{bitmap.close()}
}
