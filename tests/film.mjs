// The film camera of a path, numbers only: nothing changes without it, the size of the subject changes evenly, and the studio and the
// walk see the same.   node tests/film.mjs
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site'
fs.mkdirSync(here + '/data', { recursive: true })
await createRequire(root + '/package.json')('esbuild').build({ stdin: { contents: "export * from './src/world/five'; export * from './src/world/film'; export { laid } from './src/world/track'; export { lens, mix } from './src/world/way'; export { wayOf } from './src/world/setup'", resolveDir: root, loader: 'ts' }, outfile: here + '/data/film.mjs', bundle: true, format: 'esm', plugins: [{ name: 'no page', setup: (b) => { b.onResolve({ filter: /\/config$/ }, () => ({ path: 'config', namespace: 'x' })); b.onLoad({ filter: /.*/, namespace: 'x' }, () => ({ contents: 'export const timeZoneAt = () => "UTC", PHONE = false, REDUCED_MOTION = false, FIGURE = false' })) } }], nodePaths: [root + '/node_modules'], logLevel: 'error' })
const m = await import(pathToFileURL(here + '/data/film.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(x)) }
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e
const S = Array.from({ length: 201 }, (_, i) => i / 200)
// Low and wide in front of a statue, as filmed.py makes it.
const low = { in: [-9.19, 5.17, 5.09], via: [[-5.425, 2.011, 1.744], [-4.147, 0.605, 0.407], [-5.844, 1.914, -0.323]], out: [-10.62, 5.17, -1.93], look: [0.9, 2.4, -0.62], lens: [42, 61.2, 70.4, 61.2, 42], blur: [0, 0.33, 0.5, 0.33, 0] }
const { lens: _, blur: _b, ...plain } = low
const walked = (p) => { const w = m.wayOf({ path: p }); return m.laid(w.eyes, w.looks ?? w.eyes.map(() => [0, 0, 0]), 1, w.glass) }
ok('a path without a lens says nothing of it', S.every((t) => walked(plain).at(t).lens === undefined))
ok('without a lens the screens have those of before', m.lens(false, 1) === 42 && m.lens(true, 1) === 50 && m.lens(true, 0) === 42 && m.lens(true, 1, 42) === 50)
ok('upright screens open a wide lens as well, but not without end', near(m.lens(true, 1, 72), 82.9, 0.1) && m.lens(true, 1, 90) <= 96)
const far = (q) => Math.hypot(...q.eye.map((v, k) => v - q.look[k])), size = (q) => 1 / (far(q) * Math.tan((q.lens * Math.PI) / 360))
const at = S.map((t) => walked(low).at(t)), sizes = at.map(size)
ok('it opens once and closes once, never past what was asked', at.every((q) => q.lens >= 42 - 1e-9 && q.lens <= 70.4 + 1e-9) && at.slice(1).filter((q, i) => i && Math.sign(q.lens - at[i].lens) !== Math.sign(at[i].lens - at[i - 1].lens)).length <= 1)
const step = sizes.slice(1).map((v, i) => Math.log(v / sizes[i])), back = step.slice(1).filter((v, i) => v * step[i] < 0 && Math.abs(v - step[i]) > 1e-3).length
ok('the subject grows and shrinks once, by little', back <= 1 && Math.max(...sizes) / Math.min(...sizes) < 1.5 && Math.max(...step.map(Math.abs)) < 0.01, [back, Math.max(...sizes) / Math.min(...sizes), Math.max(...step.map(Math.abs))])
const jerk = step.slice(1).map((v, i) => Math.abs(v - step[i]))
ok('and without a jolt', Math.max(...jerk) < 1.5e-3, Math.max(...jerk))
ok('the studio plays the same lens as the walk', [0, 0.3, 0.5, 0.77, 1].every((k) => { const a = walked(low).at(k), b = m.ride(low, k, [0, 0, 0], 1); return near(a.lens, b.lens) && near(a.blur, b.blur) }))
ok('one number counts for the whole way', S.every((t) => near(walked({ ...plain, lens: 58 }).at(t).lens, 58)))
ok('a list too short for its points does not break', walked({ ...plain, lens: [42, 60] }).at(0.9).lens > 42)
const a = { x: 0, z: 0, dist: 9, az: 0, pitch: 0, lift: 0 }
ok('two places without a lens stay without one', !('lens' in m.mix(a, a, 0.4)))
ok('from the walk into a lens and out of it', near(m.mix(a, { ...a, lens: 72, blur: 0.5 }, 1).lens, 72) && near(m.mix(a, { ...a, lens: 72, blur: 0.5 }, 0).lens, 42) && near(m.mix(a, { ...a, lens: 72, blur: 0.5 }, 0).blur, 0))
ok('an old worked-out path takes its lens with it when the owner draws another', (() => { const y = m.yields({ path: low }, { path: { seconds: 9, keys: [{ eye: [0, 1, 9], look: [0, 0, 0] }, { eye: [9, 1, 0], look: [0, 0, 0] }] } }); return !y?.path?.lens })())
const misty = { ...low, fog: [0, 0.2, 0.3, 0.2, 0] }
ok('the fog of a low view is none at both ends and on the walk, and full only at the bottom', [-0.15, 0, 1, 1.15].every((t) => near(walked(misty).at(t).fog, 0)) && near(Math.max(...S.map((t) => walked(misty).at(t).fog)), 0.3, 1e-3) && near(m.mix(a, { ...a, lens: 42, blur: 0, fog: 0 }, 0.5).fog, 0))
ok('a fog said for the scan counts alone, also none', near(m.airOf({ path: misty }), 0.3) && m.airOf({ path: misty, fog: 0 }) === 0 && m.airOf({ path: misty, look: { haze: 0.2 } }) === 0 && m.airOf({ path: low }) === 0)
console.log(bad ? bad + ' BAD' : 'all good'); process.exit(bad ? 1 : 0)
