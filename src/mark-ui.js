import {make} from './content.js'
export const icons={
  effects:'M4 14a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M18 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
  smooth:'M3 17C7 17 6 7 10 7S13 17 16 17S19 7 21 7',
  crop:'M6 3v13a2 2 0 0 0 2 2h13M3 6h13a2 2 0 0 1 2 2v13',
  fill:'m4 13 9-9 7 7-9 9H9zM6 3l7 7M4 13h14M20 16q-4 5 0 5t0-5',
  more:'M5 12h.1M12 12h.1M19 12h.1',
  add:'M12 4v16M4 12h16',
  pen:'M4 16 16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  rect:'M3 5h18v14H3z',
  undo:'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  redo:'M15 5l6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  clear:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  close:'M5 5l14 14M19 5 5 19',
  download:'M12 3v12m-6-6 6 6 6-6M4 20h16',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  check:'M4 12l5 5L20 6'
}
export function button(parent,label,icon,click){
  const el=make('button')
  el.type='button'
  el.title=label
  el.setAttribute('aria-label',label)
  if(icon)el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg>'
  else el.textContent=label
  el.onclick=click
  parent.append(el)
  return el
}
