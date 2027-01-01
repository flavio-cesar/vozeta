// Duas telas ligadas no programa do computador: o que uma faz aparece na outra e na pasta.
// Uso: node tests/pc.mjs CAMINHO/vozeta.exe
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'roteiros-')), box = join(dir, 'acervo'), url = 'http://127.0.0.1:4828'
const up = () => spawn(process.argv[2], ['-pasta', box, '-ligacoes', join(dir, 'l.json'), '-porta', '4828', '-celular', '4829', '-escuta', '127.0.0.1', '-sem-navegador'], { env: { ...process.env, ROTEIROS_ENDERECO: '127.0.0.1' }, stdio: 'ignore' })
let pc = up()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, f, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v } throw Error('não aconteceu: ' + what) }
await until('programa no ar', () => fetch(url).then((r) => r.ok, () => false))
const b = await chromium.launch({ headless: true, ...(process.env.NAVEGADOR ? { executablePath: process.env.NAVEGADOR } : { channel: 'chrome' }), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const errors = []
async function screen(w, h) {
  const c = await b.newContext({ viewport: { width: w, height: h }, permissions: ['microphone', 'clipboard-read', 'clipboard-write'], locale: 'pt-BR' }), p = await c.newPage()
  p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(6000)
  await p.goto(url); await p.waitForSelector('.feature'); return p
}
const btn = (p, name) => p.getByRole('button', { name, exact: true }).and(p.locator('button:not([inert] *)')).first()
const folder = (start) => readdirSync(join(box, 'Roteiros')).find((x) => x.startsWith(start))
try {
  const one = await screen(1366, 800), two = await screen(1200, 800)
  await until('exemplos não sobem', async () => (await sleep(1200), readdirSync(join(box, 'Roteiros')).length === 0))
  // 1. escreve numa, aparece na outra e na pasta
  await btn(one, 'Novo roteiro').click(); await one.getByLabel('Título').last().fill('Prova: dois lados'); await one.keyboard.press('Enter')
  await one.getByLabel('Fala').first().fill('Texto da primeira tela.')
  await until('pasta com o nome limpo', () => folder('Prova dois lados'))
  await until('texto na pasta', () => readFileSync(join(box, 'Roteiros', folder('Prova dois lados'), 'roteiro.md'), 'utf8').includes('Texto da primeira tela.'))
  const row = two.locator('.project-title', { hasText: 'Prova: dois lados' }).first()
  await row.waitFor(); console.log('roteiro nas duas telas e na pasta')
  // 2. grava numa; a outra ouve
  await btn(one, 'Ler e gravar').click(); await btn(one, 'Gravar').click(); await one.waitForSelector('.live'); await one.waitForTimeout(2300)
  await btn(one, 'Finalizar').click(); await btn(one, 'Salvar tomada').click()
  const wav = await until('áudio na pasta', () => readdirSync(join(box, 'Roteiros', folder('Prova dois lados'))).find((x) => x.endsWith('.wav')))
  assert.ok(statSync(join(box, 'Roteiros', folder('Prova dois lados'), wav)).size > 100000)
  await two.locator('.pane.on .project-row', { hasText: 'Prova: dois lados' }).locator('[data-status=Revisar]').waitFor()
  await row.click(); await two.locator('.audio-box .wave').waitFor(); console.log('gravação na pasta e tocável na outra tela')
  // 3. recado de lá volta para cá
  await two.getByLabel('Recado', { exact: true }).fill('Mais devagar no começo'); await btn(two, 'Salvar recado').click()
  await until('recado na primeira tela', () => one.getByLabel('Editar recado').evaluateAll((x) => x.some((i) => i.value === 'Mais devagar no começo')))
  // 4. os dois mudam o texto com o computador fora do ar
  await btn(two, 'Roteiro').click(); await btn(one, 'Roteiro').click()
  pc.kill(); await sleep(400)
  await one.getByLabel('Fala').first().fill('Versão da tela um.'); await two.getByLabel('Fala').first().fill('Versão da tela dois.')
  await sleep(1200); pc = up(); await until('voltou', () => fetch(url).then((r) => r.ok, () => false))
  const said = async (p) => p.getByLabel('Fala').first().inputValue()
  await until('as duas concordam', async () => (await said(one)) === (await said(two)), 25000)
  const win = await said(one), lost = win.includes('um') ? 'Versão da tela dois.' : 'Versão da tela um.'
  await btn(one, 'Histórico').click(); await until('o outro texto no Histórico', async () => { for (const v of await one.locator('.versions button').all()) { await v.click(); if ((await one.locator('dialog').innerText()).includes(lost)) return true } })
  await btn(one, 'Fechar').click(); console.log('conflito resolvido sem perder texto')
  // 5. descartada numa tela: aparece na Lixeira da outra, e o áudio chega ao computador marcado como descartado
  await btn(one, 'Ler e gravar').click(); await btn(one, 'Gravar').click(); await one.waitForSelector('.live'); await one.waitForTimeout(1600)
  await btn(one, 'Finalizar').click(); await btn(one, 'Descartar').click()
  const state = () => JSON.parse(readFileSync(join(box, 'Roteiros', folder('Prova dois lados'), 'estado.json'), 'utf8'))
  const out = await until('descartada no estado.json, com arquivo', () => { const e = state(); return e.descartadas[0]?.arquivo && e })
  assert.equal(out.gravacoes.length, 1); assert.equal(out.gravacoes[0].recados[0].texto, 'Mais devagar no começo'); assert.ok(out.gravacoes[0].arquivo.endsWith('.wav'))
  assert.ok(existsSync(join(box, 'Roteiros', folder('Prova dois lados'), out.descartadas[0].arquivo)))
  await two.goto(url + '/#trash'); await two.getByText(/Descartada · /).waitFor(); console.log('descartada chegou ao computador, à parte')
  await btn(two, 'Excluir tomada de vez').click(); await btn(two, 'Confirmar exclusão').click()
  await until('excluída de vez sai da pasta do roteiro', () => !state().descartadas.length && readdirSync(join(box, 'Roteiros', folder('Prova dois lados'))).filter((x) => x.endsWith('.wav')).length === 1)
  await btn(one, 'Sair do leitor').click(); await one.getByLabel('Fala').first().waitFor(); console.log('excluída de vez saiu da pasta')
  // 6. o agente deixa um arquivo na Entrada
  writeFileSync(join(box, 'Entrada', 'novo.md'), '## 1 · Vindo do agente\n\n### Gancho\n- **Voz:** calma\n\nOlá.\n\n## 2 · Segundo do agente\n\nTchau.\n')
  await btn(one, 'Voltar').click(); await one.locator('.project-title', { hasText: 'Vindo do agente' }).first().waitFor({ timeout: 12000 })
  assert.ok(existsSync(join(box, 'Entrada', 'Já entrou'))); console.log('arquivo do agente virou roteiro')
  // 7. convite
  await one.goto(url + '/#links'); await btn(one, 'Ligar um celular').click(); await one.locator('.invite > svg > path').waitFor(); await btn(one, 'Copiar link').click()
  assert.match(await one.evaluate(() => navigator.clipboard.readText()), /^ROTEIROS1[A-Z2-7]{60,}$/); await one.waitForTimeout(300); await one.screenshot({ path: 'tmp/convite.png' }); await btn(one, 'Cancelar').click(); console.log('convite por QR e por link')
  assert.deepEqual(errors, [])
} catch (e) { for (const [i, c] of b.contexts().entries()) await c.pages()[0].screenshot({ path: `tmp/pc-falha-${i}.png` }); throw e } finally { await b.close(); pc.kill() }
