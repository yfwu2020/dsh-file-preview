import {captureHTML} from './html-snapshot.js'

// Work only from an already displayed preview. Never capture the app window,
// follow an embedded URL, or use another tab's page when a render is pending.
const paperSelector='.paper,[data-document-markdown],[data-textpreview-plain],[data-code-preview]'
const sheetSelector='[data-excel-preview] canvas.fortune-sheet-canvas'
const pdfSelector='.site.pdf,[data-pdf-preview]'
export function markSource(container){
  return container?.querySelector('iframe.site,img.hero,[data-image-preview] img,'+pdfSelector+','+sheetSelector+','+paperSelector)
}

function surface(w,h){
  if(!w||!h)throw Error('画面还未就绪，请稍后重试')
  if(w*h>32000000||Math.max(w,h)>16384)throw Error('图片过大，暂时无法标记')
  const canvas=document.createElement('canvas')
  canvas.width=w
  canvas.height=h
  return canvas
}

function currentPage(port,point){
  const box=(port.closest('[data-document-zoom-scrollport]')||port).getBoundingClientRect()
  let best,area=0
  for(const page of port.querySelectorAll('[data-page],[data-pdf-page]')){
    const r=page.getBoundingClientRect()
    if(r.top>=box.bottom)break
    const visible=Math.max(0,Math.min(r.bottom,box.bottom)-Math.max(r.top,box.top))*
      Math.max(0,Math.min(r.right,box.right)-Math.max(r.left,box.left))
    if(point&&point.clientY>=r.top&&point.clientY<=r.bottom&&point.clientX>=r.left&&point.clientX<=r.right){
      best=page
      break
    }
    if(visible>area){area=visible;best=page}
  }
  const canvas=best?.querySelector('canvas')
  if(!canvas?.width||!canvas.height||canvas.closest('[hidden]'))throw Error('当前 PDF 页还未绘制完成')
  return {canvas,page:best.dataset.page||best.dataset.pdfPage}
}

// Serialize a static, self-contained slice. Computed styles preserve the
// shadow-root theme and syntax highlighting without importing host styles.
const properties=('display box-sizing position top left width height min-height max-width '+
  'padding margin border-top border-left border-right border-bottom border-radius border-collapse border-spacing background-color color '+
  'font-family font-size font-weight font-style line-height letter-spacing font-variant-ligatures '+
  'white-space overflow-wrap word-break tab-size text-align text-decoration text-indent '+
  'list-style-type vertical-align flex-direction align-items gap overflow visibility opacity').split(' ')
