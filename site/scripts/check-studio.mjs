// Checks the numbers behind the studio: views, photos, old comments, saved settings and colours. No browser, no drawing.
// Usage: node scripts/check-studio.mjs
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import esbuild from 'esbuild'

const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const three = createRequire(import.meta.url).resolve('three')
// The same files as the site, joined for Node.
const out = path.join(site, '.cache', 'check-studio.mjs')
await esbuild.build({
  stdin: { contents: "export * as geo from './studio/geo'; export * as pose from './world/pose'; export * as setup from './world/setup'; export * as settings from './studio/settings'", resolveDir: path.join(site, 'src'), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
  external: [], define: { __STUDIO__: 'true' }, alias: { three: path.join(path.dirname(three), 'three.module.js') },
})
const { geo, pose, setup, settings } = await import(pathToFileURL(out).href + '?' + Date.now())
const THREE = await import(pathToFileURL(path.join(path.dirname(three), 'three.module.js')).href)
let bad = 0
const ok = (what, good, more = '') => {
  bad += !good
  console.log(good ? 'ok  ' : 'FAIL', what, good ? '' : more)
}
const V = (a) => new THREE.Vector3(...a)
let seed = 7
const rnd = (a, b) => a + (b - a) * ((seed = (seed * 16807) % 2147483647) / 2147483647)
const most = (list) => Math.max(...list.map(Math.abs))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ---- views
const views = Array.from({ length: 200 }, () => [V([rnd(-300, 300), rnd(1, 200), rnd(-300, 300)]), V([rnd(-50, 50), rnd(-5, 40), rnd(-50, 50)])])
ok('a view turned into numbers and back stands on the same spot', most(views.map(([e, l]) => pose.eyeOf(pose.toView(e, l)).distanceTo(e))) < 1e-9)
const south = pose.toView(V([0, 0, 10]), V([0, 0, 0]))
const east = pose.toView(V([10, 0, 0]), V([0, 0, 0]))
ok('azimuth 0 stands south and grows to the east', south.azimuth === 0 && Math.abs(east.azimuth - Math.PI / 2) < 1e-9)
const keys = [0, 0.3, 1].map((t, i) => ({ t, eye: views[i][0].toArray(), look: views[i][1].toArray() }))
ok('a camera path passes each of its views', most(keys.map((k) => pose.follow(keys, k.t).eye.distanceTo(V(k.eye)) + pose.follow(keys, k.t).look.distanceTo(V(k.look)))) < 1e-9)
ok('and does not jump', most(Array.from({ length: 1000 }, (_, i) => pose.follow(keys, i / 1000).eye.distanceTo(pose.follow(keys, (i + 1) / 1000).eye))) < 4)

// ---- photos. A lens like that of the drone, and one that bends far more.
const lens = { w: 2400, h: 1350, fx: 1762, fy: 1762, cx: 1200, cy: 675, k1: 0.012, k2: -0.03, p1: 0.0004, p2: -0.0003 }
for (const [name, l] of [['the drone', lens], ['a stronger lens', { ...lens, fx: 1400, fy: 1410, cx: 1180, cy: 690, k1: 0.06, k2: -0.04, p1: 0.002, p2: 0.001 }]]) {
  const off = [0, 0.2, 0.5, 0.9, 1].flatMap((u) => [0, 0.3, 0.5, 1].map((v) => {
    const [a, b] = geo.bent(l, geo.straight(l, u, v))
    return Math.hypot((a - u) * l.w, (b - v) * l.h)
  }))
  ok(`unbending and bending, ${name}: within a tenth of a pixel`, most(off) < 0.1, most(off))
}
const flat = { ...lens, k1: 0, k2: 0, p1: 0, p2: 0 }
const g = geo.sheet(flat, 2, 1).attributes.position
ok('the photo is upright and lies in front of the lens', g.getY(0) > 0 && g.getX(0) < 0 && g.getZ(0) === -2 && Math.abs(g.getY(0) - (675 / 1762) * 2) < 1e-6)
ok('the photo fits on wide and on upright screens', [2, 1.4, 0.46].every((a) => {
  const t = Math.tan((geo.fit(lens, a) * Math.PI) / 360)
  return t >= 675 / 1762 && t * a >= 1200 / 1762
}))
ok('another lens shows the subject just as large', Math.abs(geo.refit(80, 41.9, 56) * Math.tan((28 * Math.PI) / 180) - 80 * Math.tan((20.95 * Math.PI) / 180)) < 1e-9)
const spin = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).toArray()
const shots = Array.from({ length: 120 }, (_, i) => ({ name: `0001/${String(i).padStart(5, '0')}.jpg`, lens: 1, at: [Math.cos(i / 19) * 60, Math.sin(i / 19) * 60, 40 + i / 10], turn: spin(1.2, 0, i / 19 + Math.PI / 2) }))
const here = { rotation: spin(-Math.PI / 2, 0.02, 0.3), scale: 1, offset: [4.5, 77, 13] }
const m = geo.seat(here)
ok('"Photo of this view" finds the photo you stand in', [3, 50, 119].every((i) => {
  const at = m.clone().multiply(geo.pose(shots[i]))
  const eye = new THREE.Vector3().setFromMatrixPosition(at)
  return geo.nearest(shots, m, eye, new THREE.Vector3(0, 0, -50).applyMatrix4(at)) === i
}))
const f = geo.frame(shots[0], lens, 3)
ok('a frame is eight lines, four of them from the lens', f.length === 48 && [0, 12, 24, 36].every((k) => V(f.slice(k, k + 3)).distanceTo(V(shots[0].at)) < 1e-9))
const some = geo.spread(shots, 70)
ok('the frames with pictures keep their distance', some.picked.length > 5 && some.picked.length <= 70 && some.picked.every((a) => some.picked.every((b) => a === b || V(shots[a].at).distanceTo(V(shots[b].at)) >= some.gap)))
ok('a loose speck is no surface', geo.surface([30.2, 5, 30, 30.1], 1) === 30 && geo.surface([5], 1) === undefined && geo.surface([5], 1, true) === 5 && geo.surface([0.5, 9], 1, true) === 9)

