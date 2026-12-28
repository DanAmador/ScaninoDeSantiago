// Numbers only: broken waters never break a place, the shores of the scans fit into the map, the waves are sound.   node tests/water.mjs
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site')
const esbuild = createRequire(createRequire(site + '/package.json').resolve('vite'))('esbuild')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'water-')), out = path.join(tmp, 't.mjs')
await esbuild.build({ stdin: { contents: `export { sound, lookOf } from './src/world/water/settings'; export { fieldOf, shape } from './src/world/water/field'; export { wind } from './src/world/water/wind'; export { rebase, placed } from './src/world/water/rebase'`, resolveDir: site, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', define: { __STUDIO__: 'false', 'import.meta.env.BASE_URL': '"/"', 'import.meta.env': '{}' }, banner: { js: "globalThis.document ??= { baseURI: 'http://x/' }; globalThis.matchMedia ??= () => ({ matches: false }); globalThis.location ??= { hash: '', search: '', href: 'http://x/' };" }, outfile: out, logLevel: 'error' })
const { sound, lookOf, fieldOf, shape, wind, rebase, placed } = await import(pathToFileURL(out))
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const box = [[0, 0], [10, 0], [10, 10], [0, 10]], w = { kind: 'basin', outline: box, level: 1 }

for (const [what, part, left] of [['nothing', undefined, 0], ['text', 'x', 0], ['null', [null], 0], ['level as text', [{ ...w, level: '1' }], 0], ['an empty corner', [{ ...w, outline: [[], [1, 1], [2, 2]] }], 0], ['holes: [null]', [{ ...w, holes: [null] }], 1], ['holes: 5', [{ ...w, holes: 5 }], 1], ['open: 3', [{ ...w, open: 3 }], 1], ['spouts: [null]', [{ ...w, spouts: [null, [1, 2]] }], 1], ['zones: [null]', [{ ...w, zones: [null, { is: 'sand' }] }], 1], ['unknown kind', [{ ...w, kind: 'lava' }], 1], ['one good, one broken', [w, { outline: 3 }], 1]]) {
  let n, e = ''
  try { const l = sound(part); n = l.length; if (n) { fieldOf(l, 16); lookOf(l[0]); shape(new Uint8Array(256).fill(128), { x: 0, z: 0, size: 128, n: 16 }, [{ x: 50, z: 50, w: l[0] }]) } } catch (x) { e = String(x) }
  ok(what, n === left && !e, e)
}
const same = [w]; ok('the same list is worked out once', sound(same) === sound(same))

const data = path.join(site, 'public/data'), file = JSON.parse(fs.readFileSync(path.join(data, 'water.json'))), squares = JSON.parse(fs.readFileSync(path.join(data, 'coast.json'))).squares
const seas = Object.entries(file.places).flatMap(([id, l]) => sound(l).filter((q) => q.kind === 'sea').map((q) => ({ id, x: file.at[id]?.[0], z: file.at[id]?.[1], w: q })))
ok('every sea knows where it is', seas.every((s) => Number.isFinite(s.x) && Number.isFinite(s.z)), String(seas.length))
for (const s of seas) {
  const c = squares.find((q) => Math.abs(s.x - q.x - q.size / 2) < q.size * 0.4 && Math.abs(s.z - q.z - q.size / 2) < q.size * 0.4)
  if (!c) { ok(s.id + ' has a square', false); continue }
  const raw = new Uint8Array(zlib.inflateRawSync(fs.readFileSync(path.join(data, 'coast', c.name + '.bin')))), t0 = performance.now(), both = shape(raw, c, seas), ms = performance.now() - t0
  const f = fieldOf([s.w], 8), cell = c.size / c.n; let [n, off, jump] = [0, 0, 0]
  const m = (k) => { const v = (both[k * 2] - 128) / 127; return Math.sign(v) * v * v * 400 }
  for (let j = 1; j < c.n - 1; j++) for (let i = 1; i < c.n - 1; i++) {
    const px = c.x + (i + 0.5) * cell - s.x, pz = c.z + (j + 0.5) * cell - s.z, [d, show] = f.at(px, pz)
    // Well inside the outline, away from its open sides, map and scan have to agree on what is water.
    if (show > 0.99 && d > 6) { n++; if (m(j * c.n + i) <= 0) off++ }
    if (Math.hypot(px, pz) < 500) jump = Math.max(jump, Math.abs(m(j * c.n + i) - m(j * c.n + i + 1)))
  }
  ok(s.id + ' is water on the map as well', n > 50 && !off, `${off} of ${n} cells differ, largest step ${jump.toFixed(0)} m, ${ms.toFixed(0)} ms`)
}
// A new training has another transform.offset: level, shore and place on the map must stay the same thing in the world.
for (const s of seas) {
  const was = file.frames[s.id], now = was.map((v, i) => v + [12.3, -7.1, 60.4][i]), a = file.places[s.id], b = rebase(a, was, now), at = placed(file.at[s.id], was, now)
  const far = Math.max(...a[0].outline.map((p, i) => Math.hypot(s.x + p[0] - at[0] - b[0].outline[i][0], s.z + p[1] - at[1] - b[0].outline[i][1])))
  ok(s.id + ' lies the same for another splat', far < 0.02 && Math.abs(a[0].level - was[1] - b[0].level + now[1]) < 0.011 && rebase(a, was, was) === a && rebase(a, was, now) === b, `${(was[1] - a[0].level).toFixed(1)} m above the sea`)
}
for (const [id, right] of [['drone-0092', 162.5], ['drone-0095', 77.8], ['drone-0097', 59], ['drone-0098', 39.5]]) ok(id + ' stands as high as was measured', Math.abs(file.frames[id][1] - file.places[id][0].level - right) < 0.11)
{
  const l = wind(128, (v) => Math.round(v * 1e3) & 65535)
  ok('waves: all sizes down to one dot', l.length === 8 && l[7].width === 1)
}
fs.rmSync(out); fs.rmdirSync(tmp)
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
