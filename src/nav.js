import { ref, computed, watch } from 'vue'
import { projectOf, busy, notify } from './store'
import { app } from './native'
const hash = ref(location.hash)
export const path = computed(() => hash.value.slice(1).split('/'))
export const page = computed(() => path.value[0] || 'home')
export const current = computed(() => projectOf(path.value[1]))
export const selected = computed(() =>
  current.value?.takes.find((t) => t.id === path.value[2] && !t.deleted),
)
export const tabs = ['home', 'scripts', 'takes', 'queue', 'library', 'links', 'archive', 'trash']
// Aba que está por baixo quando um roteiro ou uma tomada está aberto
export const tab = ref(tabs.includes(page.value) ? page.value : 'scripts')
export const dialog = ref(''),
  target = ref(null),
  search = ref('')
const top = () => {
  const el = document.querySelector('.pane.on')
  if (el) el.scrollTo({ top: 0, behavior: el.scrollTop < 2500 ? 'smooth' : 'instant' })
}
function moved() {
  dialog.value = ''
  if (!tabs.includes(page.value)) return
  if (tab.value !== page.value) search.value = ''
  tab.value = page.value
}
// Sair do leitor volta ao editor, se foi de lá que ele abriu
let fromEditor = false
export function back() {
  if (page.value === 'read' && fromEditor) go('edit', current.value)
  else go(tab.value)
}
// Botão voltar do celular: fecha o que está por cima, volta à aba de origem e só então sai
window.voltar = () => {
  if (busy.value) notify('Pause e finalize a gravação antes de sair.')
  else if (dialog.value) dialog.value = ''
  else if (!tabs.includes(page.value)) back()
  else if (tab.value !== 'home') go('home')
  else return false
  return true
}
window.aviso = notify
if (app) watch(page, (p) => app.escuro(p === 'read'), { immediate: true })
export function go(name, p, t) {
  if (busy.value) return notify('Pause e finalize a gravação antes de sair.')
  const next = '#' + [name, p?.id, t?.id].filter(Boolean).join('/')
  if (next === (hash.value || '#home')) {
    dialog.value = ''
    return top()
  }
  if (name === 'read') fromEditor = page.value === 'edit'
  // No aplicativo o caminho de volta é o de cima; no navegador, o histórico normal.
  history[app ? 'replaceState' : 'pushState'](null, '', next)
  hash.value = next
  moved()
}
export function open(name, obj = null) {
  target.value = obj
  dialog.value = name
}
addEventListener('popstate', () => {
  if (busy.value) {
    history.pushState(null, '', hash.value || '#home')
    return notify('Pause e finalize a gravação antes de sair.')
  }
  hash.value = location.hash
  moved()
})
addEventListener('beforeunload', (e) => {
  if (busy.value) {
    e.preventDefault()
    e.returnValue = true
  }
})
