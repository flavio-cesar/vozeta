// Computador e celular de verdade se falando: o programa daqui e o aplicativo num Android por adb (APK com DEPURAR=1).
// Uso: node tests/ligar.mjs CAMINHO/vozeta.exe
import { chromium } from 'playwright-core'
import { attach } from './webview.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const ADB = process.env.ADB || process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe', APP = 'io.github.flaviocesar.roteiros'
const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 1e8 }), sh = (c) => adb('shell', c).toString().trim()
mkdirSync('tmp/ligar', { recursive: true }); const photo = (n) => writeFileSync(`tmp/ligar/${n}.png`, adb('exec-out', 'screencap', '-p'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, f, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const v = await f(); if (v) return v } throw Error('não aconteceu: ' + what) }
const dir = mkdtempSync(join(tmpdir(), 'ligar-')), box = join(dir, 'acervo'), url = 'http://127.0.0.1:4828', t0 = Date.now()
const ok = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', m)
const up = () => spawn(process.argv[2], ['-pasta', box, '-ligacoes', join(dir, 'l.json'), '-porta', '4828', '-celular', '4829', '-escuta', '127.0.0.1', '-sem-navegador'], { env: { ...process.env, ROTEIROS_ENDERECO: '10.0.2.2' }, stdio: 'ignore' })
let pc = up(), b
const alive = () => fetch(url).then((r) => r.ok, () => false)
const folder = (n) => { const d = readdirSync(join(box, 'Roteiros')).find((x) => x.startsWith(n)); return d && join(box, 'Roteiros', d) }
try {
  sh(`pm clear ${APP}`); sh(`pm grant ${APP} android.permission.RECORD_AUDIO`); sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); sh(`am start -W -n ${APP}/.Tela`)
  const pid = await until('aplicativo', () => { try { return sh(`pidof ${APP}`) } catch { return '' } })
  adb('forward', 'tcp:9444', 'localabstract:webview_devtools_remote_' + pid)
  const cel = await until('página do aplicativo', () => attach().catch(() => null)); await cel.until("!!document.querySelector('.feature')", 40000)
  await until('programa', alive); b = await chromium.launch({ headless: true, channel: 'chrome' })
  const p = await (await b.newContext({ viewport: { width: 1366, height: 800 }, locale: 'pt-BR' })).newPage(); p.setDefaultTimeout(8000)
  const btn = (name) => p.getByRole('button', { name, exact: true }).and(p.locator('button:not([inert] *)')).first()
  const invite = async () => { await p.goto(url + '/#links'); await btn('Ligar um celular').click(); return (await p.locator('.invite .code').innerText()).replace(/\s/g, '') }
  const cancelAndCall = async () => { await btn('Cancelar').click(); await btn('Ligar um celular').click(); await p.locator('.invite .code').waitFor() }
  const fill = (sel, v) => cel.run(`const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.offsetParent&&!x.closest('[inert]'));e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))`)
  const paste = async (text) => { await cel.run(`const t=document.createElement('textarea');t.value=${JSON.stringify(text)};document.body.append(t);t.select();const r=document.execCommand('copy');t.remove();if(!r)throw Error('sem copiar')`); await cel.click('Colar o link') }
  const on = () => cel.run("return document.querySelector('.peer small')?.innerText||''")
  ok('os dois abertos')
  // 1. link errado, link certo, link gasto
  await cel.click('Mais'); await sleep(500); photo('1-mais'); await cel.click('Conexões'); await cel.until("!!document.querySelector('.join')"); await sleep(300); photo('2-ligar')
  await paste('oi, tudo bem?'); await cel.until("document.querySelector('.join .alert')?.innerText.includes('não é do painel')")
  const text = await invite(); await paste('Olha o link: ' + text + ' valeu')
  await until('ligado', async () => /Em dia/.test(await on())); await p.getByText('Celular ligado').first().waitFor(); photo('3-ligado'); ok('ligou colando o link')
  // 2. do computador para o celular
  await p.goto(url + '/#home'); await btn('Novo roteiro').click(); await p.getByLabel('Título').last().fill('Do computador'); await p.keyboard.press('Enter'); await p.getByLabel('Fala').first().fill('Texto escrito no computador.')
  await cel.click('Roteiros'); await cel.until("[...document.querySelectorAll('.pane.on .project-title')].some(x=>x.innerText.includes('Do computador'))", 15000); ok('roteiro do computador no celular')
  // 3. o celular muda e grava
  await cel.run("[...document.querySelectorAll('.pane.on .project-title')].find(x=>x.innerText.includes('Do computador')).click()"); await cel.until("!!document.querySelector('.layer textarea')"); await sleep(700); photo('4-editor')
  await cel.until("[...document.querySelectorAll('.layer textarea')].some(x=>x.value.includes('Texto escrito no computador'))", 15000)
  await cel.run("const e=[...document.querySelectorAll('.layer textarea')].find(x=>x.value.includes('Texto escrito'));e.value='Mudei no celular.';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))")
  await until('mudança na pasta', () => readFileSync(join(folder('Do computador'), 'roteiro.md'), 'utf8').includes('Mudei no celular.')); ok('mudança do celular na pasta')
  await cel.click('Ler e gravar'); await cel.click('Gravar'); await cel.until("!!document.querySelector('.live')", 10000); await sleep(5000); await cel.click('Finalizar'); await cel.click('Salvar tomada')
  const wav = await until('áudio na pasta', () => { const d = folder('Do computador'); const f = readdirSync(d).find((x) => x.endsWith('.wav')); return f && join(d, f) }, 25000)
  assert.ok(statSync(wav).size > 300000, 'áudio curto'); ok('gravação do celular no computador, ' + Math.round(statSync(wav).size / 1024) + ' KB')
  await p.goto(url + '/#takes'); await p.locator('.pane.on').getByText('Do computador').first().waitFor()
  // 4. computador some e volta
  pc.kill(); await cel.run("location.hash.length"); await cel.click('Voltar').catch(() => {}); await cel.click('Mais').catch(() => {}); await sleep(400); await cel.click('Conexões'); await until('percebe a falta', async () => /Fora de alcance/.test(await on()), 40000); await sleep(300); photo('5-longe'); ok('percebeu que o computador sumiu')
  pc = up(); await until('programa', alive); await until('voltou sozinho', async () => /Em dia/.test(await on()), 30000); ok('voltou sozinho')
  // 5. cortar pelo computador; ligar de novo digitando
  await p.goto(url + '/#links'); await p.reload(); await p.locator('.peer, .device').first().waitFor(); await btn('Desligar').click()
  await cel.until("!!document.querySelector('.join')", 15000); ok('desligado pelo computador')
  await paste(text); await cel.until("document.querySelector('.join .alert')?.innerText.includes('já foi usado')", 15000); ok('link velho recusado')
  await invite()
  await cancelAndCall(); await p.locator('.invite summary').click(); const by = await p.locator('.invite details').innerText(); const place = by.match(/\d+\.\d+\.\d+\.\d+:\d+/)[0], code = by.match(/[A-Z2-9]{5}-[A-Z2-9]{5}/)[0]
  await cel.run("document.querySelector('.join details').open=true"); await fill('.join form input', place); await cel.run(`const e=document.querySelectorAll('.join form input')[1];e.value=${JSON.stringify(code)};e.dispatchEvent(new Event('input',{bubbles:true}))`); await cel.click('Ligar')
  await until('ligado digitando', async () => /Em dia/.test(await on())); ok('ligou digitando')
  assert.equal(await cel.run("return new Promise(r=>{const q=indexedDB.open('estudio-local');q.onsuccess=()=>{const g=q.result.transaction('files').objectStore('files').get('data');g.onsuccess=()=>r(g.result.projects.filter(p=>p.title==='Do computador').length)}})"), 1, 'roteiro repetido')
  assert.deepEqual(cel.errors, []); ok('sem repetir nada e sem erro na página')
  // 6. link mandado de longe: colado com o computador fora de alcance, liga sozinho depois
  await btn('Desligar').click(); await cel.until("!!document.querySelector('.join')", 15000)
  const far = execFileSync(process.argv[2], ['-porta', '4828', 'ligar'], { env: { ...process.env, ROTEIROS_ENDERECO: '10.0.2.2' } }).toString(); assert.match(far, /Vale até/)
  pc.kill(); await sleep(500); await paste(far); await cel.until("document.body.innerText.includes('Link guardado')", 15000); await sleep(400); photo('6-guardado')
  sh(`am force-stop ${APP}`); sh(`am start -W -n ${APP}/.Tela`); const pid2 = await until('reabriu', () => { try { return sh(`pidof ${APP}`) } catch { return '' } })
  adb('forward', 'tcp:9444', 'localabstract:webview_devtools_remote_' + pid2); const again = await until('página reaberta', () => attach().catch(() => null)); await again.until("!!document.querySelector('.feature')", 30000)
  pc = up(); await until('programa', alive); await until('ligou sozinho', async () => (await (await fetch(url + '/api/estado', { headers: { 'X-Roteiros': '1' } })).json()).aparelhos.length === 1, 40000); ok('link guardado: ligou sozinho depois de fechar e abrir os dois')
} catch (e) { try { photo('falha') } catch {} ; await b?.contexts()[0]?.pages()[0]?.screenshot({ path: 'tmp/ligar/falha-pc.png' }); throw e } finally { await b?.close(); pc.kill() }
process.exit(0)
