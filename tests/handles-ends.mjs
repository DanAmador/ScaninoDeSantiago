// What the panel and the handles write, at both ends of every line, for every place, against the server's own rules; and two devices at once.
//   node tests/handles-ends.mjs [folder with journey.json and ground.json as the studio's server gives them, for all places instead of the visitors' ones]
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, '/'), root = here + '/../site', given = process.argv[2], night = here + '/../../night/ready'
const esbuild = createRequire(root + '/package.json')('esbuild')
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), document: { baseURI: 'http://x/', querySelector: () => null, createElement: () => ({ getContext: () => ({}), style: {}, dataset: {} }), addEventListener() {} }, location: { hash: '', href: 'http://x/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, removeEventListener() {} })
globalThis.window ??= globalThis; if (!globalThis.navigator) globalThis.navigator = { userAgent: '', platform: '' }
globalThis.XMLHttpRequest = class { open(_, u) { this.u = u } setRequestHeader() {} getResponseHeader() { return 'application/json' } abort() {} send() { const n = this.u.split('/data/')[1], b = fs.readFileSync(given && n.startsWith('journey') ? given + '/journey.json' : root + '/public/data/' + n); this.status = 200; this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); setTimeout(() => this.onload()) } }
const stub = { name: 'stub', setup(b) { b.onResolve({ filter: /^@sparkjsdev/ }, () => ({ path: 'spark', namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'const any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : any), apply: () => any, construct: () => ({}) }); module.exports = { SplatMesh: class { updateVersion() {} }, dyno: any }', loader: 'js' })); b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })) } }
fs.mkdirSync(here + '/data', { recursive: true })
await esbuild.build({ entryPoints: [here + '/handles-page.ts'], outfile: here + '/data/ends.mjs', bundle: true, format: 'esm', platform: 'browser', nodePaths: [root + '/node_modules'], alias: { site: root }, plugins: [stub], jsx: 'automatic', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env.VITE_SPLAT_BASE': 'undefined', 'import.meta.env': '{}', 'import.meta.url': '"http://x/"', __STUDIO__: 'true' }, logLevel: 'error' })
const m = await import(pathToFileURL(here + '/data/ends.mjs'))
let bad = 0
const ok = (what, good, x = '') => { bad += !good; console.log(good ? 'ok  ' : 'FAIL', what, good && x === '' ? '' : JSON.stringify(x)) }
const { table: T, look: L, kinds: K, rejoin, put, THREE } = m
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

{ // ---- two devices
  const s = (shapes, more = {}) => ({ scene: { clean: { shapes, ...more } } }), a = { n: 1 }, b = { n: 2 }, c = { n: 3 }
  ok('a shape from each device: both are there', same(rejoin(s([a, b]), s([a]), s([a, c])).scene.clean.shapes, [a, b, c]))
  ok('taken away here, added there', same(rejoin(s([a, b]), s([a]), s([])).scene.clean.shapes, [b]))
  ok('moved here, added there', same(rejoin(s([a, b]), s([a]), s([c])).scene.clean.shapes, [b, c]))
  ok('other settings there stay', same(rejoin({ scene: { look: { hour: 9 }, clean: { shapes: [a], reach: 5 } } }, s([a]), s([a, b])), { scene: { look: { hour: 9 }, clean: { shapes: [a, b], reach: 5 } } }))
  ok('back to default here, untouched there', same(rejoin({ scene: { look: { hour: 9 } }, x: 1 }, { scene: { look: { hour: 9 } } }, {}), { x: 1 }))
  ok('nothing changed here: what is there', same(rejoin(s([b]), s([a]), s([a])), s([b])))
  ok('checked on both', same(rejoin({ scene: { checked: ['p', 'q'] } }, { scene: { checked: ['p'] } }, { scene: { checked: ['p', 'r'] } }).scene.checked, ['p', 'q', 'r']))
  ok('the same added on both is there once', same(rejoin({ scene: { checked: ['q'] } }, {}, { scene: { checked: ['q'] } }).scene.checked, ['q']))
}
const quiet = console.warn
const parts = [], wrong = { far: [], stuck: [], phone: [], order: [], out: [], error: [] }; let places = 0
for (const aspect of [1.75, 0.46]) {
  console.warn = () => {}
  const w0 = await m.make((w) => { if (given) Object.assign(w.info, JSON.parse(fs.readFileSync(given + '/ground.json'))) }, aspect)
  console.warn = quiet
  const { rig, world } = w0
  Object.assign(m.site, { world, stage: { rig, splats: { foot: rig.foot, base: rig.base }, terrain: { height: w0.ground } } })
  const cam = new THREE.PerspectiveCamera(42, aspect, 0.1, 1e6); cam.position.set(0, 60, 80); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); m.site.cam = cam
  w0.step(1e-4)
  const base = new Map(world.places.map((p) => [p.id, p.studio?.base ?? { view: p.view, scene: p.scene }]))
  const mk = (p, own = {}) => { const b = base.get(p.id), e = put(b, own); Object.assign(p, { view: e.view, scene: e.scene }); const foot = rig.foot(p); if (e.view?.distance) foot.entry = e.view.distance; return { id: p.id, p, world, e, b, own, info: p.splat && world.info[p.splat.url], foot, drone: foot.metric, size: foot.radius, mid: new THREE.Vector3(), high: () => 0 } }
  const az = (v) => Math.atan2(v.eye.x - v.look.x, v.eye.z - v.look.z), turn = (a) => Math.atan2(Math.sin(a), Math.cos(a))
  for (const p of world.places) {
    if (!p.splat) continue
    places++
    let c = mk(p); const n = L.comes(c); if (n.from > 5000 || n.gone > 5000) wrong.far.push(p.id)
    for (const i of T.lines(c)) {
      for (const d of i.dials?.(c) ?? []) for (const v of [d.min, d.max, d.min + d.step, (d.min + d.max) / 2, d.get(c, c.e)]) parts.push([p.id, `${i.key}, ${d.name} = ${v}`, d.put(c, v)])
      try { T.usual(i, c); T.back(i, c); i.read(c, c.e); T.source(i, c) } catch (e) { wrong.error.push([p.id, i.key, e.message]) }
    }
    // The lowest up as far as it goes, then the highest down as far, and the other way round.
    for (const k of ['tilt', 'range']) for (const [a, b] of [[0, 1], [1, 0]]) {
      const l = T.find(k), end = (c, j) => l.dials(c)[j].put(c, j ? l.dials(c)[j].min : l.dials(c)[j].max)
      const one = end(mk(p), a), both = T.join(one, end(mk(p, one), b)), v = both.scene.limits[k === 'tilt' ? 'pitch' : 'distance']
      parts.push([p.id, `both ends of ${k}`, both]); if (!(k === 'tilt' ? v[1] - v[0] > 0.095 : v[1] / v[0] > 1.09)) wrong.order.push([p.id, k, v])
    }
    c = mk(p)
    for (const [key, tall] of [['closer', false], ['closerPhone', true]]) {
      const g = K.kind(key).grips(c).find((q) => q.id === 'eye'), v = L.viewOf(c, false, tall), out = v.eye.clone().sub(v.look).setY(0).setLength(v.eye.distanceTo(v.look) * 0.02)
      const drag = (to) => { const o = g.at.clone().add(new THREE.Vector3(3, 40, 3)), t = g.at.clone().add(to); return g.drag({ c, e0: c.e, ray: { o, d: t.sub(o).normalize() }, from: {}, px: {} }) }
      const r = drag(out) ?? drag(out.negate()); r ? parts.push([p.id, key + ' moved', r]) : wrong.stuck.push([p.id, key])
    }
    // The computer's closer view moved round by one radian: phones follow, and visitors can turn as far.
    for (const limits of [undefined, { yaw: [T.facing(c), 0.5] }]) {
      const own = limits ? { scene: { limits } } : {}; const q = mk(p, own), v = L.viewOf(q, false, false), eye = v.eye.clone().sub(v.look).applyAxisAngle(new THREE.Vector3(0, 1, 0), 2).add(v.look)
      const r = K.putView(q, false, false, eye, v.look); parts.push([p.id, 'closer turned', r]); const z = mk(p, put(own, r)), [a, b] = [az(L.viewOf(z, false, false)), az(L.viewOf(z, false, true))]
      if (!base.get(p.id).view?.portrait?.fixed && Math.abs(turn(a - b)) > 0.1) wrong.phone.push([p.id, a, b])
      const y = z.e.scene?.limits?.yaw; if (limits && (Math.abs(turn(a - az({ eye, look: v.look }))) > 0.01 || (y && Math.abs(turn(a - y[0])) > y[1] + 1e-3))) wrong.out.push([p.id, a, y])
      if (y) { const d = T.find('around').dials(z)[0], f = d.put(z, d.min), l = f.scene.limits.yaw; parts.push([p.id, 'fan as narrow as it goes', f]); if (l && Math.abs(turn(a - l[0])) > l[1] + 1e-3) wrong.out.push([p.id, 'narrow', a, l]) }
    }
    c = mk(p)
    const have = (d) => { try { return JSON.parse(fs.readFileSync(`${night}/${d}/${p.id}.json`)) } catch { return null } }
    for (const t of m.sort({ view: have('view'), align: have('align'), details: have('details'), identify: have('../identify/places') }, p.transform, p.s).tips) if (t.part) parts.push([p.id, 'suggested ' + t.key, t.part])
  }
}
ok(`${places / 2} places, wide and upright: every line can be read`, !wrong.error.length, wrong.error); ok('the marks never lie further than can be written down', !wrong.far.length, wrong.far); ok('every closer view can be moved', !wrong.stuck.length, wrong.stuck)
ok('phones follow the computer', !wrong.phone.length, wrong.phone.slice(0, 5)); ok('low stays under high, near under far', !wrong.order.length, wrong.order.slice(0, 5)); ok('what was chosen is what visitors see, and they can turn that far', !wrong.out.length, wrong.out.slice(0, 5))
fs.writeFileSync(here + '/data/ends.json', JSON.stringify(parts))
const r = spawnSync('python', [here + '/handles-ends.py', here + '/data/ends.json'], { encoding: 'utf8' }); ok(`the server takes all ${parts.length} of them`, r.status === 0, (r.stdout + r.stderr).slice(0, 1500))
ok('a refusal names the line of the panel', T.says('scene.come.from must be a number from 5 to 5000') === '"Begins to appear" must be a number from 5 to 5000', T.says('scene.come.from must be a number from 5 to 5000'))
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
