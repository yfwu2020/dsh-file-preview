// Keep the actual document at its final layout size. The clip interpolates
// between the attachment's crop and the entire page without any reflow.
export function originFrame(from,to,radius){
  const dx=from.left+from.width/2-to.left-to.width/2
  const dy=from.top+from.height/2-to.top-to.height/2
  const scale=Math.max(from.width/to.width,from.height/to.height)
  const x=Math.max(0,(to.width-from.width/scale)/2)
  const y=Math.max(0,(to.height-from.height/scale)/2)
  return {transform:'translate3d('+dx+'px,'+dy+'px,0) scale('+scale+')',
    clipPath:'inset('+y+'px '+x+'px round '+radius/scale+'px)'}
}

export function sourceFor(node,file){
  if(!node)return
  const card=node.closest('[data-presented-file]')
  const item=card||node.closest('[data-message-attachments] [title],img,button,a,[data-path-label],[data-ref-chip]')
  const image=file.kind==='图片'&&(item?.matches('img')?item:item?.querySelector('img'))
  return image&&image.getBoundingClientRect().width>=32?image:item
}

export function originMotion(modal,source,initial,reduce,dispose){
  const chrome=modal.querySelectorAll('.toolbar,#rail,#exitTip')
  let group=[],first=true,closing=false,shown
  // Fade the glass once, even if file I/O takes longer than the motion.
  // Keep controls available if a read stalls, without flashing them twice.
  const start=performance.now()
  if(source&&!reduce.matches)modal.classList.add('entering')
  function cancel(){
    const old=group
    group=[]
    for(const anim of old)anim.cancel()
  }
  function settle(){
    cancel()
    if(closing)dispose()
  }
  function play(out){
    const el=shown?.element
    if(out&&shown&&(shown.id!==initial||(el?.matches('img')&&el.style.transform))&&!reduce.matches&&modal.animate){
      // Replaying a fit-size origin animation would jump out of a manual zoom.
      // Never fly another file back into the original attachment.
      const fade=modal.animate({opacity:[1,0]},{duration:105,fill:'both'})
      group.push(fade)
      fade.onfinish=fade.oncancel=()=>{if(group[0]===fade)settle()}
      return
    }
    if(!el?.isConnected||!source?.isConnected||shown.id!==initial||reduce.matches||!el.animate){
      if(out)dispose()
      return
    }
    const a=source.getBoundingClientRect(),b=el.getBoundingClientRect()
    if(!a.width||!a.height||!b.width||!b.height||a.bottom<=0||a.top>=innerHeight||
      a.right<=0||a.left>=innerWidth||a.width>innerWidth*1.1||a.height>innerHeight||
      (a.width===b.width&&a.height===b.height&&a.top===b.top&&a.left===b.left)){
      if(out)dispose()
      return
    }
    const duration=out?195:240
    const from=originFrame(a,b,parseFloat(getComputedStyle(source).borderTopLeftRadius)||9)
    const to={transform:'translate3d(0,0,0) scale(1)',clipPath:'inset(0px 0px round '+(parseFloat(getComputedStyle(el).borderTopLeftRadius)||0)+'px)'}
    const page=!source.matches('img')||!el.matches('img')
    // The underlying filename/card stays visible as the sheet appears.
    const frames=out?[to,from]:[from,to]
    const animate=(target,keys,options={})=>group.push(target.animate(keys,{duration,fill:'both',...options}))
    animate(el,frames,{easing:out?'cubic-bezier(.38,0,.32,1)':'cubic-bezier(.19,.78,.24,1)'})
    if(page)animate(el,out?[{opacity:1},{opacity:1,offset:.49},{opacity:0}]:
      [{opacity:0},{opacity:1,offset:.66},{opacity:1}])
    if(out||performance.now()-start<260)for(const node of chrome)animate(node,{opacity:out?[1,0]:[0,1]},
      {duration:duration*.58,delay:out?0:duration*.23,easing:'ease-out'})
    if(out)animate(modal,{opacity:[1,0]},{easing:'ease-in'})
    const driver=group[0]
    driver.onfinish=driver.oncancel=()=>{if(group[0]===driver)settle()}
  }
  return {
    show(file,panel){
      if(closing){settle();return}
      cancel()
      shown={element:panel.querySelector('.hero,.site,.paper,.model'),id:file.id}
      if(first){
        first=false
        modal.classList.remove('entering')
        play(false)
      }
    },
    close(){
      if(closing)return
      closing=true
      if(group.length){
        // Closing early continues from the exact painted position.
        for(const anim of group)anim.reverse()
      }else play(true)
    },
    get closing(){return closing},
    settle,cancel
  }
}
