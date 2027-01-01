// Descartar guarda na Lixeira, com Desfazer. Só some de vez quando a pessoa manda.
import { run, snap, url } from './chrome.mjs'
import assert from 'node:assert/strict'
// o que há guardado no navegador: catálogo e segundos de áudio por gravação
async function stored() {
  const db = await new Promise((ok) => { const q = indexedDB.open('estudio-local'); q.onsuccess = () => ok(q.result) })
  const s = db.transaction('files').objectStore('files'), get = (q) => new Promise((ok) => (q.onsuccess = () => ok(q.result)))
  const [data, keys, all] = [await get(s.get('data')), await get(s.getAllKeys()), await get(s.getAll())]
  const sound = {}
  keys.forEach((k, i) => { const x = all[i]?.pcm || all[i]; if (x instanceof Int16Array) sound[k.split('/')[0]] = (sound[k.split('/')[0]] || 0) + x.length })
  return { pending: data.pending, takes: data.projects.flatMap((p) => p.takes).filter((t) => !t.demo), sound }
}
await run(async (tab) => {
  for (const w of [1366, 390]) {
    const phone = w === 390, p = await tab(w, phone ? 844 : 900, phone)
    const btn = (name) => p.getByRole('button', { name, exact: true }).first()
    const click = (name) => (phone ? btn(name).tap() : btn(name).click())
    const state = async () => (await p.waitForTimeout(450), p.evaluate(stored)) // mudanças em rajada gravam juntas
    const record = async (ms) => { await click('Gravar'); await p.waitForSelector('.live'); await p.waitForTimeout(ms); await click('Finalizar'); await p.waitForSelector('.preview') }
    // a versão antiga pedia confirmação e apagava: com isto, o teste roda nela e mostra a perda
    const drop = async () => { await click('Descartar'); if (await btn('Confirmar descarte').isVisible()) await click('Confirmar descarte'); await btn('Gravar').waitFor() }
    try {
      await click('Ler e gravar'); await p.waitForSelector('.reader')
      // 1. vai para a Lixeira inteira e sobrevive a recarregar
      await record(1900)
      const before = await state(), id = before.pending.id
      await drop()
      const after = await state()
      assert.equal(after.sound[id], before.sound[id], 'descartar apagou o áudio')
      assert.equal(after.pending, null)
      assert.ok(after.takes.find((t) => t.id === id)?.deleted, 'não está na Lixeira')
      await p.getByText(/Na Lixeira · \d+ KB/).waitFor()
      await p.screenshot({ path: `tmp/descarte-${w}.png` })
      // 2. Desfazer devolve e abre a gravação, e ela toca
      await click('Desfazer')
      await p.waitForSelector('.review .wave')
      await click('Ouvir áudio'); await btn('Pausar áudio').waitFor(); await click('Pausar áudio')
      assert.ok(!(await state()).takes.find((t) => t.id === id).deleted)
      // 3. descarta outra, recarrega, acha na Lixeira e restaura
      await p.evaluate(() => history.back()); await btn('Gravar').waitFor()
      await record(1300); await drop()
      await p.goto(url + '/#trash'); await p.reload(); await p.waitForSelector('.pane.on')
      await p.getByText(/em áudio na Lixeira/).waitFor(); await p.getByText(/Descartada · /).waitFor()
      await snap(p, `tmp/descarte-lixeira-${w}`)
      await click('Restaurar tomada')
      await p.goto(url + '/#takes'); await p.locator('.pane.on .item').first().waitFor()
      assert.equal((await state()).takes.filter((t) => !t.deleted).length, 2)
      // 4. de novo na Lixeira, e agora excluída de vez: aí sim o áudio sai
      await p.goto(url + '/#takes'); await p.locator('.pane.on .item').first().waitFor()
      await (phone ? p.locator('.pane.on .item').first().tap() : p.locator('.pane.on .item').first().click())
      await p.waitForSelector('.review .wave')
      const gone = p.url().split('/').at(-1)
      await click('Mover tomada para a lixeira')
      await p.goto(url + '/#trash'); await btn('Excluir tomada de vez').waitFor(); await click('Excluir tomada de vez'); await click('Confirmar exclusão')
      const end = await state()
      assert.equal(end.sound[gone], undefined, 'excluir de vez deixou áudio para trás')
      assert.equal(end.takes.length, 1)
      // 5. toque sem querer não enche a Lixeira
      await p.goto(url + '/#home'); await click('Ler e gravar'); await p.waitForSelector('.reader')
      await record(420); await drop()
      await p.getByText(/Menos de 1 segundo/).waitFor()
      assert.equal((await state()).takes.length, 1)
      // 6. sem espaço nem para o catálogo: nada se perde, e apagar de vez é escolha
      await record(1300); const full = (await state()).pending.id
      await p.evaluate(() => {
        const put = IDBObjectStore.prototype.put
        window.fill = () => (IDBObjectStore.prototype.put = function (data, key) { if (key === 'data') throw new DOMException('Cota de teste', 'QuotaExceededError'); return put.call(this, data, key) })
        window.empty = () => (IDBObjectStore.prototype.put = put)
        window.fill()
      })
      await click('Descartar')
      await p.getByText(/Sem espaço para guardar na Lixeira/).waitFor()
      await p.evaluate(() => window.empty())
      assert.ok((await state()).sound[full] > 40000, 'perdeu a gravação sem espaço')
      await click('Apagar de vez'); await click('Confirmar: apagar de vez'); await btn('Gravar').waitFor()
      assert.equal((await state()).sound[full], undefined)
      // 7. pouco espaço: guarda e avisa
      await p.evaluate(() => (navigator.storage.estimate = async () => ({ quota: 60 << 20, usage: 20 << 20 })))
      await record(1300); await drop()
      await p.getByText(/Pouco espaço: restam 40,0 MB/).waitFor()
      console.log(w, 'descartar, desfazer, restaurar, excluir de vez, toque curto e sem espaço OK')
    } catch (e) {
      await p.screenshot({ path: `tmp/descarte-falha-${w}.png` }); throw e
    } finally { await p.context().close() }
  }
})
