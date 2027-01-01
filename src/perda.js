// Diz se o computador perdeu som, só pela hora de cada quadro.
//
// Cada quadro traz a hora em que foi captado. Quando some som, a hora anda mais que as amostras e nunca mais volta.
// Quando o computador só engasga, o quadro chega atrasado e logo o atraso some. Por isso há duas etapas: suspeita
// quando o menor atraso de 20 quadros passa o dos 20 anteriores, e só avisa se, um segundo depois, ele não voltou.
const WINDOW = 20,
  GAP = 7000 // microssegundos
export function lossWatch(rate, onLost) {
  let first, count, late, doubt
  const us = (frames) => (frames / rate) * 1e6
  function reset() {
    first = null
    count = 0
    late = []
    doubt = null
  }
  function confirm() {
    const gap = Math.min(...late.slice(-WINDOW).map((x) => x.by)) - doubt.base
    // há quantos segundos foi, para a marca cair no lugar certo da gravação
    onLost(Math.round(gap / 1000), (count - doubt.at) / rate)
    late = late.slice(-WINDOW)
    doubt = null
  }
  reset()
  return {
    reset,
    frame(time, frames) {
      first ??= time
      const by = time - first - us(count)
      late.push({ by, at: count })
      count += frames
      if (late.length > 2 * WINDOW) late.shift()
      if (doubt) {
        if (by - doubt.base < GAP) {
          // voltou: era só atraso
          doubt = null
          late = late.slice(-1)
        } else if (count - doubt.at >= rate) confirm()
        return
      }
      if (late.length < 2 * WINDOW) return
      const base = Math.min(...late.slice(0, WINDOW).map((x) => x.by))
      const now = Math.min(...late.slice(WINDOW).map((x) => x.by))
      if (now - base >= GAP) doubt = { base, at: late[WINDOW].at }
    },
    // A gravação parou antes de dar para saber: na dúvida, avisa
    end() {
      if (doubt) confirm()
      reset()
    },
  }
}
