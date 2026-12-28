// The rule of the clean-up without a browser: node tests/clean-numbers.mjs
import assert from 'node:assert'
import zlib from 'node:zlib'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import * as THREE from '../site/node_modules/three/build/three.module.js'
import { MOST, inside, judge, limit, read, sift, table, without } from '../site/src/studio/clean/cut.js'

let s = 7
const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647)
const span = (a, b) => a + rnd() * (b - a)
const spin = () => new THREE.Quaternion(span(-1, 1), span(-1, 1), span(-1, 1), span(-1, 1)).normalize()
const ok = (what, good = true) => { assert(good, what); console.log('ok   ' + what) }

function shape(kind) {
  return { kind, at: [span(-20, 20), span(-5, 20), span(-20, 20)], ...(kind !== 'plane' && { size: [span(1, 12), span(1, 12), span(1, 12)] }), turn: [span(-3, 3), span(-1.4, 1.4), span(-1.4, 1.4)], ...(rnd() < 0.5 && { keep: true }) }
}
const cloud = (n, t) => {
  const pos = new Float32Array(n * 3)
  const back = new THREE.Matrix4().compose(new THREE.Vector3(...t.offset), new THREE.Quaternion(...t.rotation), new THREE.Vector3().setScalar(t.scale)).invert()
  for (let i = 0; i < n; i++) new THREE.Vector3(span(-30, 30), span(-20, 30), span(-30, 30)).applyMatrix4(back).toArray(pos, i * 3)
  return { n, pos, size: new Float32Array(n).fill(0.1), solid: new Uint8Array(n).fill(255) }
}
const pose = () => ({ rotation: spin().toArray(), scale: span(0.2, 30), offset: [span(-50, 50), span(-10, 10), span(-50, 50)] })

// 1. Against the matrices three.js makes of the same numbers.
let odd = 0, seen = 0
for (let k = 0; k < 200; k++) {
  const t = pose(), kind = ['ball', 'box', 'cylinder', 'plane'][k % 4], one = shape(kind), p = cloud(500, t)
  if (kind === 'ball') one.size = [one.size[0], one.size[0], one.size[0]]
  const rows = table([one], t)
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...t.offset), new THREE.Quaternion(...t.rotation), new THREE.Vector3().setScalar(t.scale))
  const [yaw, a, b] = one.turn
  const own = new THREE.Matrix4().compose(new THREE.Vector3(...one.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(a, yaw, b, 'YXZ')), new THREE.Vector3(1, 1, 1)).invert()
  for (let i = 0; i < p.n; i++) {
    const v = new THREE.Vector3().fromArray(p.pos, i * 3).applyMatrix4(m).applyMatrix4(own)
    const [x, y, z] = one.size ?? [1, 1, 1]
    const near = kind === 'plane' ? v.y : kind === 'ball' ? v.length() / x - 1 : kind === 'box' ? Math.max(Math.abs(v.x) / x, Math.abs(v.y) / y, Math.abs(v.z) / z) - 1 : Math.max(Math.hypot(v.x / x, v.z / z), Math.abs(v.y) / y) - 1
    if (Math.abs(near) < 1e-3) continue
    seen++
    if (inside(rows, 0, ...p.pos.subarray(i * 3, i * 3 + 3)) !== near < 0) odd++
  }
}
ok(`turned, leaning and scaled shapes hold the right points (${seen} looked at)`, odd === 0)

// 2. The order does not matter, off counts for nothing, nothing chosen takes nothing.
for (let k = 0; k < 40; k++) {
  const t = pose(), p = cloud(3000, t), list = Array.from({ length: 1 + (k % 9) }, (_, i) => shape(['ball', 'box', 'cylinder', 'plane'][(i + k) % 4]))
  const one = sift(p, list, t, 0), two = sift(p, [...list].reverse(), t, 0), three = sift(p, [...list, { ...shape('box'), off: true }], t, 0)
  assert.deepEqual(one.gone, two.gone)
  assert.deepEqual(one.gone, three.gone)
  assert.equal(one.all, one.gone.reduce((a, b) => a + b, 0))
}
ok('the order does not matter, and a shape that is off counts for nothing')
ok('no shapes: nothing goes', sift(cloud(100, pose()), [], pose(), 0).all === 0)
{
  const t = pose(), p = cloud(4000, t)
  const [a, b] = [{ ...shape('box'), keep: true }, { ...shape('ball'), keep: true }]
  const [x, y, both] = [sift(p, [a], t, 0).gone, sift(p, [b], t, 0).gone, sift(p, [a, b], t, 0).gone]
  ok('two that keep: what is in either of them stays', both.every((v, i) => v === (x[i] & y[i])))
}
// 3. The strength only ever adds.
{ let was = 999; for (let v = 0; v <= 1.0001; v += 0.01) { const l = limit(Math.min(1, v)); assert(l <= was && l > 0); was = l }; ok('more strength never finds less', limit(0) > 255) }
ok(`as many shapes as the list holds (${MOST})`, table(Array.from({ length: MOST }, () => shape('box')), pose()).length === MOST * 16)

// 4. A real file: what is left is bit for bit what it was, and cleaning a clean file by shapes finds nothing.
const file = process.argv[2] ?? fileURLToPath(new URL('data/small.spz', import.meta.url))
if (fs.existsSync(file)) {
  const b = zlib.gunzipSync(fs.readFileSync(file)), p = read(b)
  const mid = [0, 1, 2].map((a) => { const v = []; for (let i = 0; i < p.n; i++) v.push(p.pos[i * 3 + a]); return v.sort((x, y) => x - y)[p.n >> 1] })
  const t = { rotation: [0, 0, 0, 1], scale: 1, offset: [0, 0, 0] }
  const g = judge(p), list = [{ kind: 'ball', at: mid, size: [g.R * 0.3, g.R * 0.3, g.R * 0.3] }]
  const cut = sift(p, list, t, 0.5, g.score), left = read(without(b, cut.gone))
  assert.equal(left.n, p.n - cut.all)
  let j = 0
  for (let i = 0; i < p.n; i++) if (!cut.gone[i]) { for (let a = 0; a < 3; a++) assert.equal(left.pos[j * 3 + a], p.pos[i * 3 + a]); assert.equal(left.solid[j], p.solid[i]); assert.equal(left.size[j], p.size[i]); j++ }
  ok(`${p.n} points of a real file, ${cut.all} gone, the others unchanged and in order`)
  ok('a second pass of the shapes finds nothing', sift(left, list, t, 0).all === 0)
}
{ const t = pose(), p = cloud(2000, t); for (const k of ['ball', 'box', 'cylinder', 'plane']) for (const keep of [false, true]) { const c = sift(p, [{ ...shape(k), keep }], t, 0); assert.equal(c.each[0], c.all) }; ok('a single shape counts exactly what goes because of it') }
