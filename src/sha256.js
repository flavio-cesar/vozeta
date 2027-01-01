// SHA-256 aos poucos: o navegador só sabe fazer de uma vez, e isso pediria o áudio inteiro de novo na memória.
const K = new Uint32Array(64), START = new Uint32Array(8)
for (let n = 2, i = 0; i < 64; n++) {
  let prime = true
  for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false
  if (!prime) continue
  const part = (x) => ((x - Math.floor(x)) * 2 ** 32) | 0
  if (i < 8) START[i] = part(Math.sqrt(n))
  K[i++] = part(Math.cbrt(n))
}
const w = new Uint32Array(64)
function blocks(h, v, end) {
  for (let at = 0; at < end; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(at + i * 4)
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2]
      w[i] =
        w[i - 16] + w[i - 7] +
        (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) +
        (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))
    }
    let [a, b, c, d, e, f, g, k] = h
    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const t1 = (k + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k
  }
}
export async function sha256(blob, step = 1 << 20) {
  const h = START.slice()
  for (let at = 0; ; at += step) {
    let b = new Uint8Array(await blob.slice(at, at + step).arrayBuffer())
    const last = at + step >= blob.size
    if (last) {
      const full = new Uint8Array(Math.ceil((b.length + 9) / 64) * 64)
      full.set(b)
      full[b.length] = 128
      const v = new DataView(full.buffer)
      v.setUint32(full.length - 8, Math.floor(blob.size / 2 ** 29))
      v.setUint32(full.length - 4, (blob.size * 8) >>> 0)
      b = full
    }
    blocks(h, new DataView(b.buffer), b.length)
    if (last) return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('')
  }
}
