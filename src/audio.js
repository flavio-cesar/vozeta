import { read, db } from './store'
import { fetchAudio } from './sync'
let ac
export function context() {
  if (!ac) ac = new AudioContext()
  if (ac.state === 'suspended') ac.resume()
  return ac
}
export function wav({ pcm, rate }, start = 0, end = Infinity) {
  const samples = pcm.subarray(Math.round(rate * start), Math.round(rate * end))
  const header = new ArrayBuffer(44),
    v = new DataView(header)
  function str(offset, s) {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i))
  }
  const n = samples.byteLength
  str(0, 'RIFF')
  v.setUint32(4, n + 36, true)
  str(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, n, true)
  return new Blob([header, samples], { type: 'audio/wav' })
}
export async function decode(blob) {
  const b = await context().decodeAudioData(await blob.arrayBuffer())
  const pcm = new Int16Array(b.length)
  for (let c = 0; c < b.numberOfChannels; c++) {
    const s = b.getChannelData(c)
    for (let i = 0; i < s.length; i++) pcm[i] += (s[i] * 32766) / b.numberOfChannels
  }
  return { pcm, rate: b.sampleRate }
}
function synth(id, duration) {
  const rate = 24000,
    pcm = new Int16Array(rate * duration),
    sin = Math.sin
  let seed = 12
  for (let i = 0; i < pcm.length; i++) {
    const x = i / rate,
      step = id === 'motivo' ? 0.5 : id === 'orbita' ? 1 : id === 'sino' ? 2 : 0.28
    const t = x % step,
      k = Math.floor(x / step),
      hz = [220, 329.63, 440, 523.25, 293.66, 392, 493.88, 329.63][k % 8]
    const f = 2 * Math.PI * (id === 'sino' ? 880 : typeof id === 'number' ? hz * 0.5 : hz) * t
    let y =
      (sin(f) + 0.29 * sin(f * 2.01) + 0.18 * sin(f * 3.012)) *
      0.32 *
      Math.exp(-t * 3) *
      Math.min(1, t * 60, (step - t) * 50)
    if (id === 'sopro')
      y =
        ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) *
        Math.sin((Math.PI * x) / duration) ** 3 *
        0.3
    pcm[i] = y * 32767
  }
  return { rate, pcm }
}
// O arquivo como foi gravado ou importado, daqui ou do computador
export const original = async (t) => (await read(t.id)) || fetchAudio(t)
export async function source(t) {
  if (t.demo) return synth(t.demo, t.duration)
  const data = await original(t)
  return data instanceof Blob ? decode(data) : data
}
export function processVoice({ pcm, rate }, preset) {
  if (preset === 'Original') return { pcm, rate }
  const out = new Float32Array(pcm.length)
  let a = 0,
    b = 0,
    low = 0,
    peak = 1
  for (let i = 0; i < pcm.length; i++) {
    let s = pcm[i]
    low += 0.18 * (s - low)
    const y = preset === 'Presença' ? s + 0.85 * (s - low) : 0.7 * low + 0.3 * s
    out[i] = y
    peak = Math.max(peak, Math.abs(y))
    a += s * s
    b += y * y
  }
  const scale = Math.min(Math.sqrt(a / (b || 1)), 32767 / peak)
  return { pcm: Int16Array.from(out, (x) => x * scale), rate }
}
export async function mix(t, raw) {
  const { pcm, rate } = processVoice(raw, t.voice)
  const out = Float32Array.from(pcm, (s) => (s * t.gain) / 100)
  for (const clip of t.clips) {
    const asset = db.assets.find((a) => a.id === clip.asset)
    if (!asset) continue
    const src = await source(asset),
      pos = Math.round(clip.at * rate)
    for (let j = 0; j < (src.pcm.length * rate) / src.rate && pos + j < out.length; j++)
      out[pos + j] += (src.pcm[Math.floor((j * src.rate) / rate)] * clip.gain) / 100
  }
  return { pcm: Int16Array.from(out, (x) => Math.round(Math.min(32767, Math.max(-32767, x)))), rate }
}
export function playAt(audio, at, end, done) {
  const ctx = context(),
    buf = ctx.createBuffer(1, audio.pcm.length, audio.rate)
  const out = buf.getChannelData(0)
  for (let i = 0; i < out.length; i++) out[i] = audio.pcm[i] / 32768
  const node = ctx.createBufferSource()
  node.buffer = buf
  node.connect(ctx.destination)
  const now = ctx.currentTime
  node.onended = done
  node.start(0, at, Math.max(0.001, end - at))
  return {
    time: () => ctx.currentTime - now + at,
    stop: () => {
      node.onended = null
      node.stop()
      node.disconnect()
    },
  }
}
export function peaks({ pcm }, count) {
  const bars = [],
    len = pcm.length / count
  for (let j = 0; j < count; j++) {
    let max = 0
    for (let i = Math.floor(j * len); i < (j + 1) * len; i += Math.max(1, Math.floor(len / 300)))
      max = Math.max(max, Math.abs(pcm[i] || 0))
    bars.push(max)
  }
  const top = Math.max(1, ...bars)
  return bars.map((x) => Math.max(3, (x / top) * 97))
}
