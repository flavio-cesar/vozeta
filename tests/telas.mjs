import { run, snap, url } from './chrome.mjs'
await run(async (tab) => {
  for (const w of process.env.LARGURA ? [+process.env.LARGURA] : [1366, 390, 768, 1920]) {
    const mode = w === 390 ? 'celular' : w === 1366 ? 'pc' : w,
      p = await tab(w, w === 390 ? 844 : w === 1920 ? 1080 : w === 768 ? 1024 : 900, w <= 768)
    const click = async (name) => p.getByRole('button', { name, exact: true }).first().click()
    const shoot = async (name) => {
      await snap(p, 'tmp/telas/' + mode + '-' + name)
    }
    const home = async () => {
      await p.goto(url + '/#home')
      await p.waitForSelector('.feature')
    }
    try {
      await shoot('inicio')
      await click('Editar roteiro')
      await p.waitForSelector('.paper')
      await shoot('editor')
      await click('Ler e gravar')
      await p.waitForSelector('.voice')
      await p.keyboard.press('Space')
      await p.waitForTimeout(350)
      await p.keyboard.press('Space')
      let sc = await p.locator('.scroll').evaluate((el) => el.scrollTop)
      if (sc < 1 || sc > 40) throw Error('Salto no espaço ' + sc)
      await p.keyboard.press('ArrowDown')
      await p.waitForTimeout(100)
      await p.keyboard.press('ArrowUp')
      await click('Gravar')
      await p.waitForSelector('.live')
      await p.waitForTimeout(1750)
      if (await p.locator('.topic-text, .scroll h2').first().evaluate((el) => { const r = el.getBoundingClientRect(); return !document.elementFromPoint(r.left + 4, Math.max(r.top + 8, 90))?.closest('.reading') })) throw Error('Leitor coberto')
      await shoot('leitor')
      await click('Finalizar')
      await p.waitForSelector('.preview')
      await shoot('corte')
      await click('Descartar')
      await home()
      await p.locator('.pane.on .project-title').nth(1).click()
      await p.waitForSelector('.audio-box .wave')
      await shoot('revisao')
      await click('Tratamento')
      await shoot('tratamento')
      await click('Montagem')
      await shoot('montagem')
      for (const [route, label] of [
        ['library', 'biblioteca'],
        ['links', 'conexoes'],
        ['queue', 'aprovacoes'],
        ['takes', 'gravacoes'],
        ['archive', 'arquivados'],
        ['trash', 'lixeira'],
        ['scripts', 'roteiros'],
      ]) {
        await p.goto(url + '/#' + route)
        await p.waitForSelector('.pane.on:not([inert]) .top')
        await shoot(label)
      }
      console.log(w, 'telas OK')
    } finally {
      await p.context().close()
    }
  }
})