// ---- comments of the first review page
const old = { rotation: spin(-Math.PI / 2, 0, 0.29), scale: 1, offset: [3.1, 77, 8] }
const back = views.map(([e]) => geo.fromOld(geo.toOld(e, old, m), old, m).distanceTo(e))
ok('an old comment opens where it was written, and back', most(back) < 1e-6, most(back))
const spot = V([10, 20, 3])
ok('its view stays with the splat', geo.fromOld(spot.clone().applyMatrix4(geo.seat(old)).toArray(), old, m).distanceTo(spot.clone().applyMatrix4(m)) < 1e-6)

// ---- settings
const { put, changes, own } = settings
const base = { view: { azimuth: 1, distance: 90 }, scene: { look: { haze: 0.1 } } }
let saved = { scene: { look: { warmth: 0.2 }, limits: { yaw: [0, 1] } } }
const draft = own(put(saved, { scene: { look: { exposure: 0.5, warmth: null }, limits: null }, view: { distance: 90 } }), base)
ok('what the place says by itself is not stored', same(draft, { scene: { look: { exposure: 0.5 } } }), JSON.stringify(draft))
const send = changes(draft, saved)
ok('only what changed is sent, null for what goes', same(send, { scene: { look: { exposure: 0.5, warmth: null }, limits: null } }), JSON.stringify(send))
ok('nothing changed, nothing sent', same(changes(saved, saved), {}) && same(changes({}, {}), {}))
ok('the laptop ends up with the same', same(put(saved, send), draft))
ok('on screen it lies over the place itself', same(put(base, draft), { view: { azimuth: 1, distance: 90 }, scene: { look: { haze: 0.1, exposure: 0.5 } } }))
saved = put(saved, { scene: { look: { contrast: 1.2 } } })
ok('what another device saved is kept', same(put(saved, send).scene.look, { contrast: 1.2, exposure: 0.5 }))
const path1 = { seconds: 20, keys: [1, 2] }
ok('a camera path is stored whole', same(own({ scene: { path: { seconds: 30, keys: [1, 2] } } }, { scene: { path: path1 } }), { scene: { path: { seconds: 30, keys: [1, 2] } } }))
ok('the last value taken away removes the group', same(changes({}, { scene: { look: { haze: 1 } } }), { scene: null }))

// ---- colours: the text for the graphics card, worked out here line by line, against the TypeScript copy
const lines = ['if (g == vec4(1.0, 0.0, 1.0, 1.0)) return c;', 'c *= g.x * vec3(1.0 + 0.18 * g.y, 1.0, 1.0 - 0.18 * g.y);', 'c = mix(vec3(dot(c, vec3(0.30, 0.55, 0.15))), c, g.z);', 'return max((c - 0.5) * g.w + 0.5, 0.0);']
ok('the shader has the formula this check knows', lines.every((x) => setup.GRADED.includes(x)) && setup.GRADED.split(';').length === 5, 'look at graded() in setup.ts, then here')
const card = (c, [x, y, z, w]) => {
  if (x === 1 && y === 0 && z === 1 && w === 1) return c
  c = c.map((v, i) => v * x * [1 + 0.18 * y, 1, 1 - 0.18 * y][i])
  const d = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15
  return c.map((v) => Math.max((d * (1 - z) + v * z - 0.5) * w + 0.5, 0))
}
const colours = Array.from({ length: 20 }, () => [[rnd(0, 1), rnd(0, 1), rnd(0, 1)], setup.gradeOf({ look: { exposure: rnd(-3, 3), warmth: rnd(-1, 1), saturation: rnd(0, 2), contrast: rnd(0.5, 2) } })])
ok('twenty colours come out alike', most(colours.flatMap(([c, s]) => setup.graded(c, s).map((v, i) => v - card(c, s)[i]))) < 1e-9)
ok('no settings: exactly the usual picture', [undefined, {}, { look: {} }].every((s) => same(setup.gradeOf(s), [1, 0, 1, 1]) && same(setup.largest(s), [1.6, 3.6]) && setup.pathOf(s) === undefined) && same(setup.graded([0.1, 0.7, 0.33], [1, 0, 1, 1]), [0.1, 0.7, 0.33]))

// ---- Spark: soft fog on scans is written into its shader at two places
const spark = fs.readFileSync(path.join(site, 'node_modules/@sparkjsdev/spark/dist/spark.module.js'), 'utf8')
const text = /^var splatVertex_default = (".*");$/m.exec(spark)?.[1]
const shader = text ? new Function('return ' + text)() : ''
ok('Spark still has both places for the soft fog', ['void main() {', 'vRgba = rgba;'].every((x) => shader.split(x).length === 2), 'see mistify() in splats.ts')

console.log(bad ? `\n${bad} FAILED` : '\nall good')
process.exit(bad ? 1 : 0)
