import assert from 'node:assert/strict'
import { run, snap } from './chrome.mjs'
import { parse, markdown } from '../src/script.js'
function format(body) {
  const data = parse(body)
  for (const d of data) {
    const result = parse(markdown(d))[0]
    const norm = (x) => JSON.stringify(x, (k, v) => (k === 'id' ? undefined : v))
    assert.ok(norm(d) === norm(result), 'Markdown não sobreviveu à ida e volta')
  }
  return data.length
}
assert.equal(
  format('## 1 · Teste\n### Começo\n- **Sobre:** A\n\nOi.\n\n## 2 · Dois\nFala.\n# Fora\n## 3 · Teste'),
  2,
)
await run(async (tab) => {
  for (const w of [1366, 390]) {
    const phone = w === 390,
      p = await tab(w, phone ? 844 : 900, phone),
      prefix = 'tmp/test' + w
    const btn = (name) => p.getByRole('button', { name, exact: true })
    const click = async (name) => {
      const l = typeof name === 'string' ? btn(name) : name
      await (phone ? l.tap() : l.click())
    }
    const wait = (ms) => p.waitForTimeout(ms)
    const fill = (name, value) => p.getByLabel(name, { exact: true }).first().fill(value)
    const nav = async (name) => {
      if (phone && name === 'Lixeira') await click('Mais')
      await click(p.locator(phone ? '.tabbar button, dialog button' : 'aside button').filter({ hasText: name }))
    }
    try {
      await click('Novo roteiro')
      await fill('Título', 'Prova local')
      if (phone) await click('Criar roteiro')
      else await p.keyboard.press('Enter')
      await fill('Nome do tópico', 'Abertura')
      await fill('Fala', 'Uma frase. Outra frase. <img src=x onerror=alert(1)>')
      await fill('Título', 'Prova editada')
      await click(phone ? 'Salvar' : 'Salvar versão')
      await click('Ler e gravar')
      await p.locator('.voice').waitFor()
      assert.equal(await p.locator('.voice img').count(), 0)
      await click('Testar microfone')
      await click('Encerrar teste')
      await click('Gravar')
      await btn('Pausar').waitFor()
      await wait(900)
      await click('Recado')
      await wait(300)
      await click('Fim')
      await click('Pausar')
      await wait(300)
      await click('Continuar')
      await wait(900)
      await click('Finalizar')
      await btn('Salvar tomada').waitFor()
      await p.getByLabel('Início', { exact: true }).press('ArrowRight')
      await p.getByLabel('Fim', { exact: true }).press('ArrowLeft')
      assert.ok(+(await p.getByLabel('Início', { exact: true }).inputValue()) > 0)
      await click('Ouvir áudio')
      await wait(270)
      await click('Pausar áudio')
      await click('Salvar tomada')
      await click('Ouvir áudio')
      await wait(240)
      await click('Pausar áudio')
      await fill('Recado', 'Ajustar aqui')
      await click('Salvar recado')
      await click('Nota 4')
      await fill('Opinião', 'Segunda versão')
      await click('Pedir mudança')
      await p.locator('.layer [data-status="Escrever"]').waitFor()
      await click('Aprovar')
      await p.locator('.layer [data-status="Aprovado"]').waitFor()
      await wait(400) // mudanças em rajada gravam juntas
      await p.reload()
      await p.locator('.layer [data-status="Aprovado"]').waitFor()
      assert.equal(await p.getByLabel('Editar recado').last().inputValue(), 'Ajustar aqui')
      await click('Roteiro')
      await click('Mais opções')
      await click('Mover para a lixeira')
      await p.locator('.pane.on:not([inert]) .top').waitFor()
      await nav('Lixeira')
      await click('Opções de Prova editada')
      await click('Restaurar')
      await nav('Roteiros')
      await fill('Buscar', 'prova editada')
      assert.equal(await p.locator('.pane.on .project-title').count(), 1)
      await click('Opções de Prova editada')
      await click('Histórico')
      await click(p.locator('.versions button').last())
      await click('Restaurar esta versão')
      await fill('Buscar', '')
      await p.locator('.pane.on .project-title').filter({ hasText: 'Prova local' }).waitFor()
      await snap(p, prefix)
      console.log(w, 'fluxo completo OK')
    } catch (e) {
      console.log((await p.locator('body').innerText()).slice(-850))
      await p.screenshot({ path: prefix + '-failure.png' })
      throw e
    } finally {
      await p.context().close()
    }
  }
})
