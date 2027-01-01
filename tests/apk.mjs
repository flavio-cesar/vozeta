// Jornada no aplicativo instalado num Android ligado por adb. Uso: node tests/apk.mjs   (APK com DEPURAR=1)
import { attach } from './webview.mjs'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const ADB = process.env.ADB || process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe', APP = 'io.github.flaviocesar.roteiros'
const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 1e8 }), sh = (c) => adb('shell', c).toString().trim()
mkdirSync('tmp/apk', { recursive: true })
const photo = (n) => writeFileSync(`tmp/apk/${n}.png`, adb('exec-out', 'screencap', '-p'))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const tap = (label) => { // toca num botão do próprio Android
  sh('uiautomator dump /sdcard/j.xml'); const x = sh('cat /sdcard/j.xml'), m = x.match(new RegExp(`(?:text|resource-id)="[^"]*(?:${label})[^"]*"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i'))
  assert.ok(m, 'não achei ' + label); sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`)
}
sh(`pm clear ${APP}`); sh('rm -rf /sdcard/Download/Vozeta'); sh(`am start -n ${APP}/.Tela`)
const began = Date.now(); let pid
for (let i = 0; !(pid = (() => { try { return sh(`pidof ${APP}`) } catch { return '' } })()); i++) {
  assert.ok(i < 80, 'o aplicativo não abriu')
  if (i % 40 === 39) sh(`am start -n ${APP}/.Tela`) // simulador sobrecarregado desiste do processo
  await wait(250)
}
adb('forward', 'tcp:9444', 'localabstract:webview_devtools_remote_' + pid)
let a; for (let i = 0; !a && i < 60; i++) a = await attach().catch(() => wait(250))
await a.until("!!document.querySelector('.feature')", 40000); console.log('primeira abertura', Date.now() - began, 'ms')
await wait(600); photo('1-inicio')
await a.click('Ler e gravar'); await a.until("!!document.querySelector('.reader')"); await a.click('Gravar'); await wait(1500)
tap('permission_allow_foreground|While using|Durante o uso'); await wait(1200)
const x = sh('dumpsys window | grep mCurrentFocus'); if (/permission/i.test(x)) { tap('permission_allow_button|^Allow$|Permitir'); await wait(800) }
await a.until("!!document.querySelector('.live')", 10000)
const clock = () => a.run("const [m,s]=document.querySelector('.levels strong').innerText.split(':');return m*60+ +s")
await wait(3000); photo('2-gravando')
assert.match(sh(`dumpsys activity services ${APP}`), /isForeground=true/)
await a.click('Pausar'); const t0 = await clock(); await wait(2500); assert.equal(await clock(), t0, 'andou em pausa'); await a.click('Continuar')
sh('input keyevent 223'); await wait(15000); sh('input keyevent 224'); sh('wm dismiss-keyguard'); await wait(1500) // tela apagada
const t1 = await clock(); console.log('antes', t0, 's, depois de 15 s com a tela apagada', t1, 's'); assert.ok(t1 - t0 >= 14)
sh('input keyevent 4'); await wait(500); assert.ok(await a.run("return !!document.querySelector('.live')"), 'voltar encerrou a gravação')
await a.click('Finalizar'); await a.until("!!document.querySelector('.preview')", 10000); await wait(500); photo('3-conferir')
assert.equal(await a.run("return document.querySelector('.alert')?.innerText||''"), '')
await a.click('Salvar tomada'); await a.until("location.hash.startsWith('#review')", 10000); await wait(900); photo('4-revisao')
await a.run("document.querySelector('[aria-label*=\"riginal\" i]')?.click()"); await a.click('Baixar corte'); await wait(3500); photo('5-enviar')
const files = sh('ls -l /sdcard/Download/Vozeta'); console.log(files); assert.match(files, /\.wav/)
sh('input keyevent 4'); await wait(800)
rmSync('tmp/apk/corte.wav', { force: true })
adb('pull', '/sdcard/Download/Vozeta/' + files.match(/\S[^\n]*?(Tomada[^\n]*\.wav)/)[1].trim(), 'tmp/apk/corte.wav')
assert.deepEqual(a.errors, []); a.close(); console.log('jornada no celular OK')
