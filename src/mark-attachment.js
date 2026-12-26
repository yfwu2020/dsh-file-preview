// Address the exact editor. A document-level paste can target another session
// (e.g. a previously focused embedded composer). Never bubble or submit.
export function addMarkedImage(ctx,id,file){
  const binding=ctx.get('sessions').binding(id)
  const editors=[...document.querySelectorAll('[data-composer-card] [data-composer-input][contenteditable=true]')]
    .filter(node=>node.closest('[data-conversation-session]')?.dataset.conversationSession===id&&
      !node.closest('[hidden],[inert],[aria-hidden=true]')&&node.getClientRects().length)
  const editor=editors.find(node=>node.closest('[data-conversation-session]')?.dataset.conversationVariant==='main')||
    (editors.length===1&&editors[0])
  if(!editor||!binding?.ctx)throw Error('请先打开原会话的输入框，或复制图片')
  const input=ctx.get('conversation').input.for(binding.ctx)
  const ids=()=>input.state.getSnapshot().attachmentIds
  const before=ids()
  const transfer=new DataTransfer()
  transfer.items.add(file)
  editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,cancelable:true}))
  // The editor cancels even a rejected paste. Only an appended draft id
  // confirms admission through the host's size/count and busy checks.
  const after=ids()
  if(after.length!==before.length+1||!before.every((value,i)=>after[i]===value)){
    throw Error('未添加图片，请检查附件大小、数量或输入框状态')
  }
  return editor
}
