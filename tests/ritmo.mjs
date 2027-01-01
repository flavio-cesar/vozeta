// Quadros perdidos nas trocas de tela, medidos pelo Android. Uso: node tests/ritmo.mjs velho|novo (aplicativo instalado com DEPURAR=1)
import { attach } from './webview.mjs'
import { execFileSync } from 'node:child_process'
const ADB = process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe', APP = 'io.github.flaviocesar.roteiros', old = process.argv[2] === 'velho'
const adb = (...a) => execFileSync(ADB, a, { maxBuffer: 1e8 }), sh = (c) => adb('shell', c).toString().trim(), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
sh(`pm clear ${APP}`); sh(`am start -W -n ${APP}/.Tela`); await sleep(2500)
adb('forward', 'tcp:9444', 'localabstract:webview_devtools_remote_' + sh(`pidof ${APP}`))
let a; for (let i = 0; !a && i < 40; i++) a = await attach().catch(() => sleep(250))
await a.until("!!document.querySelector('.feature')", 30000); await sleep(1500)
await a.run(`window.q=[];let l=performance.now();const f=(n)=>{q.push(n-l);l=n;requestAnimationFrame(f)};requestAnimationFrame(f);window.pulo=0;new PerformanceObserver(x=>x.getEntries().forEach(e=>pulo+=e.value)).observe({type:'layout-shift',buffered:false})`)
const go = async (names) => { for (const n of names) { if (old) { await a.click('Abrir menu'); await sleep(450) } else if (['Conexões', 'Biblioteca'].includes(n)) { await a.click('Mais'); await sleep(450) } await a.click(n); await sleep(650) } }
await go(['Roteiros', 'Gravações', 'Aprovações', 'Biblioteca', 'Conexões', 'Início']) // primeira passada monta as telas
sh(`dumpsys gfxinfo ${APP} reset`); await a.run('q.length=0;pulo=0')
await go(['Roteiros', 'Gravações', 'Aprovações', 'Biblioteca', 'Conexões', 'Início'])
const js = await a.run("const s=[...q].sort((a,b)=>a-b);return {quadros:s.length,p50:s[s.length>>1].toFixed(0),p95:s[Math.floor(s.length*.95)].toFixed(0),pior:s.at(-1).toFixed(0),acima50:s.filter(x=>x>50).length,pulo:pulo.toFixed(3)}")
console.log(process.argv[2], JSON.stringify(js)); console.log(sh(`dumpsys gfxinfo ${APP}`).split('\n').filter((l) => /Total frames|Janky frames:|percentile/.test(l) && !/gpu/i.test(l)).map((x) => x.trim()).slice(0, 6).join(' | ')); process.exit(0)
