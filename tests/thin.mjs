// A small copy of a trained splat for tests with software drawing: every n-th point, a little larger.
//   node tests/thin.mjs <in.spz> <out.spz> [n, 40]
import fs from 'node:fs'
import zlib from 'node:zlib'
const [from, to, every = 40] = process.argv.slice(2)
const b = zlib.gunzipSync(fs.readFileSync(from))
const n = b.readUInt32LE(8)
const rest = (b.length - 16) / n // bytes for each point, in one block after the other
const parts = [9, 1, 3, 3, ...(b.readUInt32LE(4) >= 3 ? [4] : [3])]
parts.push(rest - parts.reduce((a, c) => a + c, 0))
const keep = Array.from({ length: Math.floor(n / every) }, (_, i) => i * every)
const head = Buffer.from(b.subarray(0, 16)); head.writeUInt32LE(keep.length, 8)
let at = 16
const out = [head]
parts.forEach((w, k) => {
  const o = Buffer.alloc(keep.length * w)
  keep.forEach((i, j) => b.copy(o, j * w, at + i * w, at + (i + 1) * w))
  if (k === 3) for (let i = 0; i < o.length; i++) o[i] = Math.min(255, o[i] + 24)
  out.push(o); at += n * w
})
fs.writeFileSync(to, zlib.gzipSync(Buffer.concat(out)))
console.log(keep.length, 'of', n, 'points, version', b.readUInt32LE(4), 'left over per point', parts.at(-1))
