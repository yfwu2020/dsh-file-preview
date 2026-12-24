import {classify,isMarkdown} from './session.js'

const owner='@deepseek-ai/dsh-client-ui-sidebar-documentpreview'
function builtin(path){
  const {type,kind}=classify(path)
  return isMarkdown(type)?'markdown':({'图片':'image','代码':'code','网页':'html','PDF':'pdf'})[kind]
}

// DSH's own viewer menu dispatches selected(tabId, rendererId). Sharing
// the parent session store gives us the same action without opening a menu
// or changing the matching order for other tabs.
export function documentStore(ctx){
  return ctx.slots.entriesOfSlot?.('sidebar.right.pane.tab')
    ?.find(entry=>entry.options.key===owner)?.store
}

export function useNativeViewer(ctx,props,tab,path){
  if(!path||!tab.id||tab.signal?.aborted||typeof props.actions?.selected!=='function')return false
  if(tab.contentId&&tab.contentId!==props.resourceAddress)return false
  const registry=ctx.get('documentPreviews')
  const kind=builtin(path)
  if(!kind)return false
  const candidates=registry.candidates?.(path)||[]
  let id=owner+'/'+kind
  if(!candidates.some(def=>def.id===id)){
    // DSH appends the plain text body after suffix matching.
    if(!['markdown','code'].includes(kind))return false
    id=owner+'/text'
    if(!registry.getSnapshot?.().some(def=>def.id===id))return false
  }
  try{props.actions.selected(tab.id,id);return true}catch{return false}
}

// DSH adds plain text after suffix matching. Hide the toolbar control for
// automatic selection and native fallback alike, without removing the
// registered viewers or touching controls on unrelated file types.
export function hideDuplicateViewers(registry,key,types){
  if(!registry.getSnapshot||!registry.subscribe)return
  const style=document.createElement('style')
  const update=()=>{
    const definitions=registry.getSnapshot()
    const viewer=definitions.find(d=>d.id===key)
    const hasText=definitions.some(d=>d.id===owner+'/text')
    const native=new Set(),external=new Set()
    for(const def of definitions){
      if(def.id===key)continue
      const builtin=def.id.startsWith(owner+'/')
      for(const suffix of def.extensions){
        const name=suffix.toLowerCase().replace(/^\./,'')
        if(builtin)native.add(name)
        // Keep third-party choices even for compound suffixes.
        else external.add(name.split('.').pop())
      }
    }
    const extensions=viewer?types.filter(ext=>!external.has(ext)&&
      (native.has(ext)||(hasText&&!viewer.binaryExtensions?.includes(ext)))):[]
    const viewers='[data-document-preview="'+key+'"],[data-document-preview^="'+owner+'/"]'
    const files=extensions.map(ext=>'[data-textpreview-url$=".'+ext+'" i]').join(',')
    style.textContent=files?':is('+viewers+'):is('+files+') :is(span:has(> [data-document-viewer-menu]),[data-document-viewer-menu]){display:none!important}':''
  }
  update()
  document.head.append(style)
  const unsubscribe=registry.subscribe(update)
  return ()=>{unsubscribe();style.remove()}
}
