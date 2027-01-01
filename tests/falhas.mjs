import { run, url } from './chrome.mjs'
import assert from 'node:assert/strict'
await run(async (tab) => {
  const p = await tab()
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  try {
    const second = await p.context().newPage()
    try {
      await second.goto(url + '/')
      await second.getByText(/evitar conflito/).waitFor({ timeout: 4000 })
    } finally {
      await second.close()
    }
    await click('Ler e gravar')
    await p.waitForSelector('.reader')
    await p.evaluate(() => {
      const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (settings) => {
        const stream = await get(settings)
        window.testInput = stream.getAudioTracks()[0]
        return stream
      }
    })
    await click('Gravar')
    await p.waitForSelector('.live')
    await p.waitForTimeout(850)
    await p.evaluate(() => window.testInput.dispatchEvent(new Event('ended')))
    await p.getByText(/Gravação interrompida/).waitFor()
    await p.waitForSelector('.preview')
    await click('Descartar')
    await p.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      let blocks = 0
      IDBObjectStore.prototype.put = function (data, key) {
        if (data instanceof Int16Array && ++blocks >= 4)
          throw new DOMException('Cota de teste', 'QuotaExceededError')
        return put.call(this, data, key)
      }
    })
    await click('Gravar')
    await p.getByText(/Falha ao salvar/).waitFor()
    await p.waitForSelector('.preview')
    const length = +(await p.getByLabel('Fim', { exact: true }).getAttribute('max'))
    assert.equal(length, 0.75)
    await click('Ouvir áudio')
    await p.getByRole('button', { name: 'Pausar áudio' }).waitFor()
    console.log(
      'Segunda aba, desconexão de entrada e erro de cota simulados. Recuperados 3 blocos após o erro.',
    )
  } finally {
    await p.context().close()
  }
})
