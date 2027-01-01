// O aplicativo contra o programa do computador, sem Android: a página de verdade e o código de rede de
// verdade (celular/teste). O endereço de casa que vai no convite não existe: só a ponte leva até o computador.
// Pasta, ligações e portas próprias. Uso: node tests/longe.mjs CAMINHO/vozeta.exe CAMINHO/ponte.exe
//   NAVEGADOR   programa do navegador; sem ele, usa o Chrome instalado, sem janela
import { chromium } from 'playwright-core'
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createServer, connect } from 'node:net'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const exe = process.argv[2], dir = mkdtempSync(join(tmpdir(), 'longe-')), box = join(dir, 'acervo'), url = 'http://127.0.0.1:4828', casa = 'https://appassets.androidplatform.net'
const args = ['-pasta', box, '-ligacoes', join(dir, 'l.json'), '-porta', '4828', '-celular', '4829', '-escuta', '127.0.0.1', '-sem-navegador'], env = { ...process.env, ROTEIROS_ENDERECO: '192.0.2.1' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), t0 = Date.now(), ok = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', m)
const until = async (what, f, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v } throw Error('não aconteceu: ' + what) }
const up = () => spawn(exe, args, { env, stdio: 'ignore' })
const alive = () => fetch(url).then((r) => r.ok, () => false)
const api = async (method, path) => (await fetch(url + path, { method, headers: { 'X-Roteiros': '1' } })).json()
const roteiro = (n, title, fala) => writeFileSync(join(box, 'Entrada', n + '.md'), `## 1 · ${title}\n\n### Gancho\n\n${fala}\n`)

execFileSync('bash', ['celular/teste/montar.sh', join(dir, 'classes').replaceAll('\\', '/')])
const java = spawn('java', ['-Xmx128m', '-cp', join(dir, 'classes'), 'io.github.flaviocesar.roteiros.Simula'], { stdio: ['pipe', 'pipe', 'inherit'] })
const espera = new Map(); let vez = 0
createInterface({ input: java.stdout }).on('line', (l) => { const i = l.indexOf(' '); espera.get(l.slice(1, i))(l.slice(i + 1)) })
const cel = (ordem) => new Promise((r) => { espera.set(String(++vez), r); java.stdin.write(`@${vez} ${ordem}\n`) })

