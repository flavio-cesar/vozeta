// O aviso de perda de som, sem microfone e sem depender da pressa do computador: só as contas de hora.
import assert from 'node:assert/strict'
import { lossWatch } from '../src/perda.js'
const rate = 48000, N = 480 // quadros de 10 ms
// late(i): atraso de cada quadro, em ms. Devolve os avisos, com o segundo em que cada um caiu
function listen(seconds, late, { stop = true, drift = 0 } = {}) {
  const found = []
  let count = 0
  const w = lossWatch(rate, (ms, ago) => found.push({ ms, at: +(count / rate - ago).toFixed(2) }))
  for (let i = 0; i < seconds * 100; i++) {
    count += N
    w.frame(1e9 + i * 1e4 * (1 + drift) + late(i) * 1000, N)
  }
  if (stop) w.end()
  return found
}
const noise = (i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1
assert.deepEqual(listen(60, () => 0), [], 'relógio perfeito')
assert.deepEqual(listen(60, (i) => noise(i) * 30), [], 'quadros tremendo até 30 ms')
assert.deepEqual(listen(600, () => 0, { drift: 2e-4 }), [], 'relógios que andam um pouco diferente')
// engasgo: os quadros juntam e chegam de uma vez, com o atraso diminuindo até sumir
for (const ms of [50, 200, 400, 900]) assert.deepEqual(listen(20, (i) => Math.max(0, i >= 500 ? ms - (i - 500) * 10 : 0)), [], `engasgo de ${ms} ms`)
// perda: dali em diante a hora nunca mais bate
for (const ms of [10, 20, 50, 300]) {
  const r = listen(20, (i) => (i >= 500 ? ms : 0) + noise(i))
  assert.equal(r.length, 1, `perda de ${ms} ms`)
  assert.ok(Math.abs(r[0].at - 5) < 0.15 && Math.abs(r[0].ms - ms) <= 2, JSON.stringify(r))
}
assert.equal(listen(20, (i) => (i >= 500 ? 20 : 0) + (i >= 1000 ? 30 : 0)).length, 2, 'duas perdas')
assert.equal(listen(5.5, (i) => (i >= 500 ? 20 : 0)).length, 1, 'perda logo antes de parar')
console.log('Aviso de perda de som: engasgo não avisa, perda avisa uma vez e no lugar certo')