async function paperImage(paper){
  // Native text can scroll on the parent while its child spans the entire
  // document. Intersect the child with that viewport before sizing the PNG.
  const rect=paper.getBoundingClientRect()
  const port=paper.closest('[data-textpreview-body]')?.getBoundingClientRect()||rect
  const box={left:Math.max(rect.left,port.left),top:Math.max(rect.top,port.top),
    right:Math.min(rect.right,port.right),bottom:Math.min(rect.bottom,port.bottom)}
  const width=Math.min(paper.clientWidth,box.right-box.left)
  const height=Math.min(paper.clientHeight,box.bottom-box.top)
  if(width<=0||height<=0)throw Error('没有可见的文档内容')
  const scale=Math.min(2,Math.sqrt(16000000/(width*height)))
  const canvas=surface(Math.round(width*scale),Math.round(height*scale))
  let count=0,lines=''
  function copy(node,line){
    if(node.nodeType===3)return document.createTextNode(node.data)
    if(node.nodeType!==1||node.matches('script,style,link,iframe,object,embed,button,svg'))return
    if(node.localName==='slot')return node.assignedElements().map(el=>copy(el)).find(Boolean)
    const r=node.getBoundingClientRect()
    const outside=r.bottom<box.top||r.top>box.bottom||r.right<box.left||r.left>box.right
    // Do not traverse every cell of a scrolled table, or materialize
    // styles for thousands of offscreen highlighting spans.
    if(outside&&node.localName==='tr'){
      const spacer=document.createElement('tr')
      spacer.style.height=r.height+'px'
      return spacer
    }
    if(outside&&node.localName==='span'&&node.closest('pre code')&&!node.classList.contains('line')){
      return document.createTextNode(node.textContent)
    }
    const style=getComputedStyle(node)
    if(style.display==='none')return
    const tag=/^(h[1-6]|p|div|span|strong|b|i|em|del|pre|code|ol|ul|li|br|hr|blockquote|table|thead|tbody|tr|td|th|img)$/.test(node.localName)?node.localName:'span'
    const clone=document.createElement(tag)
    if(++count>18000)throw Error('页面内容过多，请缩小预览范围后重试')
    for(const key of properties)clone.style.setProperty(key,style.getPropertyValue(key))
    if(node===paper){
      Object.assign(clone.style,{margin:'0',position:'absolute',left:rect.left-box.left-node.scrollLeft+'px',top:rect.top-box.top-node.scrollTop+'px',
        boxSizing:'border-box',width:paper.clientWidth+'px',height:paper.clientHeight+'px',overflow:'visible',borderRadius:'0'})
    }else if(outside&&style.display==='block'&&r.height){
      // Preserve flow without cloning the contents of offscreen sections.
      clone.style.height=r.height+'px'
      clone.style.boxSizing='border-box'
      return clone
    }else if(node.scrollTop||node.scrollLeft){
      clone.style.overflow='hidden'
    }
    if(tag==='img'&&!outside){
      if(!node.naturalWidth)throw Error('文档图片还未加载完成')
      const img=surface(Math.max(1,Math.round(r.width*scale)),Math.max(1,Math.round(r.height*scale)))
      img.getContext('2d').drawImage(node,0,0,img.width,img.height)
      clone.src=img.toDataURL()
      img.width=0
    }
    if(tag==='ol')clone.start=node.start
    if(line){
      const label=document.createElement('span')
      label.style.cssText='position:absolute;left:0;width:4ch;text-align:right'
      label.style.color=getComputedStyle(node,'::before').color
      label.textContent=String(line)
      clone.append(label)
    }
    // Keep the first visible numbered line at its original offset without
    // serializing thousands of hidden rows or their syntax spans.
    if(node.matches('[data-quick-source] pre > code,pre[data-textpreview-page]')){
      const numbered=node.localName==='code'
      const rows=node.children
      let lo=0,hi=rows.length
      while(lo<hi){
        const mid=(lo+hi)>>1
        if(rows[mid].getBoundingClientRect().bottom<box.top)lo=mid+1
        else hi=mid
      }
      if(rows[lo])clone.style.paddingTop=rows[lo].getBoundingClientRect().top-r.top+'px'
      let i=lo
      for(;i<rows.length&&rows[i].getBoundingClientRect().top<box.bottom;i++){
        clone.append(copy(rows[i],numbered?i+1:undefined))
      }
      if(numbered&&i>lo)lines='-第'+(lo+1)+(i===lo+1?'':'至'+i)+'行'
    }else for(const child of node.childNodes){
      const entry=copy(child)
      if(entry)clone.append(entry)
    }
    if(node!==paper&&(node.scrollLeft||node.scrollTop)){
      const inner=document.createElement('div')
      inner.style.transform='translate('+-node.scrollLeft+'px,'+-node.scrollTop+'px)'
      inner.append(...clone.childNodes)
      clone.append(inner)
    }
    return clone
  }
  const tree=copy(paper)
  // A scrolled element's background stays fixed behind its viewport.
  const background=tree.style.backgroundColor
  tree.style.backgroundColor='transparent'
  const content=new XMLSerializer().serializeToString(tree)
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+canvas.width+'" height="'+canvas.height+
    '" viewBox="0 0 '+width+' '+height+'"><foreignObject width="100%" height="100%">'+content+'</foreignObject></svg>'
  const image=new Image()
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  await image.decode()
  const g=canvas.getContext('2d')
  g.fillStyle=document.body.hasAttribute('data-ds-dark-theme')?'#161618':'#fff'
  g.fillRect(0,0,canvas.width,canvas.height)
  g.fillStyle=background
  g.fillRect(0,0,canvas.width,canvas.height)
  g.drawImage(image,0,0)
  return {canvas,lines,slice:{x:box.left-rect.left,y:box.top-rect.top,width,height}}
}

export async function captureMark(source,name,signal,point){
  if(!source?.isConnected)throw Error('请等待预览加载完成')
  let canvas,page,lines,partial,slice,target=source
  if(source.matches('iframe.site'))({canvas,partial}=await captureHTML(source,signal))
  else if(source.matches(paperSelector))({canvas,lines,slice}=await paperImage(source))
  else{
    let image=source
    if(source.matches(pdfSelector)){
      const current=currentPage(source,point)
      target=image=current.canvas
      page=current.page
    }
    canvas=surface(image.naturalWidth??image.width,image.naturalHeight??image.height)
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height)
  }
  const base=lines?name+lines:(name.replace(/\.[^.]+$/,'')||name)
  return {canvas,target,slice,partial,name:base+(page?'-第'+page+'页':'')+'-标记.png'}
}
