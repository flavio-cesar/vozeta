// Conversa entre os aparelhos. O computador guarda a cópia que vale; cada tela trabalha na sua e troca o que mudou.
// Áudio só viaja uma vez: sobe assim que é gravado e desce quando alguém vai ouvir.
import { reactive, watch } from 'vue'
import { db, busy, read, write, erase, keys, notify, isExample } from './store'
import { markdown, copy, uid } from './script'
import { app, call, native } from './native'
import { merge } from './merge'
import { wav } from './audio'
import { sha256 } from './sha256'

export const link = reactive({
  state: 'off', // off: sem computador · looking: link guardado, procurando o computador · linking · on · away: ligado, mas fora de alcance
  name: '',
  devices: [],
  folder: '',
  sending: '', // o que está subindo agora
  progress: 0,
  waiting: 0, // áudios que ainda não chegaram ao computador
  at: 0,
  why: '', // por que não alcançou o computador
})
// loose: tomadas que o outro lado excluiu e cujo áudio ainda está aqui, à espera de saber se ele tem a cópia
let s = { rev: 0, base: {}, audio: {}, dead: [], loose: [] }
const save = () => write('sync', copy(s))
const text = (bytes) => new TextDecoder().decode(bytes)

async function ask(method, path, body, channel = 'dados') {
  const raw = body instanceof Uint8Array ? body : body && new TextEncoder().encode(JSON.stringify(body))
  if (app) return call(channel, method, path, raw)
  const r = await fetch(path, { method, body: raw, headers: { 'X-Roteiros': '1' } }).catch(() => {
    throw Error('longe')
  })
  return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()), total: +r.headers.get('X-Total') }
}
export async function json(method, path, body, channel) {
  const r = await ask(method, path, body, channel)
  const data = JSON.parse(text(r.bytes) || 'null')
  if (r.status >= 400 && r.status !== 409 && r.status !== 410) throw Error(data?.erro || 'O computador respondeu ' + r.status)
  return { status: r.status, data }
}

const kinds = { roteiro: 'projects', som: 'assets' }
const find = (id) => {
  for (const [kind, list] of Object.entries(kinds)) {
    const x = db[list].find((i) => i.id === id)
    if (x) return [kind, x]
  }
  return []
}
function replace(target, data) {
  for (const k of Object.keys(target)) if (!(k in data)) delete target[k]
  for (const [k, v] of Object.entries(data)) if (JSON.stringify(target[k]) !== JSON.stringify(v)) target[k] = v
}
const audios = (x) => (x.takes ? x.takes : [x]).filter((t) => !t.demo && t.bytes)

