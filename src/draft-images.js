import {addMarkedImage} from './mark-attachment.js'

// A composer owns a separate, ordered image collection. Never infer ownership
// from file names or from the conversation's published messages.
function imageFile(a) {
  const type = a.file.type.split('/')[1]?.toUpperCase() || 'PNG'
  return {
    id: a.id,
    name: a.file.name || '图片.' + type.toLowerCase(),
    kind: '图片',
    type,
    from: '待发送图片',
    size: a.file.size,
    draftUrl: a.previewUrl
  }
}

export function draftImages(ctx, node) {
  const button = node.closest?.('button[aria-busy]')
  const card = button?.closest('[data-composer-card]')
  const image = card && button.querySelector('img')
  const id = card?.dataset.composerSession || card?.closest('[data-conversation-session]')?.dataset.conversationSession
  if (!image || !id) return
  const sessions = ctx.get('sessions'),
    binding = sessions.binding(id)
  const service = ctx.get('conversation')
  if (!binding?.ctx || !service?.resolveDraftAttachments) return
  const input = service.input.for(binding.ctx)
  const snapshot = () => input.state.getSnapshot()
  const images = service
    .resolveDraftAttachments(snapshot().attachmentIds)
    .filter((a) => a.kind === 'image' && a.previewUrl && a.file)
  const initial = images.findIndex((a) => a.previewUrl === image.src)
  if (initial < 0) return
  const files = images.map(imageFile)
  function checkSource(original) {
    const {attachmentIds: ids, phase} = snapshot()
    if (
      sessions.binding(id) !== binding ||
      input.disposed ||
      !['plain', 'claimed'].includes(phase) ||
      !ids.includes(original.id) ||
      service.resolveDraftAttachments([original.id])[0] !== original
    ) {
      throw Error('草稿已变化或正在发送，无法更新。可先复制或下载')
    }
    return ids
  }
  function append(index, file) {
    // Use the same composer admission checks as ordinary preview screenshots.
    checkSource(images[index])
    const editor = addMarkedImage(ctx, id, file)
    // A successful paste is final even if its thumbnail is not available yet.
    let updated
    try {
      const [next] = service.resolveDraftAttachments([snapshot().attachmentIds.at(-1)])
      if (next?.previewUrl && next.file) {
        updated = imageFile(next)
        images.push(next)
      }
    } catch {}
    return {editor, updated}
  }
  function replace(index, file) {
    const original = images[index]
    function check() {
      const ids = checkSource(original)
      // DSH exposes append/remove but no replace action. Only use its
      // single-publication path on shells with this exact snapshot contract.
      if (
        input.attachmentIds !== ids ||
        typeof input.publish !== 'function' ||
        typeof service.createDrafts !== 'function' ||
        typeof service.releaseDraftAttachment !== 'function'
      ) {
        throw Error('当前版本无法原位保存，请复制或下载')
      }
      return ids
    }
    check()
    const ordinary = binding.session.getSnapshot().subagent === null
    const [next] = service.createDrafts(id, [file], ordinary)
    if (!next) throw Error('无法创建图片附件')
    let updated
    try {
      const ids = check()
      updated = imageFile(next)
      const changed = ids.map((v) => (v === original.id ? next.id : v))
      input.attachmentIds = changed
      try {
        input.publish()
      } finally {
        // If notification failed before publication, keep the old draft.
        if (snapshot().attachmentIds === ids) input.attachmentIds = ids
      }
      if (snapshot().attachmentIds !== changed) throw Error('草稿更新失败')
    } catch (error) {
      if (!snapshot().attachmentIds.includes(next.id)) {
        service.releaseDraftAttachment(next.id)
        throw error
      }
    }
    images[index] = next
    try {
      service.releaseDraftAttachment(original.id)
    } catch {}
    return updated
  }
  return {id, files, initial, image, replace, append}
}
