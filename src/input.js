// Entrada do microfone, sem tratamento, em blocos Int16 de 250 ms.
//
// O caminho principal lê a faixa direto (MediaStreamTrackProcessor). Pelo AudioContext quem marca o tempo é a
// saída de som: os dois relógios descasam e somem 20 ms de voz. Foi medido em gravação real, sempre no segundo 30.
// O AudioWorklet fica só para navegador que não tem o caminho direto.
import { app, openNativeMic } from './native'
import { lossWatch } from './perda'
const KEY = 'mic'
export const chosenMic = () => localStorage.getItem(KEY) || ''
export const chooseMic = (id) => localStorage.setItem(KEY, id)
export async function listMics() {
  if (app) return JSON.parse(app.microfones())
  const all = await navigator.mediaDevices.enumerateDevices()
  return all
    .filter((d) => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId) && d.label)
    .map((d) => ({ id: d.deviceId, name: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') }))
}
const raw = (id) => ({
  audio: {
    deviceId: id ? { exact: id } : undefined,
    channelCount: 1,
    sampleRate: { ideal: 48000 },
    noiseSuppression: false,
    autoGainControl: false,
    echoCancellation: false,
  },
})
async function openStream() {
  try {
    return await navigator.mediaDevices.getUserMedia(raw(chosenMic()))
  } catch (e) {
    // o microfone escolhido saiu da tomada: usa o padrão em vez de travar
    if (e.name !== 'OverconstrainedError' || !chosenMic()) throw e
    return navigator.mediaDevices.getUserMedia(raw())
  }
}

export async function openInput({ onBlock, onLost, onClip, onBroken }) {
  if (app) return openNative({ onBlock, onLost, onClip, onBroken })
  const stream = await openStream()
  const track = stream.getAudioTracks()[0]
  const input = { rate: 0, label: track.label, active: false }
  let block, used, flat, last, watch
  const reset = () => {
    flat = 1
    last = 0
    watch.reset()
  }
  const flush = () => {
    if (used) onBlock(block.slice(0, used))
    used = 0
  }
  const prepare = (rate) => {
    input.rate = rate
    block = new Int16Array(Math.floor(rate / 4))
    used = 0
    watch = lossWatch(rate, onLost)
    reset()
  }
  function push(samples) {
    let clipped = false
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i]
      // microfone USB costuma saturar antes do zero: o topo achatado é que mostra o estouro
      flat = Math.abs(x) > 0.4 && Math.abs(x - last) < 1e-4 ? flat + 1 : 1
      if (flat >= 3) clipped = true
      last = x
      block[used++] = Math.max(-1, Math.min(1, x)) * 32767
      if (used === block.length) flush()
    }
    if (clipped) onClip()
  }
  track.onended = onBroken
  track.onmute = onBroken
  const release = () => {
    track.onended = track.onmute = null
    track.stop()
  }
  input.pause = () => {
    input.active = false
    watch.end()
    flush()
  }
  input.resume = () => {
    reset()
    input.active = true
  }

  if (window.MediaStreamTrackProcessor) {
    const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 2000 }).readable.getReader()
    const take = (data) => {
      const samples = new Float32Array(data.numberOfFrames)
      data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' })
      const at = data.timestamp
      data.close()
      if (!input.active) return
      push(samples)
      watch.frame(at, samples.length)
    }
    const first = await reader.read()
    if (first.done) {
      release()
      throw Error('O microfone não enviou som. Tente de novo.')
    }
    prepare(first.value.sampleRate)
    first.value.close()
    const reading = (async () => {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        take(value)
      }
    })().catch(onBroken)
    input.stop = async () => {
      if (input.active) await new Promise((r) => setTimeout(r, 120)) // o fim da última palavra ainda está chegando
      release()
      await Promise.race([reading, new Promise((r) => setTimeout(r, 900))])
      watch.end()
      flush()
    }
    return input
  }

  const ctx = new AudioContext()
  await ctx.resume()
  await ctx.audioWorklet.addModule('/pcm.js')
  prepare(ctx.sampleRate)
  const node = new AudioWorkletNode(ctx, 'pcm-input')
  node.port.onmessage = ({ data }) => input.active && push(data)
  const mute = ctx.createGain()
  mute.gain.value = 0
  ctx.createMediaStreamSource(stream).connect(node).connect(mute).connect(ctx.destination)
  ctx.onstatechange = () => ctx.state !== 'running' && onBroken()
  input.stop = async () => {
    if (input.active) await new Promise((r) => setTimeout(r, 120))
    ctx.onstatechange = null
    release()
    flush()
    await ctx.close()
  }
  return input
}

// No celular quem grava é o Android, com espera própria: a tela pode engasgar ou apagar sem perder som.
async function openNative({ onBlock, onLost, onClip, onBroken }) {
  const input = { active: false }
  let block,
    used = 0,
    flat = 1,
    last = 0
  const flush = () => {
    if (used) onBlock(block.slice(0, used))
    used = 0
  }
  const mic = await openNativeMic(chosenMic(), {
    onLost: (ms) => input.active && onLost(ms),
    onEnd: onBroken,
    onSamples(samples) {
      if (!input.active) return
      let clipped = false
      for (const x of samples) {
        flat = Math.abs(x) > 13000 && Math.abs(x - last) < 4 ? flat + 1 : 1
        if (flat >= 3) clipped = true
        last = x
        block[used++] = x
        if (used === block.length) flush()
      }
      if (clipped) onClip()
    },
  })
  input.rate = mic.rate
  block = new Int16Array(Math.floor(mic.rate / 4))
  input.pause = () => {
    input.active = false
    flush()
  }
  input.resume = () => (input.active = true)
  input.stop = async () => {
    if (input.active) await new Promise((r) => setTimeout(r, 200))
    await mic.stop()
    flush()
  }
  return input
}
