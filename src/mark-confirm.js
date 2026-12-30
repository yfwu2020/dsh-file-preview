import {make} from './content.js'
import {button} from './mark-ui.js'

// Nothing is written to the draft until one of the labelled save actions
// is chosen. A crop is always an explicit choice, never an implicit trim.
export function confirmDraft(dialog, changes, finish) {
  const {ink, region, number} = changes
  const sheet = make('dialog', 'confirm')
  sheet.setAttribute('aria-labelledby', 'save-title')
  const title = make('strong', '', ink ? '保存这张图片的标记？' : '用截图替换这张图片？')
  title.id = 'save-title'
  const note = make('p', '', '只替换输入框里的这张图片，原文件不变。')
  const actions = make('div')
  sheet.append(title, note, actions)
  dialog.append(sheet)
  function choose(result) {
    sheet.close()
    sheet.remove()
    finish(result)
  }
  const back = button(actions, '继续编辑', null, () => choose('back'))
  button(actions, '不保存', null, () => choose('discard'))
  if (region) {
    if (ink) sheet.classList.add('with-crop')
    const label = '保存截图 ' + number + ' · ' + region.w + ' × ' + region.h
    button(actions, label, null, () => choose('crop'))
  }
  if (ink) button(actions, region ? '保存整图' : '保存到草稿', null, () => choose('save'))
  sheet.oncancel = (e) => {
    e.preventDefault()
    choose('back')
  }
  sheet.showModal()
  back.focus({preventScroll: true})
  return () => choose('back')
}
