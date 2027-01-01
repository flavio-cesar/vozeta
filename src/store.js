import { app, download } from './native'
import { reactive, ref, computed, watch } from 'vue'
import { demo, examples, project, snapshot, take } from './seed'
import { uid, scriptOf, copy, markdown } from './script'

// gone: excluído de vez neste celular, mas guardado no computador
export const db = reactive({ projects: [], assets: [], pending: null, gone: [] })
export const isExample = (p) =>
  !!p.versions && examples.includes(p.title) && p.versions.length === 2 && p.versions[0].by === 'Agente' && p.takes.every((t) => t.demo && !t.decisions.length)
export const problem = ref(''),
  toast = ref(''),
  toastAction = ref(null), // { name, run }: botão dentro do aviso, como Desfazer
  busy = ref(false),
  online = ref(!!app || navigator.onLine)
export const active = computed(() => db.projects.filter((p) => !p.folder))
export const takes = (p) => p.takes.filter((t) => !t.deleted && !db.gone.includes(t.id))
export const total = computed(() =>
  [...db.projects.flatMap((p) => p.takes), ...db.assets].reduce((s, x) => s + x.bytes, 0),
)
// O que a Lixeira ocupa aqui. Nada sai dela sozinho: só a pessoa exclui de vez
export const trashed = computed(() =>
  db.projects
    .flatMap((p) => p.takes.filter((t) => p.folder === 'trash' || t.deleted))
    .concat(db.assets.filter((a) => a.deleted))
    .filter((x) => !x.demo && !db.gone.includes(x.id))
    .reduce((s, x) => s + x.bytes, 0),
)
let storage, timer
export function notify(msg, action = null) {
  toast.value = msg
  toastAction.value = action
  clearTimeout(timer)
  timer = setTimeout(() => (toast.value = ''), action ? 9000 : 3200)
}
// Espaço livre neste aparelho, em bytes
export async function room() {
  if (app) return app.livre()
  const x = await navigator.storage?.estimate?.().catch(() => null)
  return x?.quota ? x.quota - x.usage : Infinity
}
export const diskError = () =>
  (problem.value = 'Falha ao salvar. Verifique o espaço livre e baixe uma cópia antes de sair.')
function transaction(mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = storage.transaction('files', mode, { durability: 'strict' })
    const req = fn(tx.objectStore('files'))
    tx.oncomplete = () => resolve(req?.result)
    tx.onabort = () => reject(tx.error)
  })
}
// t: a tomada, quando ela já pode ter saído do catálogo
export const read = async (key, t) => (await transaction('readonly', (s) => s.get(key))) ?? (await inBlocks(key, t))
export const write = (key, data) => transaction('readwrite', (s) => s.put(data, key))
export const erase = (key) => transaction('readwrite', (s) => (s.delete(range(key)), s.delete(key)))
// ids do que há de áudio aqui, inteiro ou em blocos
export const keys = async () => (await transaction('readonly', (s) => s.getAllKeys())).map((k) => k.split('/')[0])

