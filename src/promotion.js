// Match by the physical pane AND the DSH resource. Only a confirmed fan
// selection can offer a live panel. Never borrow from another split or tab.
export const pictures='png jpg jpeg webp gif bmp avif ico svg'.split(' ')
export const markdown=['md','markdown','mdx']
export const sources='css scss js mjs cjs ts mts cts tsx jsx json jsonl xml yml yaml py java swift rs go rb sql c h cc cpp hpp cs php vue sh zsh ini toml'.split(' ')
export const models=['stl','obj','glb']
export const pages=['html','htm','xhtml']
const supported=new Set([...pictures,...markdown,...sources,...models,...pages,'pdf'])
export const panelData=new WeakMap()
// The dock may rebuild a pane's DOM while replacing its active tab.
// The enclosing sidebar and the pane ID survive that replacement.
const seats=new WeakMap()
function pendingIn(host){
  const root=host.closest('[data-sidebar-right-panel]')
  if(!root)return
  const pane=host.closest('[data-dockkit-pane],[data-dockkit-float]')
  const key=pane?.dataset.dockkitPane??pane?.dataset.dockkitFloat??''
  let map=seats.get(root)
  if(!map)seats.set(root,map=new Map())
  return {map,key}
}
function lookup(host){
  const slot=pendingIn(host)
  return slot?.map.get(slot.key)
}
export function pendingCopy(host,address){
  const entry=lookup(host)
  if(entry?.address===address&&entry.data.capture&&entry.panel.isConnected)return entry
}
const visible=new WeakMap()

export function eligible(panel,address,stat){
  const data=panelData.get(panel)
  if(address&&data?.capture&&data.capture===stat?.capture&&panel.querySelector('img.hero'))return data
  if(!address||!data?.version||stat?.version!==data.version||
    !supported.has(address.split('.').pop().toLowerCase()))return
  if(data.absolutePath&&stat.absolutePath&&stat.absolutePath!==data.absolutePath)return
  if(panel.querySelector('img.hero,.paper.markdown,.paper[data-quick-source],canvas.model,.site.pdf canvas'))return data
  if(data.frameReady&&panel.querySelector('iframe.site')&&panel.moveBefore)return data
}
export function offer(host,address,panel,data,release,take){
  const {map,key}=pendingIn(host)
  map.get(key)?.release()
  const dispose=data.retain?.()
  const entry={address,panel,data,release,dispose,take}
  map.set(key,entry)
  return ()=>{
    if(map.get(key)!==entry)return
    map.delete(key)
    dispose?.()
  }
}
export function claim(host,address,version,copyId){
  const entry=lookup(host)
  if(!entry||entry.address!==address)return
  if(entry.data.capture?entry.panel.dataset.fileId!==copyId:copyId!==undefined)return
  const {map,key}=pendingIn(host)
  if((version&&entry.data.version!==version)||!entry.panel.isConnected){
    entry.release()
    return
  }
  map.delete(key)
  entry.take()
  return entry
}

export function publishImage(host,path,image,signal){
  const content=host.closest('[data-textpreview-content]')
  if(!content)return
  visible.set(content,{path,image})
  signal.addEventListener('abort',()=>{
    if(visible.get(content)?.image===image)visible.delete(content)
  },{once:true})
}
export function currentImage(host,path){
  const ready=visible.get(host.closest('[data-textpreview-content]'))
  if(ready?.path===path)return ready.image
  const entry=lookup(host)
  if(entry?.data.absolutePath===path)return entry.panel.querySelector('img.hero')
}
