// A tela do celular, com o aplicativo imitado, falando com o programa do computador. O que acontece quando os dois se
// perdem de vista, e quando a pasta do computador volta de uma cópia antiga. Nada disso pode apagar a única cópia.
// Uso: node tests/alcance.mjs CAMINHO/Vozeta.exe
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'roteiros-')), box = join(dir, 'acervo'), url = 'http://127.0.0.1:4838'
const up = () => spawn(process.argv[2], ['-pasta', box, '-ligacoes', join(dir, 'l.json'), '-porta', '4838', '-celular', '4839', '-escuta', '127.0.0.1', '-sem-navegador'], { env: { ...process.env, ROTEIROS_ENDERECO: '127.0.0.1' }, stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v } throw Error('não aconteceu: ' + what) }
const alive = () => until('programa no ar', () => fetch(url).then((r) => r.ok, () => false))
const wavs = () => readdirSync(join(box, 'Roteiros'), { recursive: true }).filter((x) => x.endsWith('.wav')).length
let pc = up(); await alive()
const b = await chromium.launch({ headless: true, ...(process.env.NAVEGADOR ? { executablePath: process.env.NAVEGADOR } : { channel: 'chrome' }) })
function phone() {
  let timer
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) }
  window.Nativo = {
    ligacao: () => '{"ligado":true,"nome":"Computador de teste"}', microfones: () => '[{"id":"1","name":"Microfone"}]', livre: () => 5e9, escuro() {}, tela() {}, parear() {}, desligar() {},
    abrir() {
      let n = 0
      setTimeout(() => window.nativo.pronto(48000))
      timer = setInterval(() => { const x = new Int16Array(4800); for (let i = 0; i < 4800; i++) x[i] = 8000 * Math.sin(n++ / 17); window.nativo.bloco(b64(new Uint8Array(x.buffer)), 0) }, 100)
    },
    fechar() { clearInterval(timer); setTimeout(() => window.nativo.acabou(false)) },
    async pedir(id, channel, method, path, body) {
      if (window.away || (window.slow && channel === 'audio')) return setTimeout(() => window.nativo.resposta(id, -2, 'longe'), 50)
      try {
        const r = await fetch(path, { method, body: body ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : undefined, headers: { 'X-Roteiros': '1' } })
        window.nativo.resposta(id, r.status, b64(new Uint8Array(await r.arrayBuffer())), +r.headers.get('X-Total'))
      } catch { window.nativo.resposta(id, -2, 'longe') }
    },
  }
}
try {
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'pt-BR' })).newPage()
  p.setDefaultTimeout(6000); await p.addInitScript(phone); await p.goto(url); await p.waitForSelector('.feature')
  const btn = (name) => p.getByRole('button', { name, exact: true }).and(p.locator('button:not([inert] *)')).first(), tap = (name) => btn(name).tap()
  const record = async (end) => { await tap('Gravar'); await p.waitForSelector('.live'); await p.waitForTimeout(1500); await tap('Finalizar'); await tap(end) }
  const trash = async () => { await p.goto(url + '/#trash'); await btn('Excluir tomada de vez').waitFor(); await tap('Excluir tomada de vez') }
  await tap('Novo roteiro'); await p.getByLabel('Título').last().fill('Na rua'); await tap('Criar roteiro'); await p.getByLabel('Fala').first().fill('Oi.')
  await tap('Ler e gravar'); await record('Salvar tomada'); await until('a primeira chegou', () => wavs() === 1)
  await sleep(1500); cpSync(box, join(dir, 'copia'), { recursive: true }) // a cópia de segurança, com uma gravação só
  // 1. fora de alcance: a descartada só existe no celular, e a tela diz isso
  await p.evaluate(() => (window.away = true))
  await p.goto(url + '/#scripts'); await p.locator('.pane.on .project-title', { hasText: 'Na rua' }).tap(); await tap('Roteiro'); await tap('Ler e gravar'); await record('Descartar')
  await trash(); await p.getByText(/apaga a única cópia/).waitFor(); await tap('Fechar'); console.log('fora de alcance, avisa que é a única cópia')
  // 2. voltou: o áudio sobe, e aí sim a cópia do computador existe
  await p.evaluate(() => (window.away = false)); await until('a descartada chegou', () => wavs() === 2, 30000); await sleep(600)
  await trash(); await p.getByText(/No computador continua na lixeira/).waitFor(); await tap('Fechar'); console.log('depois de enviada, pode sair do celular')
  // 3. a pasta do computador volta da cópia antiga: a segunda gravação sobrevive no celular e sobe de novo
  pc.kill(); await sleep(500); rmSync(box, { recursive: true }); cpSync(join(dir, 'copia'), box, { recursive: true }); assert.equal(wavs(), 1)
  pc = up(); await alive(); await until('a gravação nova voltou para a pasta restaurada', () => wavs() === 2, 45000)
  await p.goto(url + '/#trash'); await p.getByText(/Descartada · /).waitFor(); console.log('pasta restaurada de uma cópia antiga não apaga o que é novo')
  // 4. o computador exclui de vez uma tomada que ainda está só no celular: ela volta para a Lixeira e sobe
  const c = await (await b.newContext({ viewport: { width: 1366, height: 800 }, locale: 'pt-BR' })).newPage()
  c.setDefaultTimeout(6000); await c.goto(url); await c.waitForSelector('.feature')
  const click = (name) => c.getByRole('button', { name, exact: true }).and(c.locator('button:not([inert] *)')).first().click()
  const back = async () => { await p.goto(url + '/#scripts'); await p.locator('.pane.on .project-title', { hasText: 'Na rua' }).tap() }
  const items = async () => (await (await fetch(url + '/api/mudancas?desde=0', { headers: { 'X-Roteiros': '1' } })).json()).itens.filter((x) => !x.apagado)
  const takes = async () => (await items()).find((x) => x.dados.title === 'Na rua')?.dados.takes || []
  await p.evaluate(() => (window.slow = true)); await back(); await tap('Roteiro'); await tap('Ler e gravar'); await record('Descartar')
  await until('o computador soube da terceira, sem o áudio', async () => (await takes()).length === 3); assert.equal(wavs(), 2)
  await c.goto(url + '/#trash'); await until('as duas na Lixeira do computador', async () => (await c.getByText(/Descartada · /).count()) === 2)
  await click('Excluir tomada de vez'); await click('Confirmar exclusão')
  await until('excluída no computador', async () => (await takes()).length !== 3, 9000).catch(() => {}) // o celular pode devolver antes de dar para ver
  await p.evaluate(() => (window.slow = false)); await until('a única cópia voltou e subiu', async () => (await takes()).length === 3 && wavs() === 3, 40000); console.log('excluir no computador não apaga a única cópia, que está no celular')
  // 5. o computador exclui o roteiro inteiro, e o celular o restaura: ele continua subindo
  await c.goto(url + '/#scripts'); await c.getByRole('button', { name: 'Opções de Na rua' }).and(c.locator('button:not([inert] *)')).first().click(); await click('Mover para a lixeira')
  await c.goto(url + '/#trash'); await c.getByRole('button', { name: 'Opções de Na rua' }).and(c.locator('button:not([inert] *)')).first().click(); await click('Excluir de vez'); await click('Confirmar exclusão')
  await until('excluído no computador', async () => !(await takes()).length)
  await p.goto(url + '/#trash'); await btn('Opções de Na rua').waitFor({ timeout: 20000 }); await sleep(800); await tap('Opções de Na rua'); await tap('Restaurar')
  await until('o roteiro restaurado subiu com os áudios', async () => (await takes()).length === 3 && wavs() === 3, 40000); console.log('roteiro restaurado no celular volta a subir')
} catch (e) { console.log('FALHOU:', e.message.split('\n')[0]); await b.contexts()[0].pages()[0].screenshot({ path: 'tmp/alcance-falha.png' }); throw e } finally { await b.close(); pc.kill() }
