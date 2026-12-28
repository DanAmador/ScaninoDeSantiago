// Handles without a browser: suggestions, moving a scan, the way in and out against the real walk.   node tests/handles-numbers.mjs [folder of the night, ../night/ready]
import './no-browser.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site', night = process.argv[2] ?? here + '/../../night/ready'
const esbuild = createRequire(root + '/package.json')('esbuild')
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), document: { baseURI: 'http://x/', querySelector: () => null, createElement: () => ({ getContext: () => ({}), style: {}, dataset: {} }) }, location: { hash: '', href: 'http://x/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, removeEventListener() {} })
globalThis.window ??= globalThis; if (!globalThis.navigator) globalThis.navigator = { userAgent: '', platform: '' }
globalThis.XMLHttpRequest = class { open(_, u) { this.u = u } setRequestHeader() {} getResponseHeader() { return 'application/json' } abort() {} send() { const b = fs.readFileSync(root + '/public/data/' + this.u.split('/data/')[1]); this.status = 200; this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); setTimeout(() => this.onload()) } }
const stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^@sparkjsdev/ }, () => ({ path: 'spark', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : any), apply: () => any, construct: () => ({}) }); module.exports = { SplatMesh: class { updateVersion() {} }, dyno: any }', loader: 'js' })); b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })) } }
fs.mkdirSync(here + '/data', { recursive: true })
await esbuild.build({ entryPoints: [here + '/handles-page.ts'], outfile: here + '/data/handles.mjs', bundle: true, format: 'esm', platform: 'browser', nodePaths: [root + '/node_modules'], alias: { site: root }, plugins: [stub], jsx: 'automatic', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', 'import.meta.url': '"http://x/"', __STUDIO__: 'true' }, logLevel: 'error' })
const m = await import(pathToFileURL(here + '/data/handles.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good && x === '' ? '' : JSON.stringify(x)) }
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const { THREE } = m

{ // ---- suggestions: whatever the night left, never an error and never a wrong shape
  for (const x of [undefined, null, {}, [], 'x', { view: null }, { view: { circle: 5, walk: { value: null }, dan: [null] }, align: { proposal: { shift: ['a', 1] } }, details: [] }]) ok('nothing, or nonsense: no suggestions', m.sort(x, [0, 0, 0], 0).tips.length === 0)
  let n = 0, wild = []; const kinds = {}
  const have = (d, f) => { try { return J(`${night}/${d}/${f}`) } catch { return null } }
  for (const f of fs.existsSync(night + '/view') ? fs.readdirSync(night + '/view').filter((f) => f.endsWith('.json')) : []) {
    const { tips } = m.sort({ view: have('view', f), align: have('align', f), details: have('details', f), identify: have('../identify/places', f) }, { offset: [1, 2, 3] }, 0); n++
    for (const t of tips) { kinds[t.key] = (kinds[t.key] ?? 0) + 1; if (!m.all().some((i) => i.key === t.key) && !['circle', 'arrive'].includes(t.key)) wild.push(t.key); const flat = JSON.stringify(t.part ?? {}); if (/null|NaN/.test(flat)) wild.push([f, flat]) }
  }
  ok(`${n} real files are understood`, !wild.length, wild.length ? wild : kinds)
  const v = { overrides: { transform: { offset: [10, 0, 5] } }, closer: { value: { azimuth: 1, pitch: 0.3, distance: 50, focus: [1, 2, 3] } }, circle: { value: { reach: 60 } } }
  const { tips } = m.sort({ view: v }, { offset: [4, 1, 3] }, 0), near = tips.find((t) => t.key === 'closer').part.view, c = tips.find((t) => t.key === 'circle').part.scene.clean
  ok('points are counted from the middle the page has now', JSON.stringify(near.focus) === '[-5,3,1]' && JSON.stringify(c.middle) === '[-6,-2]', [near.focus, c])
}
{ // ---- turning and moving a scan
  const t = { rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.5, 0.2, 0.1)).toArray(), scale: 1.3, offset: [3, 40, -7] }, p = new THREE.Vector3(2, 5, 9)
  const where = (t, p) => p.clone().multiplyScalar(t.scale).applyQuaternion(new THREE.Quaternion(...t.rotation)).add(new THREE.Vector3(...t.offset))
  const a = where(t, p).applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.4), b = where(m.turned(t, { turn: 0.4 }), p)
  ok('a turned scan is the scan, turned round its middle', a.distanceTo(b) < 1e-9, a.distanceTo(b)); ok('nothing chosen: the very same', m.turned(t, { up: 3 }) === t)
  const n = 64, data = new Uint8Array(n * n * 6), h = new DataView(data.buffer), f = (x, z) => 900 * Math.sin(x / 9) + 700 * Math.cos(z / 11)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { data[(j * n + i) * 4 + 3] = 255; h.setInt16((n * n * 2 + j * n + i) * 2, f(i - 31.5, j - 31.5), true) }
  const o = m.turnPatch(data, n, 0.4), g = new DataView(o.buffer); let worst = 0
  for (let j = 16; j < 48; j++) for (let i = 16; i < 48; i++) { const q = new THREE.Vector3(i - 31.5, 0, j - 31.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.4); worst = Math.max(worst, Math.abs(g.getInt16((n * n * 2 + j * n + i) * 2, true) - f(q.x, q.z))) }
  ok('its ground turns the same way', worst < 25, worst + ' cm')
}
{ // ---- the marks
  const s = (come) => ({ come }), q = { from: 300, whole: 40, gone: 200 }
  ok('appears between the marks', m.coming(s(q), -300) === 0 && m.coming(s(q), -40) === 1 && m.coming(s(q), 0) === 1 && Math.abs(m.coming(s(q), -170) - 0.5) < 1e-9 && m.coming(s(q), 200) === 0)
  ok('without marks the walk decides', m.coming(s({ style: 'fade' }), 0) === undefined && m.coming(undefined, 0) === undefined)
}
// ---- the film against the real walk
const log = console.warn; console.warn = () => {}
const base = await m.make(); const ids = base.world.stops.filter((p) => p.splat).map((p) => p.id)
console.warn = log
for (const [id, aspect, name, change] of [[ids[0], 1.75, 'first place'], [ids.at(-1), 1.75, 'last place'], [ids[3], 0.46, 'on a phone'], ...['drone-0084', 'drone-0062'].filter((i) => ids.includes(i)).map((i) => [i, 1.75, 'with own marks and an arrival view', (w) => { const p = w.byId.get(i); p.scene = { ...p.scene, come: { from: 600, whole: 100, gone: 300 }, walk: { azimuth: 1, pitch: 0.4, distance: 160, focus: [0, 5, 0] } } }])]) {
  const r = await m.splice(id, aspect, change)
  if (!r) { ok(`${name}: ${id} is not on the walk`, false); continue }
  ok(`${name} (${id}): the film is the walk`, r.worst < 0.02, { greatestDifference: r.worst, at: r.where, list: r.list, pictures: r.n, seconds: Math.round(r.total) }); ok('  it is all there: comes, stands, goes', (r.form[0] < 0.02 || r.first > -700) && Math.max(...r.form) > 0.99 && r.form.at(-1) < 0.02, { parts: r.parts, from: Math.round(r.first), to: Math.round(r.last) })
}
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
