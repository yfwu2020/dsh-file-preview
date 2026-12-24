import theme from './theme.css'
import {make} from './content.js'

// DSH sets this boolean attribute after resolving its own appearance
// preference. Its choice can be the opposite of the OS preference.
export function bindTheme(root,signal,onChange){
  root.append(make('style','',theme))
  const sync=()=>root.host.dataset.mode=document.body.hasAttribute('data-ds-dark-theme')?'dark':'light'
  const observer=new MutationObserver(()=>{sync();onChange?.()})
  observer.observe(document.body,{attributes:true,attributeFilter:['data-ds-dark-theme']})
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  sync()
}
export function statusFor(parent,signal){
  const node=make('span','preview-status')
  node.setAttribute('role','status')
  node.hidden=true
  parent.append(node)
  let timer
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
  return message=>{
    clearTimeout(timer)
    node.textContent=message
    node.hidden=false
    timer=setTimeout(()=>node.hidden=true,2600)
  }
}
