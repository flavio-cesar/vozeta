import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
export const url = 'http://127.0.0.1:' + (process.env.PORTA || 4818)
process.env.TEMP = process.env.TMP = resolve('tmp')
mkdirSync('tmp', { recursive: true })
// As telas de baixo continuam montadas e inertes: só vale o que está na frente
export function front(p) {
  for (const by of ['getByRole', 'getByLabel', 'getByText']) {
    const find = p[by].bind(p)
    p[by] = (...a) => find(...a).and(p.locator(':not([inert] *)'))
  }
  return p
}
export async function run(fn, extra = []) {
  const server = await preview({ preview: { host: '127.0.0.1', port: +(process.env.PORTA || 4818), strictPort: true } })
  let browser
  const errors = []
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.NAVEGADOR ? { executablePath: process.env.NAVEGADOR } : { channel: 'chrome' }),
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--disable-background-networking',
        '--font-render-hinting=none',
        '--disable-lcd-text',
        ...extra,
      ],
    })
    const tab = async (width = 1366, height = 900, touch = false) => {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 2,
        hasTouch: touch,
        isMobile: touch,
        locale: 'pt-BR',
        permissions: ['microphone'],
      })
      const p = front(await context.newPage())
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log('ERROR', e.message)
      })
      p.on('console', (m) => {
        if (['error', 'warning'].includes(m.type())) {
          errors.push(m.text())
          console.log(m.type(), m.text())
        }
      })
      p.setDefaultTimeout(5000)
      await p.goto(url)
      await p.waitForSelector('.feature')
      await p.evaluate(() => document.fonts.ready)
      return p
    }
    await fn(tab)
    if (errors.length) throw Error(errors.join(' / '))
  } finally {
    await browser?.close()
    await server.close()
  }
}
export async function snap(p, path) {
  await p.waitForTimeout(280)
  // Numa máquina lenta a janela ainda está fechando, e os botões saem menores. Só mede com a tela parada.
  await p.waitForFunction(
    () =>
      document
        .getAnimations()
        .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
    null,
    { timeout: 4000 },
  )
  const small = await p.evaluate(() =>
    Array.from(document.querySelectorAll('button,summary,input[type=range]'))
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && (r.width < 43.99 || r.height < 43.99)
      })
      .map((el) => el.outerHTML.slice(0, 80)),
  )
  if (small.length) throw Error(path + ' alvo de toque: ' + small.join(' '))
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (overflow > 0) throw Error(path + ' overflow ' + overflow)
  await p.mouse.move(0, 0)
  await p.screenshot({ path: path + '.png', scale: 'css' })
}
