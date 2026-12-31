const names = ['凝露', '双生', '星沫', '融合'],
  families = ['流雾', '液滴', '雾滴循环']
const all = Array.from({length: families.length * names.length}, (_, i) => i)
const title = (i) => families[i >> 2] + ' · ' + names[i % 4]
const storageKey = 'dsh-file-preview:mark-effects:v1'
// The four shapes repeat in each family. Default to 液滴 · 星沫.
const defaultPin = families.indexOf('液滴') * names.length + names.indexOf('星沫')
const pref = {mode: 2, fav: [], pin: defaultPin, last: null}
try {
  const saved = JSON.parse(localStorage.getItem(storageKey))
  if (saved) {
    if ([0, 1, 2].includes(saved.mode)) pref.mode = saved.mode
    if (Array.isArray(saved.fav)) pref.fav = all.filter((i) => saved.fav.includes(i))
    for (const k of ['last', 'pin']) if (all.includes(saved[k])) pref[k] = saved[k]
  }
} catch {}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(pref))
  } catch {}
}
function pool() {
  return pref.mode === 0 ? all : pref.mode === 1 ? pref.fav : [pref.pin]
}
function draw(exclude = pref.last) {
  const choices = pool(),
    valid = choices.length > 1 ? choices.filter((i) => i !== exclude) : choices
  return valid.length ? valid[Math.floor(Math.random() * valid.length)] : null
}
export {names, families, all, title, pref, save, pool, draw}
export function rememberEffect(id) {
  if (id === null || id === pref.last) return
  pref.last = id
  save()
}
