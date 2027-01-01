// Movimento da interface. Molas em forma fechada viram curva `linear()`, e só transform e opacity se mexem:
// quem anima é o compositor, então a tela continua lisa mesmo com a página ocupada.
export function spring({ stiffness = 380, damping = 36 } = {}) {
  const w = Math.sqrt(stiffness), z = damping / (2 * w)
  const at = (t) => {
    if (z < 1) {
      const d = w * Math.sqrt(1 - z * z)
      return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t))
    }
    return 1 - Math.exp(-w * t) * (1 + w * t)
  }
  let end = 0.1
  while (end < 1.2 && [0, 0.03, 0.06].some((x) => Math.abs(1 - at(end + x)) > 0.002)) end += 0.01
  const steps = 32, points = Array.from({ length: steps + 1 }, (_, i) => +(i === steps ? 1 : at((end * i) / steps)).toFixed(4))
  const smooth = CSS.supports('transition-timing-function', 'linear(0, 1)')
  return { duration: Math.round(end * 1000), easing: smooth ? `linear(${points})` : 'cubic-bezier(.2,.85,.25,1)' }
}
export const slide = spring({ stiffness: 420, damping: 41 }) // telas e folhas: chega e para, sem quicar
export const snap = spring({ stiffness: 560, damping: 34 }) // detalhe pequeno: um fio de vida
const quick = { duration: 110, easing: 'ease-out' }

export function play(el, frames, timing = slide) {
  el.getAnimations().forEach((a) => a.cancel())
  const a = el.animate(frames, { ...timing, fill: 'both' })
  return a.finished.then(() => a.cancel(), () => {})
}
// Dois quadros: a tela nova termina de montar e pintar antes de começar a andar.
const painted = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
const away = { right: 'translate3d(100%,0,0)', up: 'translate3d(0,100%,0)' }

// Abas trocam no lugar; detalhe entra pela direita; o leitor sobe. Só uma camada anda, a de baixo fica parada.
export async function enter(el, move) {
  if (move === 'none') return
  if (move === 'fade') return play(el, { opacity: [0, 1] }, quick)
  el.style.transform = away[move]
  el.style.willChange = 'transform'
  await painted()
  el.style.transform = ''
  await play(el, { transform: [away[move], 'none'] })
  el.style.willChange = ''
}
export async function leave(el, move) {
  if (move === 'hold') return new Promise((r) => setTimeout(r, slide.duration + 60))
  if (move === 'none') return
  el.style.pointerEvents = 'none'
  el.style.willChange = 'transform'
  await play(el, { transform: ['none', away[move]] }, { ...slide, duration: slide.duration * 0.85 })
  el.style.visibility = 'hidden'
}
document.documentElement.style.setProperty('--spring', `${snap.duration}ms ${snap.easing}`)