function receive({ id, rev, tipo, apagado, dados }) {
  const [, mine] = find(id),
    base = s.base[id]
  if (apagado) {
    // Excluído de vez no computador: aqui vai para a lixeira, para ninguém perder nada sem ver
    if (mine && !s.dead.includes(id)) tipo === 'roteiro' ? (mine.folder = 'trash') : (mine.deleted = true)
    if (!s.dead.includes(id)) s.dead.push(id)
    delete s.base[id]
    return
  }
  s.base[id] = { rev, data: dados }
  if (db.gone.includes(id)) return
  if (!mine) return db[kinds[tipo]].unshift(copy(dados))
  const now = copy(mine)
  if (base && JSON.stringify(now) === JSON.stringify(base.data)) replace(mine, copy(dados))
  else {
    const { data, clash } = merge(base?.data, now, dados, app ? 'Computador' : 'Celular')
    replace(mine, data)
    if (clash) notify('“' + data.title + '” mudou nos dois lados. O outro texto está no Histórico.')
  }
  const left = new Set(audios(mine).map((t) => t.id))
  for (const t of audios(now)) if (!left.has(t.id)) s.loose.push({ owner: id, take: t })
}
// O áudio excluído do outro lado só sai daqui se o computador tem, ou teve e guardou, a cópia dele.
// Se nunca chegou lá, esta é a única: volta para a Lixeira e sobe.
async function settle() {
  while (s.loose?.length) {
    const { owner, take: t } = s.loose[0],
      [, p] = find(owner)
    if (await read(t.id, t)) {
      const there = (await json('GET', `/api/audio/${t.id}/tem`)).data
      if (there.pronto || there.fora || !p) await erase(t.id)
      else if (!p.takes.some((x) => x.id === t.id)) {
        delete s.audio[t.id]
        p.takes.push({ ...t, deleted: true })
      }
    }
    s.loose.shift()
    await save()
  }
}
async function pull() {
  for (;;) {
    const { data } = await json('GET', '/api/mudancas?desde=' + s.rev)
    // computador trocado ou pasta restaurada de uma cópia antiga: compara tudo de novo
    if (data.rev < s.rev) {
      // Sem esquecer o que se sabia, o que falta na cópia antiga pareceria excluído, e o áudio sairia daqui também
      s = { ...s, rev: 0, base: {}, audio: {}, dead: [] }
      refused.clear()
      await save()
      continue
    }
    data.itens.forEach(receive)
    s.rev = data.rev
    if (data.itens.length) await save()
    await settle()
    if (!data.mais) return
  }
}
// O mesmo roteiro importado nos dois aparelhos antes de ligar vira um só
function twin(p) {
  const body = markdown(p)
  const q = db.projects.find((x) => x !== p && s.base[x.id] && x.title === p.title && markdown(x) === body)
  if (!q) return false
  q.takes.unshift(...copy(p.takes))
  if (p.takes.length && ['Escrever', 'Gravar'].includes(q.status)) q.status = p.status
  db.projects.splice(db.projects.indexOf(p), 1)
  return true
}
async function push() {
  const all = [...db.projects.map((x) => ['roteiro', x]), ...db.assets.map((x) => ['som', x])]
  for (const [tipo, x] of all) {
    if (x.demo || isExample(x) || s.dead.includes(x.id)) continue
    const base = s.base[x.id]
    if (!base && tipo === 'roteiro' && twin(x)) continue
    for (let turn = 0; turn < 4; turn++) {
      const dados = copy(x),
        known = s.base[x.id]
      if (known && JSON.stringify(dados) === JSON.stringify(known.data)) break
      const r = await json('PUT', '/api/itens/' + x.id, {
        tipo,
        base: known?.rev || 0,
        dados,
        texto: tipo === 'roteiro' ? markdown(x) : '',
      })
      if (r.status === 409) receive(r.data)
      else if (r.status === 410) s.dead.push(x.id)
      else s.base[x.id] = { rev: r.data.rev, data: dados }
      await save()
      if (r.status !== 409) break
    }
  }
}
const PIECE = 262144
const refused = new Set() // não conferiu nesta abertura: fica guardado aqui e não insiste
const queue = () =>
  [...db.projects, ...db.assets]
    .filter((x) => s.base[x.id])
    .flatMap((x) => audios(x).map((t) => ({ t, owner: x })))
    .filter(({ t }) => !s.audio[t.id] && !refused.has(t.id) && !db.gone.includes(t.id))
    .sort((a, b) => !!a.t.deleted - !!b.t.deleted) // o que está na Lixeira também vai, mas por último
// Um áudio só conta como enviado quando o computador confirma o SHA-256 do arquivo inteiro
async function upload() {
  const mine = s, // ligou a outro computador no meio: o que estava indo não vale mais
    list = queue()
  link.waiting = list.length
  for (const { t, owner } of list) {
    if (busy.value || s !== mine) return
    const data = await read(t.id)
    if (data) {
      const blob = data instanceof Blob ? data : wav(data)
      const ext = data instanceof Blob ? (data.name?.match(/\.[a-zA-Z0-9]{1,5}$/)?.[0] || '.audio').toLowerCase() : '.wav'
      link.sending = owner.title ? owner.title + ' · ' + t.name : t.name
      const sha = await sha256(blob)
      let at = (await json('GET', `/api/audio/${t.id}/tem?conferir=1`, null, 'audio')).data
      let stuck = 0, redo = 0
      while (!at.pronto) {
        if (busy.value || s !== mine) return // gravar vem primeiro; continua daqui depois
        const from = at.tem
        const piece = new Uint8Array(await blob.slice(from, from + PIECE).arrayBuffer())
        const r = await json('PUT', `/api/audio/${t.id}?dono=${owner.id}&ext=${ext}&total=${blob.size}&de=${from}&sha=${sha}`, piece, 'audio')
        if (r.status === 410) break
        at = r.data
        link.progress = at.tem / blob.size
        stuck = r.status === 409 ? stuck + 1 : 0
        if (stuck > 3 || (at.tem < from && ++redo > 2)) break
      }
      if (s !== mine) return
      if (!at.pronto || at.sha !== sha) {
        refused.add(t.id)
        notify('“' + t.name + '” não chegou inteiro ao computador. Continua guardado aqui.')
        continue
      }
      s.audio[t.id] = 1
      await save()
    } else if ((await json('GET', `/api/audio/${t.id}/tem`, null, 'audio')).data.pronto) s.audio[t.id] = 1
    link.waiting = queue().length
  }
}
// O envio anda ao lado da troca de textos: um áudio longo não segura um roteiro novo
let sending = false,
  more = false
