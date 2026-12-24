import { inflate } from './inflate'

/** Turns the map of ground types into pictures. Twelve million cells: away from the page, which would stand still. */
self.onmessage = async ({ data }: MessageEvent<{ bytes: Uint8Array<ArrayBuffer>; W: number; H: number; look: number[][]; half: boolean }>) => {
  const { W, H, look, half } = data
  const id = await inflate(data.bytes)
  // How much of the 700 m around a town cell is town too: this tells a city from a green village.
  const TOWN = 8
  const r = 5
  const across = new Uint8Array(id.length)
  for (let z = 0, i = 0; z < H; z++)
    for (let x = 0, sum = 0; x < W + r; x++) {
      if (x < W && id[i + x] === TOWN) sum++
      if (x > 2 * r && id[i + x - 2 * r - 1] === TOWN) sum--
      if (x >= r) across[i + x - r] = sum
      if (x === W + r - 1) i += W
    }
  // Garden colour in the open, roofs in the city, in ten steps.
  const town = Array.from({ length: 10 }, (_, k) => {
    const f = Math.min(1, Math.max(0, (k / 9 - 0.3) / 0.45))
    return [0.31 + 0.18 * f, 0.34 + 0.075 * f, 0.205 + 0.155 * f]
  })
  const shades = new Uint8Array([...look, ...town].flatMap((c) => c.map((v) => v * 255)))
  const sums = new Uint8Array(W)
  // Phones get the colours at half the size, which is a quarter of the memory. The types stay as fine as they are.
  const q = half ? 2 : 1
  const w = W / q
  const sum = new Uint16Array(w * (H / q) * 4)
  const kind = id
  for (let z = 0; z < H; z++)
    for (let x = 0, i = z * W; x < W; x++, i++) {
      if (!z) for (let k = 0; k < r; k++) sums[x] += across[k * W + x]
      if (z + r < H) sums[x] += across[i + r * W]
      if (z > r) sums[x] -= across[i - (r + 1) * W]
      const k = id[i] === TOWN ? Math.round((sums[x] * 9) / 121) : 0
      const c = (id[i] === TOWN ? 10 + k : id[i]) * 3
      const o = (((z / q) | 0) * w + ((x / q) | 0)) * 4
      sum[o] += shades[c]
      sum[o + 1] += shades[c + 1]
      sum[o + 2] += shades[c + 2]
      kind[i] = id[i] * 10 + k
    }
  const colour = new Uint8Array(sum.length)
  for (let i = 0; i < sum.length; i++) colour[i] = i % 4 === 3 ? 255 : sum[i] / (q * q)
  postMessage({ colour, kind, w, h: H / q }, { transfer: [colour.buffer, kind.buffer] })
}
