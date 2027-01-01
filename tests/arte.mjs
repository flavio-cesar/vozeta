// Ilustrações originais do acervo de demonstração. Coordenadas em unidades de impressão.
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage()
  for (let i = 0; i < 7; i++) {
    const url = await page.evaluate(art, i)
    writeFileSync('public/capa' + i + '.webp', Buffer.from(url.split(',')[1], 'base64'))
  }
} finally {
  await browser.close()
}
function art(i) {
  const cv = document.createElement('canvas'),
    c = cv.getContext('2d'),
    wide = i === 0,
    W = wide ? 2000 : 500,
    H = 500
  cv.width = W
  cv.height = H
  let seed = 13 + i * 4
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const fill = (x) => (c.fillStyle = x)
  const box = (x, y, w, h) => c.fillRect(x, y, w, h)
  const disk = (x, y, a) => {
    c.beginPath()
    c.arc(x, y, a, 0, 7)
    c.fill()
  }
  const poly = (pts) => {
    c.beginPath()
    for (let [x, y] of pts) c.lineTo(x, y)
    c.closePath()
    c.fill()
  }
  const palettes = [
    [
      '#b94842',
      '#ff9162',
      '#ffcc84',
      '#fff3bf',
      '#e47549',
      '#b44736',
      '#7a3033',
      '#452331',
      '#231c28',
      '#131923',
    ],
    [
      '#392f61',
      '#af6390',
      '#ffb285',
      '#ffe3cd',
      '#cd7181',
      '#914876',
      '#543666',
      '#392b58',
      '#22223b',
      '#151729',
    ],
    [
      '#0f565f',
      '#58bbb2',
      '#c4e2c7',
      '#ffe5a7',
      '#8ebdae',
      '#4a9e98',
      '#28717b',
      '#134959',
      '#143346',
      '#09232f',
    ],
    [
      '#262449',
      '#48599c',
      '#fab8ae',
      '#fff1dc',
      '#bc7e9c',
      '#7b6292',
      '#47437d',
      '#272b57',
      '#231e3c',
      '#12162a',
    ],
    [
      '#c35c34',
      '#ffa544',
      '#ffdfa1',
      '#fffcc9',
      '#ed9544',
      '#c36236',
      '#a14429',
      '#75291d',
      '#502421',
      '#271721',
    ],
    [
      '#273e47',
      '#b5bd91',
      '#f9d996',
      '#fff0c3',
      '#b6b075',
      '#82925f',
      '#536e54',
      '#335247',
      '#203a38',
      '#192c30',
    ],
    [
      '#a33351',
      '#fa6e55',
      '#febf80',
      '#fff4ca',
      '#de7761',
      '#b64846',
      '#782e3d',
      '#442339',
      '#272037',
      '#191828',
    ],
  ][i]
  let p = palettes,
    g = c.createLinearGradient(0, 0, 0, 330)
  g.addColorStop(0, p[0])
  g.addColorStop(0.56, p[1])
  g.addColorStop(1, p[2])
  fill(g)
  box(0, 0, W, H)
  const sx = wide ? 1490 : 310,
    sy = wide ? 190 : 180
  let glow = c.createRadialGradient(sx, sy, 65, sx, sy, wide ? 540 : 290)
  glow.addColorStop(0, p[2] + 'ae')
  glow.addColorStop(1, p[1] + '00')
  fill(glow)
  box(0, 0, W, H)
  fill(p[3])
  disk(sx, sy, wide ? 103 : 98)
  for (let j = 0; j < W / 15; j++) {
    let x = r() * W,
      y = r() * 230,
      w = 10 + r() ** 3 * 160
    c.globalAlpha = 0.07 + r() * 0.16
    fill(p[3])
    for (let k = 0; k < 6; k++) {
      let q = x + r() * w,
        a = r() * 6
      poly([
        [q - w * 0.7, y + a],
        [q, y + a - r() * 4],
        [q + w * 0.55, y + a],
      ])
    }
  }
  c.globalAlpha = 1
  function pine(x, y, h) {
    box(x - h * 0.013, y - h, h * 0.026, h + 3)
    for (let k = 0; k < 17; k++) {
      let t = k / 19,
        a = y - h + h * t,
        w = (0.03 + t * 0.17) * h
      poly([
        [x, a - h * 0.09],
        [x - w * r(), a + h * 0.11],
        [x, a + h * 0.08],
        [x + w * r(), a + h * 0.125],
      ])
    }
  }
  for (let l = 0; l < 6; l++) {
    fill(p[l + 4])
    let phase = r() * 10,
      walk = 0
    for (let x = 0; x < W; x++) {
      let d = x - sx
      let y = wide
        ? 257 +
          l * 42 -
          Math.abs(d) * (0.18 + 0.027 * l) +
          Math.sin(x / 105 + phase) * 35 +
          Math.sin(x / 47 + phase) * 10
        : 240 + l * 43 + Math.sin(x / 90 + phase) * 52
      walk = walk * 0.966 + (r() - 0.5) * 4
      y += walk + Math.sin(x / 17 + phase) * 3
      if (i === 2) y = 265 + 40 * l + Math.sin(x / 70 + phase) * 20
      box(x, Math.floor(y), 1, H - y + 2)
      if ([1, 3].includes(i) && r() < 0.055) {
        let w = 10 + r() * 46,
          h = 30 + r() ** 2 * 165
        box(x, y - h, w, h + 10)
        box(x + w * 0.5, y - h - 14, 2, 18)
        for (let k = 5; k < w - 4; k += 7)
          for (let j = 7; j < h; j += 10)
            if (r() < 0.32) {
              fill(p[3])
              box(x + k, y - h + j, 3, 4)
              fill(p[l + 4])
            }
      } else if (![2, 4].includes(i) && l >= 2 && r() < 0.21)
        pine(x, y + 4, (l - 1) * (4 + r() ** 3 * (wide ? 14 : 23)))
    }
  }
  if (wide) {
    fill(p[9])
    // Vigia de madeira sobre a crista
    function tower(x, y) {
      c.save()
      c.translate(x, y)
      for (let m of [-1, 1]) {
        poly([
          [m * 23, 0],
          [m * 28, 0],
          [m * 43, 167],
          [m * 36, 167],
        ])
        poly([
          [m * 24, 4],
          [m * 27, 8],
          [-m * 31, 76],
          [-m * 31, 70],
        ])
        poly([
          [m * 32, 74],
          [m * 32, 81],
          [-m * 36, 155],
          [-m * 37, 148],
        ])
      }
      box(-50, 0, 100, 7)
      box(-31, -39, 62, 40)
      poly([
        [-43, -38],
        [0, -62],
        [42, -38],
      ])
      fill('#ffbf68')
      for (let j = 0; j < 5; j++) box(-27 + j * 11, -35, 8, 17)
      fill(p[9])
      box(-51, -15, 102, 3)
      for (let m = -50; m <= 50; m += 10) box(m, -15, 2, 18)
      box(13, -92, 2.5, 48)
      box(9, -86, 10, 1)
      box(-20, -61, 6, 15)
      c.restore()
    }
    tower(1730, 245)
    for (let x = 1580; x < W; x++) {
      let y = 420 - 130 * Math.sin((x - 1580) / 340) + Math.sin(x / 25) * 6
      box(x, y, 1, 500 - y)
      if (x > 1800 && r() < 0.08) pine(x, y + 8, (x - 1760) * (0.25 + r() * 0.56))
    }
  }
  fill(p[8])
  for (let j = 0; j < (wide ? 9 : 3); j++) {
    const x = sx - 140 - r() * 225,
      y = 60 + r() * 95,
      a = 5 + r() * 11
    poly([
      [x - a, y - 4],
      [x - 2, y],
      [x + a * 0.5, y - 7],
      [x + 2, y - 1],
      [x, y + 3],
    ])
  }
  let pixels = c.getImageData(0, 0, W, H),
    data = pixels.data
  for (let j = 0; j < data.length; j += 4) {
    let n = (r() + r() - 1) * 32
    for (let k = 0; k < 3; k++) data[j + k] += n
  }
  c.putImageData(pixels, 0, 0)
  return cv.toDataURL('image/webp', 0.91)
}