async function send() {
  if (sending) return (more = true)
  sending = true
  for (let wait = 2000; ; wait = Math.min(wait * 2, 20000)) {
    try {
      do {
        more = false
        await upload()
      } while (more && !busy.value)
      break
    } catch (e) {
      if (e.name !== 'cortado' && e.message !== 'longe') console.error('envio', e)
      link.sending = ''
      if (link.state !== 'on') break // a troca de textos chama de novo quando voltar
      await new Promise((r) => setTimeout(r, wait))
    }
  }
  sending = false
  link.sending = ''
  link.progress = 0
}
// Traz do computador o áudio que não está aqui
export async function fetchAudio(t) {
  if (link.state !== 'on') throw Error('Este áudio está no computador. Ligue o painel de lá para ouvir.')
  const parts = []
  let at = 0,
    total = 1
  while (at < total) {
    const r = await ask('GET', `/api/audio/${t.id}?de=${at}&quer=${PIECE}`, null, 'audio')
    if (r.status !== 200 || !r.bytes.length) throw Error('Este áudio ainda não chegou ao computador.')
    parts.push(r.bytes)
    at += r.bytes.length
    total = r.total
  }
  const blob = new Blob(parts)
  const v = new DataView(await blob.slice(0, 44).arrayBuffer())
  // gravação daqui: WAV simples, volta a ser amostras. Som importado continua arquivo
  const data = 'duration' in t && 'comments' in t
    ? { pcm: new Int16Array(await blob.slice(44).arrayBuffer()), rate: v.getUint32(24, true) }
    : new File([blob], t.name)
  if (app) {
    await write(t.id, data)
    s.audio[t.id] = 1
    await save()
  }
  return data
}
// O que só existe aqui: excluir de vez seria perder. Diz quantos áudios, ou -1 se o computador nem conhece o roteiro
export function onlyHere(item) {
  const owner = item.takes || item.kind ? item : db.projects.find((p) => p.takes.some((t) => t.id === item.id))
  if (!s.base[owner?.id]) return -1
  return audios(item).filter((t) => !s.audio[t.id]).length
}
// Pergunta ao computador, na hora, se ele tem mesmo os áudios. O que faltar volta para a fila de envio
export async function confirmThere(item) {
  let ok = true
  for (const t of audios(item)) {
    if (!s.audio[t.id] || (await json('GET', `/api/audio/${t.id}/tem`)).data.pronto) continue
    delete s.audio[t.id]
    ok = false
  }
  if (!ok) {
    await save()
    syncNow()
  }
  return ok
}
// Roteiro excluído no computador e restaurado aqui: lá aquele id não volta mais, então ele segue como um novo
export function revive(p) {
  if (!s.dead.includes(p.id)) return p
  const id = uid()
  if (db.pending?.project === p.id) db.pending.project = id
  for (const t of p.takes) delete s.audio[t.id]
  for (const x of s.loose) if (x.owner === p.id) x.owner = id
  p.id = id
  save()
  return p
}
// Apaga daqui só o que o computador já confirmou que tem
export async function freeable() {
  const here = new Set(await keys())
  return [...db.projects, ...db.assets].flatMap(audios).filter((t) => s.audio[t.id] && here.has(t.id))
}
export async function free() {
  const list = await freeable()
  let bytes = 0
  for (const t of list) {
    if (!(await json('GET', `/api/audio/${t.id}/tem`)).data.pronto) {
      delete s.audio[t.id] // o computador não tem mais: manda de novo
      continue
    }
    await erase(t.id)
    bytes += t.bytes
  }
  return bytes
}

let wake = () => {},
  running = false,
  news = null,
  dirty = false
