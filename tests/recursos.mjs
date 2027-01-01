import { run, snap, url } from './chrome.mjs'
import assert from 'node:assert/strict'
await run(async (tab) => {
  const p = await tab(390, 844, true)
  const click = (name) => p.getByRole('button', { name, exact: true }).first().tap()
  const route = async (id) => {
    await p.goto(url + '/#' + id)
    await p.waitForTimeout(180)
  }
  const wait = (t) => p.waitForTimeout(t)
  try {
    await snap(p, 'tmp/novo-celular')
    await click('Ler e gravar')
    await p.evaluate(() => {
      window.getFake = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Teste', 'NotAllowedError'))
    })
    await click('Gravar')
    await p.getByText(/Permissão negada/).waitFor()
    await p.evaluate(
      () =>
        (navigator.mediaDevices.getUserMedia = () =>
          Promise.reject(new DOMException('Teste', 'NotFoundError'))),
    )
    await click('Gravar')
    await p.getByText(/Nenhum microfone/).waitFor()
    await p.evaluate(() => (navigator.mediaDevices.getUserMedia = window.getFake))
    await click('Ajustar leitura')
    await p.getByRole('radio', { name: 'Só tópicos' }).first().tap()
    await click('Espelho')
    await snap(p, 'tmp/tele')
    await click('Espelho')
    await p.getByRole('radio', { name: 'Só a fala' }).first().tap()
    await click('Ajustar leitura')
    await click('Gravar')
    await p.waitForSelector('.live')
    await wait(700)
    await click('Editar texto')
    await p.getByLabel('Editar fala').first().fill('Texto ajustado na hora. Tudo certo.')
    await click('Editar texto')
    await click('Finalizar')
    await p.getByLabel('Início', { exact: true }).press('ArrowRight')
    await p.getByLabel('Fim', { exact: true }).press('ArrowLeft')
    await click('Regravar seleção')
    await p.waitForSelector('.live')
    await wait(1250)
    await click('Finalizar')
    await click('Salvar tomada')
    await p.waitForSelector('.review .wave')
    await p.locator('.review input[type=file]').setInputFiles({
      name: 'tempos.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify([
          { w: 'Primeira.', ini: 0.1, fim: 0.3 },
          { w: 'Segunda.', ini: 0.55, fim: 0.9 },
        ]),
      ),
    })
    await p.getByText('Tempos importados').waitFor()
    await p.locator('.sentences button').nth(1).tap()
    await click('Pausar áudio')
    await click('Tratamento')
    await click('Às cegas')
    await click('B')
    await click('Usar como padrão')
    await click('Montagem')
    await click('Inserir som')
    await click('Sino de vidro')
    await p.getByLabel('Volume do som').press('ArrowLeft')
    await click('Trocar')
    await click('Passagem suave')
    await click('Ouvir áudio')
    await wait(250)
    await click('Pausar áudio')
    await click('Retirar')
    await click('Inserir som')
    await click('Piano ao entardecer')
    await click('Aprovar')
    await p.locator('.layer [data-status=Aprovado]').waitFor()
    await p.getByLabel('Volume da voz').press('ArrowLeft')
    await p.locator('.layer [data-status=Revisar]').waitFor()
    await route('library')
    await p.locator('.pane.on button.item').first().tap()
    await p.waitForSelector('.wave')
    await click('Pausar áudio')
    await p.getByLabel('Editar som').first().tap()
    await p.getByLabel('Origem').fill('Estúdio')
    await click('Salvar som')
    await p.getByLabel('Remover som').first().tap()
    await route('trash')
    await click('Restaurar')
    await route('scripts')
    await p.locator('.pane.on .project-row .icon').first().tap()
    await click('Arquivar')
    await route('archive')
    await p.locator('.pane.on .project-row .icon').first().tap()
    await click('Restaurar')
    await route('scripts')
    await p.locator('.pane.on .project-row .icon').first().tap()
    await p
      .locator('dialog input[type=file]')
      .setInputFiles({
        name: 'agente.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('## 1 · Revisão de teste\n### Nova abertura\n\nNova fala.'),
      })
    await p.getByText(/Agente · arquivo/).waitFor()
    await click('Restaurar esta versão')
    await p.getByText('Revisão de teste', { exact: true }).waitFor()
    await p.evaluate(() => {
      window.showDirectoryPicker = () => navigator.storage.getDirectory()
    })
    await route('links')
    await click('Copiar para uma pasta')
    await p.getByText(/Cópia verificada/).waitFor()
    const check = await p.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      for await (const d of root.values())
        if (d.kind === 'directory' && d.name.startsWith('estudio-')) {
          const file = async (dir, n) => await (await dir.getFileHandle(n)).getFile()
          const data = JSON.parse(await (await file(d, 'catalogo.json')).text())
          const p = data.projects.find((p) => p.title === 'Revisão de teste'),
            folder = await d.getDirectoryHandle(p.id)
          const md = await (await file(folder, 'roteiro.md')).text()
          const t = p.takes[0],
            wav = await file(folder, t.id + '.wav')
          return (
            md.includes(p.title) && wav.size === t.bytes + 44 && t.duration > 1 && t.decisions.length === 1
          )
        }
    })
    assert.ok(check)
    await p.context().setOffline(true)
    await p
      .getByText(/Sem internet/)
      .first()
      .waitFor()
    console.log(
      'Permissões, leitor, regravação, tratamento, mixagem, biblioteca, versão do agente, exportação e offline OK',
    )
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-900))
    throw e
  } finally {
    await p.context().close()
  }
})
