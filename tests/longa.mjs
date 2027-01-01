// 36 s seguidos de um tom puro. Num tom puro, x[n+1] = k*x[n] - x[n-1]: qualquer buraco ou salto quebra a conta.
//
//   node tests/longa.mjs        uma gravação inteira, e outra com som perdido de propósito
//   node tests/longa.mjs 3      três seguidas, com o relógio do microfone falso do Chrome. Só com o computador livre
//
// Com o computador cheio, o microfone falso do Chrome se atrasa e pula a própria hora, mas não pula o som (veja
// DoRead em media/base/fake_audio_worker.cc). Para o gravador isso é igual a som perdido, e ele avisa com razão.
// Por isso a prova comum acerta a hora de cada quadro pelo som entregue, e sobra só o que é do gravador.
import { run } from './chrome.mjs'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const times = +process.argv[2] || 0
const rate = 48000, tone = Buffer.alloc(44 + rate * 20 * 2)
tone.write('RIFF', 0); tone.writeUInt32LE(tone.length - 8, 4); tone.write('WAVEfmt ', 8); tone.writeUInt32LE(16, 16)
tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22); tone.writeUInt32LE(rate, 24); tone.writeUInt32LE(rate * 2, 28)
tone.writeUInt16LE(2, 32); tone.writeUInt16LE(16, 34); tone.write('data', 36); tone.writeUInt32LE(rate * 20 * 2, 40)
for (let i = 0; i < rate * 20; i++) tone.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2)
const file = resolve('tmp/tom.wav')
writeFileSync(file, tone)

// Acerta a hora dos quadros pelo som entregue. loseAt: depois de tantos segundos, some com 30 ms, como numa perda real. Não serve 50: são 22 voltas inteiras do tom, e o corte não aparece
function steady(loseAt) {
  const Real = window.MediaStreamTrackProcessor
  window.MediaStreamTrackProcessor = class {
    constructor(options) {
      let first, count = 0, lost = 0
      this.readable = new Real(options).readable.pipeThrough(new TransformStream({
        transform(frame, out) {
          first ??= frame.timestamp
          const { numberOfFrames, sampleRate } = frame, timestamp = first + (count / sampleRate) * 1e6
          count += numberOfFrames
          if (loseAt && count / sampleRate > loseAt && lost < sampleRate * 0.03) {
            lost += numberOfFrames
            return frame.close()
          }
          out.enqueue({ numberOfFrames, sampleRate, timestamp, copyTo: (...a) => frame.copyTo(...a), close: () => frame.close() })
        },
      }))
    }
  }
}
async function record(tab, seconds, clock) {
  const p = await tab()
  if (clock) await p.evaluate(`(${steady})(${clock.loseAt || 0})`)
  await p.getByRole('button', { name: 'Ler e gravar', exact: true }).click()
  await p.getByRole('button', { name: 'Testar microfone' }).click()
  await p.getByText('Volume bom').waitFor()
  assert.ok((await p.getByRole('radio').count()) > 0, 'sem escolha de microfone')
  await p.getByRole('button', { name: 'Encerrar teste' }).click()
  await p.getByRole('button', { name: 'Gravar', exact: true }).click()
  await p.waitForSelector('.live')
  await p.waitForTimeout(seconds * 1000)
  await p.getByRole('button', { name: 'Finalizar' }).click()
  await p.waitForSelector('.preview')
  await p.waitForTimeout(500) // as marcas gravam juntas com o resto
  const r = await p.evaluate(async () => {
    const open = (n) => new Promise((ok, no) => { const q = indexedDB.open(n); q.onsuccess = () => ok(q.result); q.onerror = no })
    const base = await open((await indexedDB.databases())[0].name)
    const s = base.transaction([...base.objectStoreNames]).objectStore(base.objectStoreNames[0])
    const get = (q) => new Promise((ok) => (q.onsuccess = () => ok(q.result)))
    const data = await get(s.get('data')), blocks = await get(s.getAll(IDBKeyRange.bound(data.pending.id + '/', data.pending.id + '/~')))
    const x = blocks.flatMap((b) => [...b]), k = 2 * Math.cos((2 * Math.PI * 440) / data.pending.rate)
    // junta os pontos ruins a menos de 50 ms um do outro
    const jumps = []
    for (let i = 4800; i < x.length - 1; i++)
      if (Math.abs(x[i + 1] - k * x[i] + x[i - 1]) > 40 && !(i / data.pending.rate - jumps.at(-1) < 0.05)) jumps.push(+(i / data.pending.rate).toFixed(3))
    return { seconds: +(x.length / data.pending.rate).toFixed(2), jumps, marks: data.pending.comments.map((c) => +c.at.toFixed(2)) }
  })
  await p.context().close()
  return r
}
function whole(r) {
  assert.ok(r.seconds > 35 && r.seconds < 38, 'duração')
  // o arquivo do microfone falso recomeça a cada 20 s, e essa volta é o único salto aceito
  assert.ok(r.jumps.length <= 2 && (r.jumps.length < 2 || Math.abs(r.jumps[1] - r.jumps[0] - 20) < 0.1), 'buraco ou salto no som')
  assert.deepEqual(r.marks, [], 'avisou perda de som sem haver')
}
await run(async (tab) => {
  for (let i = 1; i <= times; i++) {
    const r = await record(tab, 36)
    console.log(`Gravação longa ${i} de ${times}`, r)
    whole(r)
  }
  if (times) return console.log(`${times} seguidas, sem buraco e sem aviso`)
  const r = await record(tab, 36, {})
  console.log('Gravação longa', r)
  whole(r)
  // O teste do microfone também passa por aqui, mas a conta começa de novo a cada abertura
  const bad = await record(tab, 7, { loseAt: 4 })
  console.log('Com 30 ms perdidos de propósito', bad)
  assert.equal(bad.marks.length, 1, 'perdeu som e não avisou uma vez')
  assert.ok(bad.jumps.some((j) => Math.abs(j - bad.marks[0]) < 0.5), 'a marca não caiu no buraco')
}, ['--use-file-for-fake-audio-capture=' + file])
