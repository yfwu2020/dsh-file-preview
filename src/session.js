// File references are identified by occurrence, not basename. Repeated mentions in
// separate messages retain their position even when the underlying path is shared.
export function resolvePath(raw, cwd = '', literal = false) {
  if (typeof raw !== 'string') return
  let path
  try { path = literal ? raw : decodeURIComponent(raw.split('#')[0]).replace(/:\d+(?::\d+|-\d+)?$/, '') } catch { return }
  path = path.replaceAll('\\', '/')
  if (!path || path.endsWith('/') || path.split('/').includes('..') || /[\x00-\x1f\x7f?]/.test(path) || path.startsWith('//') ||
    (/^[\w+.-]+:/.test(path) && !/^[a-z]:\//i.test(path))) return
  if (!/^(?:\/|[a-z]:\/)/i.test(path)) {
    if (!cwd) return
    path = cwd.replaceAll('\\','/').replace(/\/$/,'')+'/'+path.replace(/^(\.\/)+/,'')
  }
  return path
}
export function isMarkdown(type,mime=''){
  return /^(MD|MDX|MARKDOWN)$/.test(type)||/^text\/markdown\s*(?:;|$)/i.test(mime)
}
export function classify(name, mime='') {
  const ext = name.match(/\.([a-z\d]{1,12})$/i)?.[1].toLowerCase() || ''
  const type = ext.toUpperCase() || 'FILE'
  const kind = /^image\//.test(mime)||/^(png|jpe?g|bmp|gif|avif|svg|webp|ico)$/.test(ext)?'图片':
    /^(stl|obj|glb)$/.test(ext)?'3D 模型':
    /^(html?|xhtml)$/.test(ext)?'网页':
    /^(mp4|webm|mov|m4v)$/.test(ext)||mime.startsWith('video/')?'视频':
    /^(mp3|m4a|wav|flac|ogg|aac)$/.test(ext)||mime.startsWith('audio/')?'音频':
    /^(csv|tsv)$/.test(ext)?'表格':
    /^(txt|log)$/.test(ext)||isMarkdown(type,mime)?'文档':
    /^(css|scss|js|mjs|cjs|ts|mts|cts|tsx|jsx|json|jsonl|xml|yml|yaml|py|java|swift|rs|go|rb|sql|c|h|cc|cpp|hpp|cs|php|vue|sh|zsh|ini|toml)$/.test(ext)||mime.startsWith('text/')?'代码':
    ext==='pdf'?'PDF':'其他'
  return {type,kind}
}
// Use the tool's structured arguments. Never treat thought text, command output
// or a DOM label as permission to read an arbitrary filesystem path.
function toolFiles({name,arguments:args}){
  if(typeof args==='string')try{args=JSON.parse(args)}catch{return []}
  if(!args||typeof args!=='object')return []
  if(name==='apply_patch'){
    if(typeof args.input!=='string')return []
    return Array.from(args.input.matchAll(/^\*\*\* (?:Add|Update) File: ([^\r\n]+)(?:\r?\n\*\*\* Move to: ([^\r\n]+))?/gm),
      m=>({raw:m[2]||m[1],name}))
  }
  let raw=args.file_path||args.path
  if(name==='str_replace_editor'){
    if(!['view','create','insert','str_replace'].includes(args.command))return []
  }else if(!['read','read_image','write','edit'].includes(name))return []
  const reading=name==='read'||name==='read_image'||args.command==='view'
  return typeof raw==='string'&&raw?[{raw,reading,name}]:[]
}

export function collect(entries,cwd) {
  const files=[],calls=new Map(),outputs=new Map()
  let round=0
  for(const row of entries){
    const e=row.event||row, d=e.data||{}
    if(e.type==='turn/start'){round=d.turn??round+1;continue}
    const input=e.type==='user/message'
    if(e.type==='tool/call'){
      const targets=toolFiles(d)
      if(d.callId!=null&&targets.length)calls.set(String(d.callId),{targets,turn:d.turn??round})
      continue
    }
    const nested=e.type==='tool/ptc-dispatch'
    if(!input&&!nested&&!['assistant/message','tool/result','deliverables/presented'].includes(e.type))continue
    const msg=d.message||d
    const callId=String(msg.source?.callId??d.callId)
    if(e.surfaceOp&&e.surfaceOp!=='append')continue
    const call=e.type==='tool/result'?calls.get(callId):null
    const targets=nested?toolFiles(d):call?.targets
    if(call)calls.delete(callId)
    if(msg.isError||d.error||d.meta?.stopped)continue
    const blocks=typeof msg.content==='string'?[{type:'text',text:msg.content}]:msg.content
    let n=0
    const turn=d.turn??call?.turn??round
    function add(attachment,raw,alias,tool){
      const path=resolvePath(raw,cwd,!!tool||e.type==='deliverables/presented')
      if(!attachment&&!path)return
      const name=path?.split('/').pop()||attachment?.name||'附件'
      const from=input?'输入':tool?.reading?'过程':'输出'
      const key=path&&!input?turn+'/'+path:null
      let file=key&&outputs.get(key)
      if(!file){
        file={id:[e.seq??msg.id??files.length,e.type,n++].join('/'),path,attachment,name,from,
          time:e.time,round:turn,...classify(name,attachment?.mediaType)}
        if(key)outputs.set(key,file)
        files.push(file)
      }else if(from==='输出'){
        file.from='输出'
        if(tool&&!tool.reading)file.attachment=undefined
      }
      if(alias)file.alias=alias
      if(tool){
        ;(file.tools??=[]).push(tool)
        if(!tool.reading)file.revision=e.seq
      }
      if(attachment&&path){
        file.previewAttachment=attachment
        if(file.from==='过程')file.attachment=attachment
      }
      return file
    }
    let captured
    if(e.type==='deliverables/presented'&&Array.isArray(d.files)){
      for(const file of d.files)add(null,file?.path,file?.name)
    }else if(targets?.length){
      for(const tool of targets){
        const actual=targets.length===1&&typeof d.meta?.path==='string'?d.meta.path:tool.raw
        if(tool.name==='read_image'&&Array.isArray(blocks)){
          captured=blocks.find(b=>b?.type==='image'&&b.attachment)
        }
        add(captured?.attachment,actual,null,tool)
      }
    }
    if(!Array.isArray(blocks))continue
    for(const b of blocks){
      if(!b||b===captured)continue
      if(b.type==='image'||b.type==='file'){
        add(b.attachment,b.path,b.name)
      }else if(b.type==='text'&&!nested&&e.type!=='tool/result'&&typeof b.text==='string'){
        const text=b.text.replace(/```[\s\S]*?```|`[^`\n]*`/g,'')
        for(const m of text.matchAll(/!?\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s()]+(?:\([^()]*\)[^\s()]*)*))(?:\s+"[^"]*")?\s*\)/g))
          add(null,m[2]||m[3],m[1])
      }
    }
  }
  return files
}
export function sessionDirectory(ctx,id){
  const sessions=ctx.get('sessions')
  const binding=sessions.binding(id)
  if(!binding)return ''
  const live=binding.session.projections?.faceOf('workingDirectory')?.getSnapshot()
  const state=sessions.list.getSnapshot()
  return typeof live==='string'?live:state.projectionsBySession?.[id]?.values?.workingDirectory||
    state.byId?.[id]?.projectionValues?.workingDirectory||state.byId?.[id]?.cwd||''
}
export function snapshot(ctx,id){
  const binding=ctx.get('sessions').binding(id)
  return binding?collect(binding.eventSource.getSnapshot().entries,sessionDirectory(ctx,id)):[]
}
function toolIndex(item,files,turn,tool){
  const label=item.textContent.trim().replaceAll('\\','/').replace(/^\.\//,'')
  if(!label||item.hasAttribute('aria-expanded')||(tool.dataset.state&&tool.dataset.state!=='ok'))return -1
  const path=label.replace(/^~\//,'')
  const matches=[]
  for(const [i,f] of files.entries()){
    if(turn!=null&&String(f.round)!==turn)continue
    const targets=f.tools?.filter(t=>t.name===tool.dataset.tool)
    if(!targets?.length)continue
    const raw=targets.some(t=>t.raw.replaceAll('\\','/').replace(/^\.\//,'')===label)
    if(raw||f.path===label||f.path?.endsWith('/'+path))matches.push({i,exact:raw||f.path===label})
  }
  const exact=matches.filter(m=>m.exact)
  const candidates=exact.length?exact:matches
  return candidates.length===1?candidates[0].i:-1
}
export function matchFile(node,files,peek){
  const item=node?.closest?.('[data-presented-file]')?.querySelector('button[title]')||node?.closest?.('[data-message-attachments] [title],img,button,a,[data-path-label],[data-ref-chip]')
  if(!item)return -1
  const img=item.matches('img')?item:item.querySelector('img')
  const src=img?.getAttribute('src')
  const title=item.title||img?.alt||item.textContent.trim()
  let path
  if(src)try{path=new URL(src,document.baseURI).searchParams.get('path')}catch{}
  const turn=item.closest('[data-chat-turn]')?.dataset.chatTurn
  const tool=item.closest('[data-tool]')
  if(tool&&!img)return toolIndex(item,files,turn,tool)
  const all=files.map((f,i)=>({f,i}))
  const exact=all.filter(({f})=>(src&&(f.previewAttachment||f.attachment)&&f.kind==='图片'&&peek?.(f.previewAttachment||f.attachment)===src)||
    (path&&f.path===path)||(title&&f.path===title))
  const choices=exact.length?exact:all.filter(({f})=>title&&(f.name===title||f.alias===title||
    f.path?.endsWith('/'+title.replace(/^\.\//,''))))
  return (choices.find(({f})=>String(f.round)===turn)||choices.at(-1))?.i??-1
}
export function editable(node){
  return !!node?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[data-composer-card],.monaco-editor,.cm-editor')
}
export function groupFiles(files,by){
  const groups=new Map()
  files.forEach((f,i)=>{
    const key=by==='round'?'第 '+f.round+' 轮':by==='source'?f.from:by==='type'?f.kind:
      by==='date'&&f.time?new Date(f.time).toLocaleDateString('zh-CN'):'全部'
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(i)
  })
  return groups
}

// Respect DSH's paginated history. Only request earlier pages on explicit action.
// Stop if the host refuses a request or the session changes during loading.
export async function olderFiles(ctx,id,signal) {
  const sessions=ctx.get('sessions'),binding=sessions.binding(id)
  if(!binding)return []
  const source=binding.eventSource
  const initial=snapshot(ctx,id)
  let files=initial
  while(!signal.aborted&&source.getSnapshot().hasMore&&files.length===initial.length){
    const before=source.getSnapshot().entries[0]?.event?.seq
    await binding.session.loadOlder()
    if(signal.aborted||sessions.binding(id)!==binding)return []
    const after=source.getSnapshot().entries[0]?.event?.seq
    if(before===after)break
    files=snapshot(ctx,id)
  }
  return files
}
