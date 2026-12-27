import {workspaceRequest} from './workspace.js'
import {classify} from './session.js'
import {openFile} from './navigation.js'

// Only explicitly referenced assets below the document's directory. DSH
// resolves baseFile in the original session and enforces workspace access.
const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',
  webp:'image/webp',avif:'image/avif',svg:'image/svg+xml',ico:'image/x-icon',
  js:'text/javascript',mjs:'text/javascript',css:'text/css',woff:'font/woff',
  woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'}
function relative(url){
  let path
  try{path=decodeURIComponent(url.split(/[?#]/)[0])}catch{return}
  if(!path||/^\//.test(path)||/[\\:\x00-\x1f\x7f?#]/.test(path)||path.split('/').includes('..'))return
  return path.replace(/^(?:\.\/)+/,'')
}
function dataURL(type,bytes){
  const chunks=[]
  for(let i=0;i<bytes.length;i+=24576)chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return 'data:'+type+';base64,'+chunks.join('')
}
function resources(ctx,id,file,signal){
  const pending=new Map(),queue=[]
  let expanded=24*1024*1024
  let count=0,budget=16*1024*1024
  async function load(path,type){
    const result=await workspaceRequest(ctx,'readBytes',id,path,{baseFile:file.path},signal)
    if(signal.aborted||!result?.ok||result.value.eof===false)return
    const bytes=result.value.data
    if(bytes.byteLength>budget)return
    budget-=bytes.byteLength
    if(type==='text/css')return new TextDecoder().decode(bytes)
    return dataURL(type,bytes)
  }
  function pump(){
    while(count<3&&queue.length){
      const {path,type,resolve}=queue.shift()
      if(signal.aborted||!budget){resolve();continue}
      count++
      load(path,type).then(resolve,()=>resolve()).finally(()=>{count--;pump()})
    }
  }
  return (ref,kind)=>{
    if(!file.path||signal.aborted||!ref||ref.length>4096)return
    const path=relative(ref)
    if(!path)return
    const type=mime[path.split('.').pop().toLowerCase()]
    if(typeof type!=='string'||!kind.test(type))return
    if(!pending.has(path)&&pending.size<48)pending.set(path,new Promise(resolve=>{
      queue.push({path,type,resolve});pump()
    }))
    return pending.get(path)?.then(value=>{
      if(!value||value.length>expanded)return
      expanded-=value.length
      return value
    })
  }
}

async function cssURLs(css,base,resource){
  const matches=[]
  for(const m of css.matchAll(/url\(\s*(['"]?)([^'"()\s]+)\1\s*\)/gi)){
    if(matches.length===128)break
    if(m[2].length<=4096)matches.push(m)
  }
  const urls=await Promise.all(matches.map(m=>relative(m[2])&&resource(base+m[2],/^(image|font)\//)))
  for(let i=matches.length-1;i>=0;i--){
    if(!urls[i])continue
    const m=matches[i]
    css=css.slice(0,m.index)+'url("'+urls[i]+'")'+css.slice(m.index+m[0].length)
  }
  return css
}

// The sandbox gets a self-contained document, never a file reader or a
// network exception. Parse in an inert template, not in the host document.
export async function packPage(ctx,id,file,html,signal){
  if(!file.path||!/(?:\b(?:src|href)\s*=|url\s*\()/i.test(html))return html
  const get=resources(ctx,id,file,signal)
  // A detached HTML document preserves the head/body and their classes.
  // It has no browsing context and cannot execute the author's scripts.
  const doc=document.implementation.createHTMLDocument('')
  doc.documentElement.innerHTML=html
  const root=html.match(/^\s*(?:<!doctype[^>]*>\s*)?<html(\s[^>]*)>/i)
  if(root){
    const tpl=document.createElement('template')
    tpl.innerHTML='<div'+root[1]+'></div>'
    for(const attr of tpl.content.firstElementChild?.attributes||[]){
      try{doc.documentElement.setAttribute(attr.name,attr.value)}catch{}
    }
  }
  const tasks=[]
  for(const el of doc.querySelectorAll('[style]')){
    const css=el.getAttribute('style')
    if(/url\(/i.test(css))tasks.push(cssURLs(css,'',get).then(value=>el.setAttribute('style',value)))
  }
  for(const el of doc.querySelectorAll('img[src],script[src],link[href],style')){
    const ref=el.getAttribute('src')||el.getAttribute('href')
    const tag=el.localName
    if(tag==='style'){
      if(/url\(/i.test(el.textContent))tasks.push(cssURLs(el.textContent,'',get).then(css=>{el.textContent=css}))
      continue
    }
    if(tag==='link'&&!el.relList.contains('stylesheet'))continue
    const job=get(ref,tag==='link'?/^text\/css$/:tag==='script'?/^text\/javascript$/:/^image\//)
    if(!job)continue
    tasks.push(job.then(async value=>{
      if(!value)return
      if(tag==='link'){
        const path=relative(ref)
        const css=await cssURLs(value,path.slice(0,path.lastIndexOf('/')+1),get)
        el.setAttribute('href',dataURL('text/css',new TextEncoder().encode(css)))
      }else el.setAttribute('src',value)
    }))
  }
  if(!tasks.length)return html
  await Promise.all(tasks)
  signal.throwIfAborted()
  return doc.documentElement.outerHTML
}

export function decorateMarkdown(paper,ctx,id,file,signal,open){
  const get=resources(ctx,id,file,signal)
  for(const alt of paper.querySelectorAll('.image-alt[data-url]')){
    const ref=alt.dataset.url
    const source=/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(ref)?Promise.resolve(ref):get(ref,/^image\//)
    if(!source)continue
    source.then(url=>{
      if(!url||signal.aborted||!alt.parentNode)return
      const img=document.createElement('img')
      img.alt=alt.textContent
      img.loading='lazy'
      img.decoding='async'
      img.onerror=()=>img.replaceWith(alt)
      img.src=url
      alt.replaceWith(img)
    })
  }
  for(const link of paper.querySelectorAll('.link[title]')){
    const url=link.title
    let activate
    if(/^https?:\/\//i.test(url)){
      activate=()=>{
        const a=document.createElement('a')
        a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.click()
      }
    }else if(url.startsWith('#')){
      activate=()=>{
        let hash
        try{hash=decodeURIComponent(url.slice(1)).toLowerCase()}catch{return}
        const title=[...paper.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(el=>
          el.textContent.trim().toLowerCase().replace(/\s+/g,'-')===hash)
        title?.scrollIntoView({block:'start'})
      }
    }else if(file.path&&relative(url)){
      const path=file.path.slice(0,file.path.lastIndexOf('/')+1)+relative(url)
      const name=path.split('/').pop()
      const target={path,name,...classify(name)}
      activate=()=>open?open(target):openFile(ctx,id,target,undefined,signal)
    }
    if(!activate)continue
    link.tabIndex=0
    link.setAttribute('role','link')
    link.onclick=activate
    link.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();activate()}}
  }
}