const pause = (ms) => new Promise((r) => {
  const t = setTimeout(r, ms)
  wake = () => (clearTimeout(t), r())
})
export function syncNow() {
  dirty = true
  wake()
}
async function loop() {
  if (running) return
  running = true
  let wait = 1000
  while (!['off', 'looking'].includes(link.state)) {
    if (busy.value || document.hidden) {
      await pause(1500)
      continue
    }
    try {
      dirty = false
      await pull()
      await push()
      link.waiting = queue().length
      if (link.state !== 'off') link.state = 'on'
      link.why = ''
      link.at = Date.now()
      wait = 1000
      send()
      if (dirty || busy.value) continue
      const change = new Promise((r) => (wake = r))
      // uma espera só por vez: quem digita acorda este laço muitas vezes
      if (!news) {
        news = ask('GET', '/api/espera?desde=' + s.rev, null, 'espera').finally(() => (news = null))
        news.catch(() => {})
      }
      await Promise.race([change, news])
      await pause(dirty ? 900 : 0) // junta as mudanças de quem está digitando
    } catch (e) {
      if (e.name === 'cortado') return unlinked('O computador desligou este celular.')
      if (link.state === 'off') break
      if (e.message === 'longe') {
        link.state = 'away'
        link.why = away[e.why] || ''
      } else console.error('sincronização', e)
      await pause(wait)
      wait = Math.min(wait * 1.7, 20000)
    }
  }
  running = false
}
function unlinked(message) {
  link.state = 'off'
  running = false
  if (message) notify(message)
}
export async function start() {
  s = { ...s, ...(await read('sync')) }
  watch(db, syncNow, { deep: true })
  watch(busy, (b) => b || wake())
  document.addEventListener('visibilitychange', () => document.hidden || wake())
  if (app) {
    native.rede = () => wake()
    const on = JSON.parse(app.ligacao())
    if (!on.ligado) return s.invite && look()
    link.name = on.nome
    link.state = 'linking'
  } else {
    // Sem o programa do computador (só a página), o painel segue funcionando sozinho
    try {
      await state()
    } catch {
      return
    }
    link.state = 'linking'
  }
  loop()
}
export async function state() {
  const { data } = await json('GET', '/api/estado')
  if (!data?.pasta) throw Error('sem programa')
  link.folder = data.pasta
  link.devices = data.aparelhos
  return data
}
const reasons = {
  codigo: 'Este link não é do painel, ou veio cortado. Copie de novo.',
  errado: 'Este link não é o último que o computador criou. Cole o mais novo.',
  usado: 'Este link já ligou outro celular. Crie outro no computador.',
  vencido: 'Este link venceu. Crie outro no computador.',
  muitos: 'Foram muitas tentativas erradas com este link. Crie outro no computador.',
  painel: 'O computador não conseguiu guardar este celular. O link continua valendo, tente de novo.',
  outro: 'Quem respondeu nesse endereço não é o seu computador. Crie outro link.',
}
// Não chegou ao computador: o link não se gasta, e o celular continua tentando
const away = {
  semrede: 'Este celular está sem internet.',
  fechado: 'O computador respondeu, mas o painel está fechado nele.',
  longe: 'Não alcancei o computador. Veja se ele está ligado, com o painel aberto.',
  'ponte-fora': 'O computador está desligado, sem internet ou com o painel fechado.',
  'ponte-longe': 'Esta internet não deixou chegar ao computador. Tente pelos dados do celular.',
}
export async function pair(invite, address = '') {
  const result = await knock(invite, address)
  if (result === 'ok') return linked()
  if (result === 'mesmo') return again()
  if (!away[result]) throw Error(reasons[result] || away.longe)
  // Digitado, ou já ligado: nada a guardar aqui. O aplicativo já aprendeu os endereços do link
  if (address || !['off', 'looking'].includes(link.state)) throw Error(away[result])
  // Longe do computador: guarda o link e liga sozinho quando achar
  s.invite = invite
  s.invited = Date.now()
  link.why = away[result]
  await save()
  look()
}
// Era este mesmo computador: segue de onde estava
function again() {
  if (link.state === 'off' || link.state === 'looking') link.state = 'linking'
  notify('Celular ligado')
  running ? wake() : loop()
}
const knock = (invite, address) => new Promise((r) => {
  native.ligou = r
  address ? app.digitar(address, invite) : app.parear(invite)
})
async function look() {
  if (link.state === 'looking') return wake()
  link.state = 'looking'
  while (s.invite) {
    if (!document.hidden && !busy.value) {
      const invite = s.invite, result = await knock(invite)
      if (result === 'ok') return linked()
      if (result === 'mesmo') {
        delete s.invite
        await save()
        return again()
      }
      if (s.invite !== invite) continue // trocado ou esquecido enquanto procurava
      const late = Date.now() - s.invited > 72 * 36e5 // nenhum link vale mais que isso
      // só desiste quando o computador recusou o link; o resto passa
      if (late || !(away[result] || ['painel', 'outro'].includes(result))) {
        await forget()
        return notify(late ? reasons.vencido : reasons[result])
      }
      link.why = away[result] || ''
    }
    if (s.invite) await pause(12000)
  }
}
export async function forget() {
  delete s.invite
  link.state = 'off'
  link.why = ''
  await save()
  wake()
}
async function linked() {
  link.state = 'linking'
  s = { rev: 0, base: {}, audio: {}, dead: [], loose: s.loose }
  await save()
  link.name = JSON.parse(app.ligacao()).nome
  notify('Celular ligado')
  running ? wake() : loop()
}
export async function unlink() {
  app.desligar()
  unlinked()
  s = { rev: 0, base: {}, audio: {}, dead: [], loose: s.loose }
  await save()
}
