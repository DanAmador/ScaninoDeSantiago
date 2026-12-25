// Takes the points out of a copy of a drone scan that the site never draws: outside the ground it covers, beyond the circle that is
// shown, or too large. Without this the thinning in pipeline/compress.py spends most of its points out there.
//   node scripts/shown.mjs <scan.spz> <job.json> <copy.spz> [the whole scan, if the first is a cleaned copy]
// job: { place: its entry in journey.json, water: water.json }. Decides with the files of the site itself (src/world/shown.ts).
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { without } from '../src/studio/clean/cut.js'
import { survey } from './ground.mjs'

const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const [scan, job, copy, whole = scan] = process.argv.slice(2)
if (!copy || (fs.existsSync(copy) && fs.realpathSync(copy) === fs.realpathSync(scan))) throw new Error('usage: shown.mjs <scan.spz> <job.json> <copy.spz>')
const { place: p, water } = JSON.parse(fs.readFileSync(job, 'utf8'))
const { build } = createRequire(createRequire(site + '/package.json').resolve('vite'))('esbuild')
const js = await build({
  stdin: { contents: `export { trimmed, sunk, drawable } from './world/shown'; export { largest } from './world/setup'; export { turnPatch, turned } from './world/shift'; export { fieldOf } from './world/water/field'; export { sound, moved } from './world/water/settings'; export { rebase } from './world/water/rebase'; export { REACH } from './world/seats'`, resolveDir: site + '/src', loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
  // config.ts asks the browser for its size; nothing here depends on the answer.
  banner: { js: 'globalThis.matchMedia ??= () => ({ matches: false }); globalThis.document ??= { baseURI: "http://x/", createElementNS: () => ({}) }; globalThis.sessionStorage ??= { getItem: () => null };' },
  define: { __STUDIO__: 'false', 'import.meta.env.BASE_URL': '"./"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined' },
})
const tmp = path.join(path.dirname(copy), `shown-${process.pid}.mjs`)
fs.writeFileSync(tmp, js.outputFiles[0].text)
const S = await import(pathToFileURL(path.resolve(tmp)).href).finally(() => fs.unlinkSync(tmp))

// The ground as the site has it is measured in the whole scan, before anything was taken away.
const patch = survey(p, zlib.gunzipSync(fs.readFileSync(whole)))
const { n, cell } = patch.info.patch
const { shift, clean, water: own } = p.scene ?? {}
let mask = new Uint8Array(zlib.inflateRawSync(patch.file))
if (shift?.turn) mask = S.turnPatch(mask, n, shift.turn)
mask = S.trimmed(mask, { n, cell }, { ...clean, reach: clean?.reach ?? S.REACH[p.id] })
const waters = S.moved(S.sound(own ?? S.rebase(water?.places?.[p.id] ?? [], water?.frames?.[p.id], p.transform.offset)), shift)
if (waters.length) mask = S.sunk(mask, { n, cell }, S.fieldOf(waters, 8).at)

const t = S.turned(p.transform, shift)
const { scale = 1, rotation: q = [0, 0, 0, 1], offset = [0, 0, 0] } = t
const b = zlib.gunzipSync(fs.readFileSync(scan))
const count = b.readUInt32LE(8)
const frac = 1 / (1 << b[13])
const scl = 16 + count * 13
const most = S.largest(p.scene)[1] / (clean?.largest ? scale : 1)
// East and south of the place, from the axes of the file.
const [x, y, z, w] = q
const east = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)].map((v) => v * scale)
const south = [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)].map((v) => v * scale)
const cover = (e, s) => {
  // Between the middles of the cells, as the graphics card reads it.
  const [u, v] = [Math.min(n - 1, Math.max(0, e / cell + n / 2 - 0.5)), Math.min(n - 1, Math.max(0, s / cell + n / 2 - 0.5))]
  const [i, j] = [Math.min(n - 2, Math.floor(u)), Math.min(n - 2, Math.floor(v))]
  const at = (a, c) => mask[(c * n + a) * 4 + 3] / 255
  return (at(i, j) * (1 - u + i) + at(i + 1, j) * (u - i)) * (1 - v + j) + (at(i, j + 1) * (1 - u + i) + at(i + 1, j + 1) * (u - i)) * (v - j)
}
const gone = new Uint8Array(count)
let out = 0
for (let i = 0; i < count; i++) {
  const o = 16 + i * 9
  const c = [0, 1, 2].map((k) => (((b[o + k * 3] | (b[o + k * 3 + 1] << 8) | (b[o + k * 3 + 2] << 16)) << 8) >> 8) * frac)
  const big = Math.exp(Math.max(b[scl + i * 3], b[scl + i * 3 + 1], b[scl + i * 3 + 2]) / 16 - 10)
  if (!S.drawable(cover(east[0] * c[0] + east[1] * c[1] + east[2] * c[2] + offset[0], south[0] * c[0] + south[1] * c[1] + south[2] * c[2] + offset[2]), big, most)) out += gone[i] = 1
}
if (count - out < 1000) throw new Error(`only ${count - out} of ${count} points would be left: does the scan stand where it should?`)
fs.writeFileSync(copy, zlib.gzipSync(without(b, gone), { level: 1 }))
console.log(JSON.stringify({ points: count, unseen: out }))
