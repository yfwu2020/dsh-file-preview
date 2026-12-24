import {isMarkdown} from './session.js'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const languages={bash,c,cpp,csharp,css,go,ini,java,javascript,json,kotlin,php,python,ruby,rust,scss,sql,swift,typescript,xml,yaml}
const aliases=new Map(Object.entries({
  js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',ts:'typescript',tsx:'typescript',
  mts:'typescript',cts:'typescript',html:'xml',vue:'xml',jsonl:'json',py:'python',rb:'ruby',rs:'rust',
  sh:'bash',zsh:'bash',shell:'bash',yml:'yaml',toml:'ini',cs:'csharp',h:'c',hpp:'cpp',cc:'cpp'
}))
export function grammar(lang){
  const key=lang.toLowerCase()
  const name=aliases.get(key)||key
  return Object.hasOwn(languages,name)?name:undefined
}
export function highlight(text,lang){
  const name=grammar(lang)
  // Never run language auto-detection over the entire file on the UI thread.
  if(!name||text.length>160000)return ''
  try{
    if(!hljs.getLanguage(name))hljs.registerLanguage(name,languages[name])
    return hljs.highlight(text,{language:name,ignoreIllegals:true}).value
  }catch{return ''}
}
let markdown
function parser(){
  if(markdown)return markdown
  const md=new MarkdownIt({html:false,highlight})
  // Preview files must not load remote images or navigate the host window.
  md.renderer.rules.image=(tokens,i)=>{
    const token=tokens[i]
    const label=token.content||'图片'
    const src=md.utils.escapeHtml(token.attrGet('src')||'')
    return '<span class="image-alt" data-url="'+src+'">'+md.utils.escapeHtml(label)+'</span>'
  }
  md.renderer.rules.link_open=(tokens,i)=>{
    const url=md.utils.escapeHtml(tokens[i].attrGet('href')||'')
    return '<span class="link" title="'+url+'">'
  }
  md.renderer.rules.link_close=()=>'</span>'
  markdown=md
  return md
}

export function renderText(el,file,text){
  if(file.kind==='代码'){
    const pre=document.createElement('pre')
    const code=document.createElement('code')
    const html=highlight(text,file.type)
    if(html)code.innerHTML=html
    else code.textContent=text
    pre.append(code)
    el.prepend(pre)
    return
  }
  if(isMarkdown(file.type,file.attachment?.mediaType)){
    try{
      // Match the sidebar's metadata fallback without interpreting YAML as headings.
      const meta=file.sidebarMarkdown && /^---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(text)
      const header=meta?.index===0?meta:null
      const html=parser().render(header?text.slice(header[0].length):text).trim()
      el.classList.add('markdown')
      el.innerHTML=html
      if(header?.[1].trim()){
        const metadata=document.createElement('pre')
        metadata.className='frontmatter'
        metadata.textContent=header[1].trimEnd()
        el.prepend(metadata)
      }
      return
    }catch{el.classList.remove('markdown')}
  }
  const p=document.createElement('p')
  p.textContent=text
  el.append(p)
}
