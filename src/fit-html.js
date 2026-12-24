// Also serialized into the sandbox, where a null frame means the local document.
// Measure at natural scale so responsive pages keep their
// layout, including when the window becomes wider again.
export function fitHTML(frame,signal,onFit){
  const doc=frame?frame.contentDocument:document
  if(!doc?.body||signal.aborted)return
  const root=doc.documentElement
  const style=root.style
  const fit=()=>{
    if(signal.aborted||(frame&&(!frame.isConnected||!frame.clientWidth)))return
    const scroll=doc.scrollingElement||root
    const fraction=scroll.scrollTop/Math.max(1,scroll.scrollHeight-scroll.clientHeight)
    style.removeProperty('zoom')
    style.removeProperty('width')
    scroll.scrollLeft=0
    const width=root.clientWidth
    if(!width)return
    // scrollWidth omits the left half of a centred overflow (e.g. a
    // fixed-width sheet in a flex column). Count that side as well.
    let layoutWidth=width
    const overflow=root.scrollWidth-width
    if(overflow>0){
      let left=0
      for(const child of [doc.body,...doc.body.children]){
        left=Math.min(left,child.getBoundingClientRect().left)
      }
      // scrollWidth rounds to whole pixels, but a centred edge can
      // sit on a half pixel when the viewport has an odd width.
      const extent=Math.ceil(root.scrollWidth+Math.min(-left,overflow+1))
      layoutWidth=extent
      const scale=width/extent
      style.setProperty('zoom',String(scale),'important')
      // Nested centred sheets can still stick out on both sides. Correct
      // once, without traversing the whole document on each resize.
      const remaining=root.scrollWidth-root.clientWidth
      if(remaining>0){
        if(remaining>=overflow){
          // Percentage layouts can grow again as zoom changes the viewport.
          style.setProperty('width',width+'px','important')
        }else{
          const corrected=scale*root.clientWidth/(root.clientWidth+2*remaining+1)
          layoutWidth=Math.ceil(width/corrected)
          style.setProperty('zoom',String(corrected),'important')
        }
      }
    }
    scroll.scrollTop=fraction*(scroll.scrollHeight-scroll.clientHeight)
    if(onFit){
      const gutter=frame.clientWidth-width
      onFit(layoutWidth+gutter,frame.clientWidth,frame.clientHeight)
    }
  }
  fit()
  if(frame){
    const observer=new ResizeObserver(fit)
    observer.observe(frame)
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  }else{
    window.addEventListener('resize',fit,{signal})
    window.addEventListener('load',fit,{once:true,signal})
  }
  doc.fonts?.ready.then(fit)
}
