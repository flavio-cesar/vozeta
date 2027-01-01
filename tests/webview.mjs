// Dirige a página dentro do aplicativo instalado, pela depuração do WebView (APK montado com DEPURAR=1).
const base = 'http://127.0.0.1:' + (process.env.PORTA_WEBVIEW || 9444)
export async function attach() {
  const [page] = await (await fetch(base + '/json')).json()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)))
  let id = 0
  const waiting = new Map(), errors = []
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) waiting.get(m.id)(m)
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '))
  }
  const send = (method, params = {}) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })) })
  await send('Runtime.enable'); await send('Page.enable')
  const run = async (code) => {
    const { result } = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (code, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(120)) if (await run('return ' + code)) return true; throw Error('não aconteceu: ' + code) }
  const click = async (text) => { const f = `[...document.querySelectorAll('button')].find(b=>b.offsetParent&&!b.closest("[inert]")&&(b.innerText.trim().split("\\n").includes(${JSON.stringify(text)})||b.ariaLabel===${JSON.stringify(text)}))`; await until('!!' + f); await run(f + '.click()') }
  return { run, wait, until, click, send, errors, close: () => ws.close() }
}