export const persist = () => write('data', copy(db))
export async function init() {
  if (navigator.locks)
    await new Promise((resolve, reject) =>
      navigator.locks
        .request('estudio-escrita', { ifAvailable: true }, (lock) => {
          if (!lock) {
            document.querySelector('#app').textContent =
              'O estúdio já está aberto. Feche a outra aba e recarregue para evitar conflito.'
            return
          }
          resolve()
          return new Promise(() => {})
        })
        .catch(reject),
    )
  storage = await new Promise((resolve, reject) => {
    const req = indexedDB.open('estudio-local', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  Object.assign(db, (await read('data')) || demo())
  if (db.pending) {
    const keys = await chunkKeys(db.pending.id)
    if (!keys.length) db.pending = null
    else db.pending.count = keys.length
  }
  await persist().catch(diskError)
  // A primeira mudança grava na hora; as seguidas, como digitar, juntas a cada 350 ms
  let rest, changed
  const flush = () => {
    clearTimeout(rest)
    rest = 0
    if (!changed) return
    changed = false
    rest = setTimeout(flush, 350)
    persist().catch(diskError)
  }
  watch(db, () => ((changed = true), rest || flush()), { deep: true })
  document.addEventListener('visibilitychange', () => document.hidden && flush())
  window.addEventListener('pagehide', flush)
  for (const e of ['online', 'offline']) window.addEventListener(e, () => (online.value = !!app || navigator.onLine))
}
export function create(data) {
  const p = project(data)
  p.versions.push(snapshot(p))
  db.projects.unshift(p)
  return db.projects[0]
}
export function checkpoint(p, by) {
  if (JSON.stringify(scriptOf(p)) !== JSON.stringify(scriptOf(p.versions[0] || {}))) {
    p.versions.unshift(snapshot(p, by))
    if (['Aprovado', 'Revisar'].includes(p.status)) p.status = 'Escrever'
  }
}
export function duplicate(p) {
  const q = create({ ...scriptOf(p), title: p.title + ' (cópia)', cover: p.cover })
  notify('Cópia criada')
  return q
}
export function folder(p, name) {
  p.folder = name
  notify(name === 'trash' ? 'Roteiro na lixeira' : name ? 'Roteiro arquivado' : 'Roteiro restaurado')
}
export function exportScript(p) {
  download(markdown(p), (p.title || 'Roteiro') + '.md')
}
export function setStatus(p, status) {
  p.status = status
  notify('Etapa atualizada')
}
export async function purge(item, keepRemote = false) {
  if (keepRemote) {
    // Some só daqui: no computador continua na lixeira
    for (const t of item.takes || [item]) if (!t.demo) await erase(t.id)
    db.gone.push(item.id)
    db.projects = db.projects.filter((p) => p.id !== item.id)
    db.assets = db.assets.filter((a) => a.id !== item.id)
    return notify('Apagado deste celular')
  }
  const ids = item.takes ? item.takes.map((t) => t.id) : [item.id]
  const data = copy(db)
  if (data.assets.some((a) => a.id === item.id)) {
    if (
      data.projects.some((p) =>
        p.takes.some((t) =>
          [...t.clips, ...t.decisions.flatMap((d) => d.clips)].some((c) => c.asset === item.id),
        ),
      )
    )
      return notify('Este som ainda faz parte de uma montagem.')
    data.assets = data.assets.filter((a) => a.id !== item.id)
  } else if (item.takes) data.projects = data.projects.filter((p) => p.id !== item.id)
  else for (const p of data.projects) p.takes = p.takes.filter((t) => t.id !== item.id)
  await transaction('readwrite', (s) => {
    for (const id of ids) {
      s.delete(id)
      s.delete(range(id))
    }
    s.put(data, 'data')
  })
  Object.assign(db, data)
  notify('Exclusão concluída')
}
const range = (id) => IDBKeyRange.bound(id + '/', id + '/~')
const chunkKeys = (id) => transaction('readonly', (s) => s.getAllKeys(range(id)))
const chunkName = (id, i) => id + '/' + String(i).padStart(9, '0')
export const chunk = (id, i, pcm) => write(chunkName(id, i), pcm)
export async function pendingAudio(d) {
  const keys = await chunkKeys(d.id)
  if (keys.some((k, i) => k !== chunkName(d.id, i)))
    throw Error('Faltam blocos de áudio. Preserve os dados para recuperação.')
  const blocks = await transaction('readonly', (s) => s.getAll(range(d.id)))
  const pcm = new Int16Array(blocks.reduce((n, v) => n + v.length, 0))
  let n = 0
  for (const v of blocks) {
    pcm.set(v, n)
    n += v.length
  }
  return { pcm, rate: d.rate }
}
export async function replaceDraft(pcm, start, end, delta) {
  const pending = copy(db.pending)
  for (const c of pending.comments)
    if (c.at != null) {
      if (c.at >= end) c.at += delta
      else if (c.at >= start) c.at = start
    }
  pending.count = 1
  await transaction('readwrite', (s) => {
    s.delete(range(pending.id))
    s.put(pcm, chunkName(pending.id, 0))
    s.put({ ...copy(db), pending }, 'data')
  })
  db.pending = pending
}
// Apaga a gravação pendente de vez. Libera o espaço antes de mexer no catálogo: com o disco cheio, a ordem importa
export async function discard() {
  await erase(db.pending.id)
  db.pending = null
  await persist().catch(diskError)
}
// Descartar não apaga: a gravação vira uma tomada na Lixeira. O áudio fica nos mesmos blocos em que foi gravado,
// então isto não copia nada e funciona com pouco espaço.
export async function shelve(p, audio, options) {
  const { id, rate, comments } = db.pending
  const t = take(options.name, audio.pcm.length / rate, audio.pcm.byteLength, id)
  Object.assign(t, copy(options), { comments: copy(comments), rate, deleted: true, discarded: true, script: scriptOf(p), scriptVersion: p.versions[0]?.id })
  const data = copy(db)
  data.projects.find((x) => x.id === p.id).takes.unshift(t)
  data.pending = null
  await write('data', data)
  p.takes.unshift(t)
  db.pending = null
  return p.takes[0]
}
// Guarda na Lixeira uma cópia do que vai ser trocado, como a gravação de antes de regravar um trecho
export async function setAside(p, audio, name, comments = []) {
  const t = take(name, audio.pcm.length / audio.rate, audio.pcm.byteLength)
  Object.assign(t, { comments: copy(comments), deleted: true, discarded: true, script: scriptOf(p), scriptVersion: p.versions[0]?.id })
  const data = copy(db)
  data.projects.find((x) => x.id === p.id).takes.push(t)
  await transaction('readwrite', (s) => {
    s.put(audio, t.id)
    s.put(data, 'data')
  })
  p.takes.push(t)
}
// Gravação por salvar de um roteiro guardado ou que já não existe: o roteiro volta, ou nasce outro para ela
export function homeForPending() {
  let p = projectOf(db.pending.project)
  if (!p) {
    p = create({ title: 'Gravação recuperada', status: 'Gravar' })
    db.pending.project = p.id
  }
  if (p.folder) folder(p, '')
  return p
}
export function unshelve(p, t) {
  t.deleted = false
  delete t.discarded
  if (takes(p).length === 1 || ['Escrever', 'Gravar'].includes(p.status)) p.status = 'Revisar'
}
// Áudio que ainda está nos blocos da gravação
async function inBlocks(id, t = db.projects.flatMap((p) => p.takes).find((t) => t.id === id)) {
  if (!t?.rate) return
  const audio = await pendingAudio(t)
  return audio.pcm.length ? audio : undefined
}
export async function saveTake(p, audio, options) {
  const t = take(options.name, audio.pcm.length / audio.rate, audio.pcm.byteLength)
  Object.assign(t, copy(options), { script: scriptOf(p), scriptVersion: p.versions[0]?.id })
  const data = copy(db),
    q = data.projects.find((x) => x.id === p.id)
  q.takes.unshift(t)
  q.status = 'Revisar'
  data.pending = null
  await transaction('readwrite', (s) => {
    s.put(audio, t.id)
    s.put(data, 'data')
    if (db.pending) s.delete(range(db.pending.id))
  })
  p.takes.unshift(t)
  p.status = q.status
  db.pending = null
  return t
}
export async function addAsset(file, info) {
  const id = uid()
  await write(id, file)
  db.assets.unshift({ id, bytes: file.size, fav: false, ...info })
}
export const projectOf = (id) => db.projects.find((p) => p.id === id)
