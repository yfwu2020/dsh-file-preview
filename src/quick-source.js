import {grammar,highlight} from './render-text.js'

// Highlight once across all visible rows, retaining nested spans across
// line breaks (multiline comments and template strings). Only the escaped
// output of the bundled highlighter can reach innerHTML.
function numbered(html){
  const stack=[]
  const rows=html.replace(/<span[^>]*>|<\/span>|\n/g,token=>{
    if(token==='\n')return '</span>'.repeat(stack.length+1)+'\n<span class="line">'+stack.join('')
    if(token==='</span>')stack.pop()
    else stack.push(token)
    return token
  })
  return '<span class="line">'+rows+'</span>'
}

export function quickSource(paper,file,text,lang,wrap){
  const syntax=grammar(file.type)||grammar(lang||'')
  if(!syntax)return false
  const html=highlight(text,syntax)
  if(!html&&text)return false
  const header=document.createElement('div')
  header.className='source-label'
  header.textContent=lang||syntax
  const pre=document.createElement('pre')
  const code=document.createElement('code')
  code.innerHTML=numbered(html)
  pre.append(code)
  paper.dataset.quickSource=String(wrap)
  paper.append(header,pre)
  return true
}
