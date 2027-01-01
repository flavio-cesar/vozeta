import { run, snap } from './chrome.mjs'
await run(async (tab) => {
  const p = await tab()
  for (const w of [1366, 390, 768, 1920]) {
    await p.setViewportSize({ width: w, height: w === 390 ? 844 : w === 1920 ? 1080 : 900 })
    await snap(p, 'tmp/h' + w)
  }
})
