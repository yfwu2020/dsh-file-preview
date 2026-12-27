import {optionRelay} from './mark-gestures.js'
import {snapshotHTML,listenForSnapshot} from './html-snapshot.js'
import {fitHTML} from './fit-html.js'

// Runs entirely inside the opaque frame. Keep both functions self-contained.
function bootstrap(fit){
  const life=new AbortController()
  const {signal}=life
  window.addEventListener('pagehide',()=>life.abort(),{once:true})
  document.addEventListener('DOMContentLoaded',()=>fit(null,signal),{once:true,signal})
  window.addEventListener('keydown',e=>{
    if(!e.isTrusted||e.defaultPrevented||e.repeat||e.isComposing||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return
    if(e.key!=='Escape'&&e.key!==' ')return
    if(e.target.isContentEditable||e.target.closest?.('input,textarea,select,button,video,audio,[role="button"]'))return
    e.preventDefault()
    parent.postMessage('dsh-file-preview:close','*')
  },{signal})
}

const policy=[
  "default-src 'none'", "base-uri 'none'", "form-action 'none'",
  "script-src 'unsafe-inline' data: blob:", "style-src 'unsafe-inline' data: blob:",
  "img-src data: blob:", "font-src data: blob:", "media-src data: blob:",
  "worker-src blob:", "connect-src data: blob:", "frame-src 'none'", "object-src 'none'"
].join('; ')
const capture=';('+optionRelay+')(window);('+listenForSnapshot+')('+snapshotHTML+');'
const prefix=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">
<style>html{overscroll-behavior:contain}</style><script>(${bootstrap})(${fitHTML})${capture}</script>`

export function interactivePage(html,signal){
  const frame=document.createElement('iframe')
  frame.className='site'
  frame.title='网页交互预览'
  // Never combine allow-scripts and allow-same-origin on a preview.
  frame.setAttribute('sandbox','allow-scripts')
  frame.referrerPolicy='no-referrer'
  frame.srcdoc=prefix+html
  signal.addEventListener('abort',()=>{
    // Destroy the browsing context, including its animation loop and canvases.
    frame.remove()
    frame.removeAttribute('srcdoc')
  },{once:true})
  return frame
}

// Only the private bootstrap has a CSP nonce while the pointer is moving.
// Activate authored scripts inside the same opaque browsing context on commit.
function deferredBoot(fit){
  const nonce=document.currentScript.nonce
  const scope=new AbortController()
  window.addEventListener('pagehide',()=>scope.abort(),{once:true})
  document.addEventListener('DOMContentLoaded',()=>fit(null,scope.signal),{once:true})
  async function activate(e){
    if(e.source!==parent||e.data!=='dsh:confirm-page')return
    window.removeEventListener('message',activate)
    for(const old of document.querySelectorAll('script:not([nonce])')){
      if(old.type&&!/^(?:module|(?:text|application)\/javascript)$/i.test(old.type))continue
      if(old.src&&!old.src.startsWith('data:text/javascript'))continue
      const next=document.createElement('script')
      next.nonce=nonce
      next.type=old.type
      next.textContent=old.textContent
      const wait=old.src||old.type==='module'?new Promise(resolve=>{
        next.onload=next.onerror=resolve
      }):null
      if(old.src)next.src=old.src
      old.replaceWith(next)
      if(wait)await wait
    }
    document.dispatchEvent(new Event('DOMContentLoaded',{bubbles:true}))
    window.dispatchEvent(new Event('load'))
    window.dispatchEvent(new Event('resize'))
  }
  window.addEventListener('message',activate,{signal:scope.signal})
}
export function deferredPage(html){
  const frame=document.createElement('iframe')
  frame.className='site'
  frame.title='网页预览'
  frame.setAttribute('sandbox','allow-scripts')
  frame.referrerPolicy='no-referrer'
  const nonce=crypto.randomUUID().replaceAll('-','')
  const gated=policy.replace("script-src 'unsafe-inline' data: blob:","script-src 'nonce-"+nonce+"'")
  frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+gated+
    '"><style>html{overscroll-behavior:contain}</style><script nonce="'+nonce+'">('+deferredBoot+')('+fitHTML+')'+capture+'</script>'+html
  return frame
}
