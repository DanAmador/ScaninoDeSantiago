import { wind } from './wind'

const f = new Float32Array(1)
const u = new Uint32Array(f.buffer)
/** To half precision; what is too small becomes 0. */
const half = (v: number) => {
  f[0] = v
  const e = ((u[0] >> 23) & 255) - 112
  return ((u[0] >> 16) & 0x8000) | (e <= 0 ? 0 : e > 30 ? 0x7bff : (e << 10) | ((u[0] >> 13) & 1023))
}
/** A third of a second of sums, away from the page. */
self.onmessage = ({ data }: MessageEvent<number>) => {
  const levels = wind(data, half)
  self.postMessage(levels, { transfer: levels.map((l) => l.data.buffer) })
}