// a internet do celular: 1,5 MB por segundo, e cai quando o teste manda
const fios = new Set(); let noAr = true
const internet = createServer((a) => {
  if (!noAr) return a.destroy()
  const z = connect(8453, '127.0.0.1'); fios.add(a).add(z); let livre = 0
  const levar = (de, para) => de.on('data', (d) => { para.write(d); livre = Math.max(livre, Date.now()) + d.length / 1500; const e = livre - Date.now(); if (e > 5) { de.pause(); setTimeout(() => de.resume(), e) } })
  levar(a, z); levar(z, a)
  for (const [x, y] of [[a, z], [z, a]]) { x.on('error', () => {}); x.on('close', () => { fios.delete(x); y.destroy() }) }
}).listen(8454, '127.0.0.1')
const rede = (sim) => { noAr = sim; if (!sim) for (const x of fios) x.destroy() }
const chave = execFileSync(exe, [...args, 'ponte', '127.0.0.1:8454'], { env }).toString().match(/lista da ponte:\s+(\S+)/)[1]
writeFileSync(join(dir, 'paineis.txt'), chave + '\n')
const ponte = spawn(process.argv[3], ['-escuta', '127.0.0.1:8453', '-paineis', join(dir, 'paineis.txt')], { stdio: 'ignore' })
let pc = up(), b
try {
  await until('programa', alive)
  roteiro('um', 'Para ler na rua', 'Texto que veio do computador.')
  b = await chromium.launch({ headless: true, ...(process.env.NAVEGADOR ? { executablePath: process.env.NAVEGADOR } : { channel: 'chrome' }) })
  const c = await b.newContext({ viewport: { width: 393, height: 780 }, hasTouch: true, isMobile: true, locale: 'pt-BR' }), errors = []
  await c.route(casa + '/**', (r) => { const p = new URL(r.request().url()).pathname, f = join('dist', p === '/' ? 'index.html' : p); existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404 }) })
  await c.exposeFunction('noCelular', cel)
  await c.addInitScript(() => {
    let ligado = false, copiado = ''
    const conta = (f, v) => window.nativo[f]?.(v)
    window.colarIsto = (t) => (copiado = t)
    const ligar = async (t) => { const r = await noCelular('parear ' + t.replace(/\n/g, ' ')); if (/^(ligado|mesmo)/.test(r)) ligado = true; conta('ligou', { ligado: 'ok' }[r] || r.replace(/^ERRO (\S+).*/, '$1')) }
    window.Nativo = {
      ligacao: () => JSON.stringify({ ligado, nome: 'Computador' }), livre: () => 1e10, microfones: () => '[]', escuro() {}, fechar() { conta('acabou', false) },
      abrir() { conta('pronto', 48000) },
      colar: () => conta('colou', copiado), parear: ligar, desligar() { ligado = false; noCelular('esquecer') },
      async pedir(id, canal, metodo, rota, corpo) {
        const r = await noCelular(`${canal} ${metodo} ${rota} ${corpo}`), m = r.match(/^(\d+) (\d+) ?(.*)$/)
        if (m) return nativo.resposta(id, +m[1], m[3], +m[2])
        const why = r.split(' ')[1]
        if (why === 'cortado') { ligado = false; noCelular('esquecer') }
        nativo.resposta(id, why === 'cortado' ? -1 : 0, why, 0)
      },
    }
  })
  const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000)
  await p.goto(casa + '/index.html'); await p.waitForSelector('.feature')
  const tela = async (hash) => { await p.evaluate((h) => (location.hash = h), hash); await sleep(500) }
  const botao = (nome) => p.getByRole('button', { name: nome, exact: true }).and(p.locator('button:not([inert] *)')).first()
  const colar = async (t) => { await p.evaluate((x) => colarIsto(x), t); await botao('Colar o link').click() }
  const frase = (t) => p.locator('.connections').getByText(t).first().waitFor({ timeout: 25000 })
  const convite = async () => (await api('POST', '/api/convite')).texto
  mkdirSync('tmp', { recursive: true })

  const aqui = p.locator('.pane.on')
  await tela('links'); await colar('bom dia'); await frase('não é do painel')
  const v = await convite(); await colar('segue o link: ' + v); await frase('Em dia'); ok('ligou colando o link')
  await tela('scripts'); await aqui.locator('.project-title', { hasText: 'Para ler na rua' }).first().waitFor(); ok('roteiro do computador no celular')
  assert.match(await cel('caminho'), /ponte/)
  // uma gravação de 3 minutos sobe, um roteiro novo chega no meio, a internet cai e volta
  await aqui.locator('.project-title', { hasText: 'Para ler na rua' }).first().click(); await botao('Gravar').click(); await p.waitForSelector('.live')
  const som = await p.evaluate(async () => {
    const pcm = new Int16Array(48000 * 180); let x = 7
    for (let i = 0; i < pcm.length; i++) pcm[i] = (x = (x * 16807) % 2147483647) % 9000
    for (let i = 0; i < pcm.length; i += 24000) {
      const b = new Uint8Array(pcm.buffer, i * 2, 48000); let s = ''
      for (let k = 0; k < b.length; k += 16384) s += String.fromCharCode(...b.subarray(k, k + 16384))
      nativo.bloco(btoa(s), 0); if (i % 480000 === 0) await new Promise((r) => setTimeout(r, 30))
    }
    return pcm.byteLength
  })
  await botao('Finalizar').click(); await botao('Salvar tomada').click(); ok('gravou ' + (som / 1e6).toFixed(1) + ' MB')
  const chegando = () => readdirSync(join(box, '.sistema', 'chegando')).map((f) => statSync(join(box, '.sistema', 'chegando', f)).size)[0] || 0
  const wavs = () => readdirSync(join(box, 'Roteiros'), { recursive: true }).filter((f) => f.endsWith('.wav'))
  await until('começou a subir', () => chegando() > 2e6); await tela('links'); await frase('Enviando'); await p.screenshot({ path: 'tmp/longe-envio.png' })
  roteiro('dois', 'Chegou no meio', 'Este não pode esperar o áudio.'); await until('entrou no computador', () => readdirSync(join(box, 'Roteiros')).length === 2, 9000)
  const entrou = Date.now(); await tela('scripts'); await aqui.locator('.project-title', { hasText: 'Chegou no meio' }).first().waitFor()
  assert.ok(chegando() > 0, 'o áudio já tinha acabado'); assert.ok(Date.now() - entrou < 3000, 'o roteiro esperou o áudio'); ok('roteiro novo chegou em ' + (Date.now() - entrou) + ' ms com o áudio subindo')
  rede(false); const parou = await (await sleep(700), chegando()); await tela('links'); await frase('esperando o computador'); assert.equal(wavs().length, 0, 'deu por enviado pela metade'); await p.screenshot({ path: 'tmp/longe-queda.png' })
  await sleep(2500); assert.equal(chegando(), parou); rede(true); ok('internet caiu com ' + (parou / 1e6).toFixed(1) + ' MB no computador')
  await until('voltou de onde parou', () => chegando() > parou, 60000); await p.locator('.connections').getByText('Em dia, tudo enviado').waitFor({ timeout: 60000 }); assert.equal(wavs().length, 1)
  const guardado = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('estudio-local'); q.onsuccess = () => { const s = q.result.transaction('files').objectStore('files'), g = s.get('data'); g.onsuccess = () => { const a = s.get(g.result.projects.flatMap((x) => x.takes).find((x) => !x.demo && x.bytes > 1e7).id); a.onsuccess = async () => r([...new Uint8Array(await crypto.subtle.digest('SHA-256', a.result.pcm))].map((x) => x.toString(16).padStart(2, '0')).join('')) } } }))
  assert.equal(createHash('sha256').update(readFileSync(join(box, 'Roteiros', wavs()[0])).subarray(44)).digest('hex'), guardado); ok('o áudio chegou inteiro, SHA-256 igual ao do celular')
  // o computador some, o motivo aparece e tudo volta sozinho
  await tela('links'); pc.kill(); await frase('desligado, sem internet ou com o painel fechado'); await p.screenshot({ path: 'tmp/longe-1.png' })
  await colar(v); await p.locator('.connections .alert', { hasText: 'painel fechado' }).waitFor({ timeout: 25000 }); ok('sem alcance, com o motivo real')
  pc = up(); await until('programa', alive); await frase('Em dia'); ok('voltou sozinho')
  assert.equal((await api('GET', '/api/estado')).aparelhos.length, 1)
  // ligado em casa antes da ponte e atualizado já na rua: colar um link novo resolve, sem ligar de novo
  await cel('so-casa'); await frase('Não alcancei o computador'); await p.screenshot({ path: 'tmp/longe-atualizado.png' })
  await colar(await convite()); await p.locator('.connections').getByText('Em dia, tudo enviado').waitFor({ timeout: 20000 })
  assert.equal((await api('GET', '/api/estado')).aparelhos.length, 1); assert.match(await cel('caminho'), /ponte/); assert.equal(wavs().length, 1); ok('atualizado na rua: o link novo ensinou a ponte')
  // cortado no computador: o código velho não serve; o novo, sim, e nada se repete
  await fetch(url + '/api/aparelhos/1', { method: 'DELETE', headers: { 'X-Roteiros': '1' } }); await botao('Ler o QR Code').waitFor({ timeout: 30000 })
  await colar(v); await frase('não é o último'); ok('código velho recusado com o motivo')
  // colado com o computador fora do ar: fica guardado e liga sozinho
  const w = await convite(); pc.kill(); await sleep(400); await colar(w); await frase('Link guardado'); await p.screenshot({ path: 'tmp/longe-2.png' })
  pc = up(); await until('programa', alive); await frase('Em dia'); ok('link guardado ligou sozinho')
  assert.equal(readdirSync(join(box, 'Roteiros')).length, 2); assert.equal(wavs().length, 1); assert.deepEqual(errors, []); ok('sem repetir roteiro e sem erro na página')
} catch (e) { await b?.contexts()[0]?.pages()[0]?.screenshot({ path: 'tmp/longe-falha.png' }); throw e } finally { await b?.close(); pc.kill(); java.kill(); ponte.kill(); internet.close(); rede(false) }
await sleep(300); rmSync(dir, { recursive: true, force: true })
