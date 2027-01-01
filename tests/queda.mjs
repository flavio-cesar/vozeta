import { run, front, url } from './chrome.mjs'
import assert from 'node:assert/strict'
await run(async (tab) => {
  const p = await tab()
  const context = p.context()
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  await btn(p, 'Ler e gravar').click()
  await btn(p, 'Gravar').click()
  await p.waitForSelector('.live')
  await p.waitForTimeout(1820)
  async function read() {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('estudio-local')
      req.onsuccess = () => resolve(req.result)
    })
    const all = await new Promise((resolve) => {
      const req = db.transaction('files').objectStore('files').getAll()
      req.onsuccess = () => resolve(req.result)
    })
    const chunks = all.filter((v) => v instanceof Int16Array)
    const hashes = await Promise.all(
      chunks.map(async (c) =>
        Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', c))).join(','),
      ),
    )
    return {
      hashes,
      seconds: chunks.reduce((s, c) => s + c.length, 0) / all.find((v) => v.pending)?.pending.rate,
    }
  }
  const before = await p.evaluate(read)
  assert.ok(before.seconds > 1)
  await p.close({ runBeforeUnload: false })
  const q = front(await context.newPage())
  q.setDefaultTimeout(6000)
  await q.goto(url + '/')
  await btn(q, 'Recuperar áudio').click()
  await btn(q, 'Salvar tomada').waitFor()
  const after = await q.evaluate(read)
  assert.deepEqual(after.hashes.slice(0, before.hashes.length), before.hashes)
  await btn(q, 'Ouvir áudio').click()
  await btn(q, 'Pausar áudio').waitFor()
  await btn(q, 'Ouvir áudio').waitFor()
  await btn(q, 'Salvar tomada').click()
  await q.waitForSelector('.review')
  const duration = await q.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('estudio-local')
      req.onsuccess = () => resolve(req.result)
    })
    const all = await new Promise((resolve) => {
      const req = db.transaction('files').objectStore('files').getAll()
      req.onsuccess = () => resolve(req.result)
    })
    const rec = all.find((v) => v.pcm)
    return rec.pcm.length / rec.rate
  })
  assert.equal(duration, after.seconds)
  console.log(
    'Fechamento abrupto da aba:',
    before.hashes.length,
    'blocos confirmados, hashes idênticos. Recuperado e reproduzido:',
    duration,
    's.',
  )
  await context.close()
})
