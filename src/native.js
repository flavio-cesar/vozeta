// Ponte com o aplicativo de Android. No navegador, `app` é nulo e nada aqui é usado.
import brand from '../marca/marca.json'
export const app = window.Nativo || null
const b64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(s)
}
// Grava em Downloads, em pedaços, para um áudio longo não passar inteiro pela ponte.
export async function saveFile(folder, name, content, share = false) {
  const blob = content instanceof Blob ? content : new Blob([content])
  const type = blob.type.split(';')[0] || (name.endsWith('.md') ? 'text/markdown' : 'application/octet-stream')
  const id = app.criar([brand.nome, folder].filter(Boolean).join('/'), name, type)
  if (id < 0) throw Error('Não consegui salvar em Downloads.')
  let ok = true
  const step = 393216
  for (let at = 0; ok && at < blob.size; at += step)
    ok = app.escrever(id, b64(new Uint8Array(await blob.slice(at, at + step).arrayBuffer())))
  if (!app.terminar(id, ok, share)) throw Error('Sem espaço para salvar o arquivo.')
  return blob.size
}
// Mesma forma da pasta escolhida no computador, para a cópia completa usar um código só.
export const downloads = (folder = '') => ({
  getDirectoryHandle: async (name) => downloads(folder ? folder + '/' + name : name),
  getFileHandle: async (name) => {
    let parts = [],
      size = 0
    return {
      createWritable: async () => ({
        write: async (content) => parts.push(content),
        close: async () => (size = await saveFile(folder, name, new Blob(parts))),
      }),
      getFile: async () => ({ size }),
    }
  },
})
// O que o Android chama de volta
export const native = (window.nativo = {})
const waiting = new Map()
let turn = 0
native.resposta = (id, status, body, total) => {
  const { resolve, reject } = waiting.get(id) || {}
  waiting.delete(id)
  if (!resolve) return
  if (status > 0) return resolve({ status, total, bytes: Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) })
  const e = Error(status === -1 ? 'cortado' : 'longe')
  if (status === -1) e.name = 'cortado'
  else e.why = body
  reject(e)
}
// Pedido ao computador, pela ligação cifrada do aplicativo
export function call(channel, method, path, body) {
  return new Promise((resolve, reject) => {
    waiting.set(++turn, { resolve, reject })
    app.pedir(turn, channel, method, path, body ? b64(body) : '')
  })
}
export function openNativeMic(id, { onSamples, onLost, onEnd }) {
  return new Promise((resolve, reject) => {
    let ended
    const end = new Promise((r) => (ended = r))
    Object.assign(native, {
      pronto: (rate) =>
        resolve({
          rate,
          stop: async () => {
            app.fechar()
            await Promise.race([end, new Promise((r) => setTimeout(r, 1500))])
          },
        }),
      negado: (name) => reject(new DOMException(name, name)),
      bloco: (text, ms) => {
        const raw = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
        onSamples(new Int16Array(raw.buffer))
        if (ms) onLost(ms)
      },
      acabou: (failed) => {
        ended()
        if (failed) onEnd()
      },
    })
    app.abrir(id)
  })
}
// Baixa no navegador. No celular, salva em Downloads e abre o compartilhamento.
export function download(obj, name) {
  const blob = obj instanceof Blob ? obj : new Blob([obj], { type: name.endsWith('.md') ? 'text/markdown' : 'text/plain' })
  if (app) return saveFile('', name, blob, true).then(() => window.aviso?.('Salvo em Downloads'), (e) => window.aviso?.(e.message))
  const url = URL.createObjectURL(
    obj instanceof Blob ? obj : new Blob([obj], { type: 'text/plain;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
