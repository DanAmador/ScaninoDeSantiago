// Numbers only: a page that starts afresh comes back to the same spot, and the scan is in
// the picture on the way down to it.   node tests/hold.mjs
import * as THREE from '../site/node_modules/three/build/three.module.js'
import { make } from './load.mjs'
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }

for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  console.log(shape)
  const m = await make(undefined, aspect), { rig } = m
  m.set({ mode: 'path' }); m.step(1 / 60)
  const run = (s) => { for (let i = 0; i < s * 60; i++) m.step(1 / 60) }
  const at = (u) => { rig.flight = undefined; rig.u = rig.uGoal = u; rig.put(); run(0.5) }
  // A page that starts afresh does not know the shape of its screen at first.
  const lost = []
  const fresh = await make(undefined, aspect)
  for (const v of rig.stops) for (const e of [0.5, -0.4]) {
    const u = e > 0 ? (v.u0 + v.u1) / 2 : Math.max(0, v.u0 - 1500)
    at(u); const want = rig.now, s = rig.s
    fresh.rig.aspect = 1; fresh.rig.replan(); fresh.rig.flight = undefined
    fresh.rig.resume(rig.mark, undefined); for (let i = 0; i < 5; i++) fresh.step(1 / 60)
    const got = fresh.rig.now
    if (got.stop?.p.id !== want.stop?.p.id || Math.abs(fresh.rig.s - s) > 1 + 0.02 * want.pose.dist) lost.push(`${v.p.id} ${e} -> ${got.stop?.p.id ?? got.pose.dist.toFixed(0) + ' m up'}, ${(fresh.rig.s - s).toFixed(0)} m off`)
  }
  ok('comes back to the same spot after a fall', !lost.length, lost.slice(0, 5).join(' | '))
  // On the way down from forty times its distance: is the scan in the picture?
  let n = 0, scan = 0; const never = []
  for (const v of rig.stops) {
    const l = rig.way.legs[rig.stops.indexOf(v)]; let seen = 0, of = 0
    for (let u = v.u0; u > l.u0; u -= 100) {
      const q = rig.way.look(u); if (q.pose.dist > 40 * v.pose.dist || (l.a && q.s < (l.s0 + l.s1) / 2)) break // nearer to the scan before
      rig.u = rig.uGoal = u; rig.put(); m.step(1e-4)
      const see = (x, z, up) => { const p = new THREE.Vector3(x, m.ground(x, z) + up, z).project(m.camera); return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 }
      of++; n++
      // What its path looks at first is what one should see coming.
      const [x, y, z] = v.chosen ? v.track.at(0).look : [v.shape.focus[0], v.shape.tall * 0.5, v.shape.focus[2]]
      if (see(v.p.x + x, v.p.z + z, y)) { scan++; seen++ }
    }
    if (of > 3 && seen / of < 0.6) never.push(`${v.p.id} ${((100 * seen) / of).toFixed(0)}%`)
  }
  ok('the scan is in the picture on the way down', scan / n > 0.85, `${((100 * scan) / n).toFixed(0)} % of ${n} points; under 60 %: ${never.join(', ') || 'none'}`)
}
process.exit(bad ? 1 : 0)
