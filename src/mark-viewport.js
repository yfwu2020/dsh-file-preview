// The preview stays mounted. Align the ink with its rendered pixels (including
// transforms and scroll offsets), not the natural size or the whole dialog.
export function markViewport(shot,main,figure,percent,signal){
  const {target,slice,canvas}=shot
  const dialog=main.closest('dialog')
  const port=target.closest('[data-document-zoom-scrollport],.site.pdf,.panel,[data-textpreview-body]')||target
  let initial,zoom,manual=false
  function size(w,h){
    zoom=w/canvas.width
    figure.style.width=w+'px'
    figure.style.height=h+'px'
    percent.textContent=Math.round(zoom*100)+'%'
  }
  function align(){
    const rect=target.getBoundingClientRect(),clip=port.getBoundingClientRect()
    const bounds=dialog.getBoundingClientRect()
    const x=rect.left+(slice?.x||0),y=rect.top+(slice?.y||0)
    const w=slice?.width||rect.width,h=slice?.height||rect.height
    const left=Math.max(x,clip.left,bounds.left),top=Math.max(y,clip.top,bounds.top)
    const right=Math.min(x+w,clip.right,bounds.right),bottom=Math.min(y+h,clip.bottom,bounds.bottom)
    if(right<=left||bottom<=top||!w||!h)return
    Object.assign(main.style,{left:left-bounds.left+'px',top:top-bounds.top+'px',
      width:right-left+'px',height:bottom-top+'px',
      borderRadius:getComputedStyle(port.classList.contains('photo-zoom')?port:target).borderRadius})
    initial={w,h,left:left-x,top:top-y,fit:Math.min((right-left)/w,(bottom-top)/h)}
    if(!manual){
      size(w,h)
      main.scrollLeft=initial.left
      main.scrollTop=initial.top
      main.classList.toggle('frozen',target.matches('iframe')||/\.gif$/i.test(target.alt||''))
    }
  }
  function scale(factor,event){
    if(!factor||!initial){manual=false;align();return}
    const old=figure.getBoundingClientRect(),rect=main.getBoundingClientRect()
    if(!old.width)return
    const x=event?.clientX??rect.left+rect.width/2,y=event?.clientY??rect.top+rect.height/2
    const width=Math.max(initial.w*initial.fit,Math.min(Math.max(initial.w,canvas.width*8),zoom*canvas.width*factor))
    if(Math.abs(width-zoom*canvas.width)<.001)return
    manual=true
    main.classList.add('frozen')
    size(width,initial.h*width/initial.w)
    const next=figure.getBoundingClientRect()
    main.scrollLeft+=next.left+(x-old.left)*next.width/old.width-x
    main.scrollTop+=next.top+(y-old.top)*next.height/old.height-y
  }
  function pan(dx,dy){
    const {scrollLeft,scrollTop}=main
    main.scrollLeft+=dx
    main.scrollTop+=dy
    if(scrollLeft!==main.scrollLeft||scrollTop!==main.scrollTop){
      manual=true
      main.classList.add('frozen')
    }
  }
  align()
  const resize=new ResizeObserver(align)
  for(const el of new Set([dialog,port,target]))resize.observe(el,{box:'border-box'})
  window.addEventListener('resize',align,{signal})
  signal.addEventListener('abort',()=>resize.disconnect(),{once:true})
  return {scale,pan,get zoom(){return zoom||1}}
}
