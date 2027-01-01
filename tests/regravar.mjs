// Trocar um trecho nunca perde a gravação que já estava boa, nem quando a nova é interrompida. E gravação por salvar sempre tem volta.
import { run, url } from './chrome.mjs'
import assert from 'node:assert/strict'
async function stored() {
  const db = await new Promise((ok) => { const q = indexedDB.open('estudio-local'); q.onsuccess = () => ok(q.result) })
  const s = db.transaction('files').objectStore('files'), get = (q) => new Promise((ok) => (q.onsuccess = () => ok(q.result)))
  const [data, keys, all] = [await get(s.get('data')), await get(s.getAllKeys()), await get(s.getAll())]
  const length = {}
  keys.forEach((k, i) => { const x = all[i]?.pcm || all[i]; if (x instanceof Int16Array) length[k.split('/')[0]] = (length[k.split('/')[0]] || 0) + x.length })
  return { pending: data.pending, takes: data.projects.flatMap((p) => p.takes).filter((t) => !t.demo), length, projects: data.projects.map((p) => ({ id: p.id, title: p.title, folder: p.folder })) }
}
await run(async (tab) => {
  const p = await tab(), btn = (name) => p.getByRole('button', { name, exact: true }).first(), click = (name) => btn(name).click()
  const state = async () => (await p.waitForTimeout(450), p.evaluate(stored))
  await p.route('**/favicon.ico', (r) => r.fulfill({ status: 204 })) // pedido quando a aba mostra só uma imagem
  await p.evaluate(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (x) => { const s = await get(x); window.mic = s.getAudioTracks()[0]; return s }
  })
  await click('Ler e gravar'); await click('Gravar'); await p.waitForSelector('.live'); await p.waitForTimeout(2200); await click('Finalizar'); await p.waitForSelector('.preview')
  const before = await state(), id = before.pending.id, good = before.length[id]
  // 1. interrompida no meio, com a seleção padrão, que é a gravação inteira
  await click('Regravar seleção'); await p.waitForSelector('.live'); await p.waitForTimeout(1300)
  await p.evaluate(() => window.mic.dispatchEvent(new Event('ended')))
  await p.getByText(/Gravação interrompida/).waitFor(); await p.waitForSelector('.preview')
  let now = await state()
  assert.equal(now.length[id], good, 'a interrupção trocou a gravação inteira pelo pedaço novo')
  const piece = now.takes.find((t) => t.name === 'Trecho interrompido')
  assert.ok(piece?.deleted && now.length[piece.id] > 40000, 'o trecho novo não foi para a Lixeira')
  // 2. troca normal: a de antes fica na Lixeira, inteira
  await click('Regravar seleção'); await p.waitForSelector('.live'); await p.waitForTimeout(700); await click('Finalizar'); await p.waitForSelector('.preview')
  now = await state()
  const old = now.takes.find((t) => t.name === 'Antes de regravar')
  assert.ok(old?.deleted && now.length[old.id] === good, 'a gravação de antes de regravar se perdeu')
  assert.ok(now.length[id] < good, 'não trocou')
  // 3. por salvar, e o outro aparelho arquivou o roteiro: Recuperar traz de volta
  const change = (f) => p.evaluate(async ([f, id]) => {
    const db = await new Promise((ok) => { const q = indexedDB.open('estudio-local'); q.onsuccess = () => ok(q.result) })
    const s = db.transaction('files', 'readwrite').objectStore('files')
    await new Promise((ok) => { const q = s.get('data'); q.onsuccess = () => { const d = q.result; if (f === 'archive') d.projects.find((x) => x.id === d.pending.project).folder = 'archive'; else d.projects = d.projects.filter((x) => x.id !== d.pending.project); s.put(d, 'data').onsuccess = ok } })
  }, [f, id])
  const reopen = async (f) => { await p.goto('about:blank'); await p.goto(url + '/capa0.webp'); await change(f); await p.goto(url + '/#home'); await p.waitForSelector('.feature') }
  await reopen('archive'); await click('Recuperar áudio'); await p.waitForSelector('.preview'); await btn('Salvar tomada').waitFor()
  // 4. e se o roteiro nem existe mais, nasce um para ela
  await reopen('remove'); await click('Recuperar áudio'); await p.waitForSelector('.preview'); await click('Salvar tomada'); await p.waitForSelector('.review')
  now = await state()
  assert.equal(now.pending, null); assert.ok(now.projects.some((x) => x.title === 'Gravação recuperada'))
  console.log('Regravar guarda a anterior, interrupção não troca nada, e gravação por salvar sempre tem volta')
  await p.context().close()
})
