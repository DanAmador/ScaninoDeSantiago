// Numbers only: after the last scan the last scrolling lifts the camera to the whole route, without a jump, and back the same way; the walk can
// begin again from there; and the town the path leads to is known. DATA=<folder of preview.py> as in the other tests.
//   node --max-old-space-size=6000 tests/ending.mjs
import { land, loadWorld, real } from './load.mjs'
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const world = await loadWorld(), on = await land(world)
for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  const { rig, camera, get, set, height } = await real(world, on, aspect)
  const step = (n = 1) => { for (let i = 0; i < n; i++) rig.update(1 / 60, camera, height, () => 1, { x: 0, z: 0 }) }
  const last = rig.stops.at(-1)
  set({ mode: 'path', ready: true }); rig.u = rig.uGoal = last.u1; step()
  console.log(shape, last.p.id)
  ok('at the last scan nothing rises yet', !rig.now.up)
  const seen = []
  for (let u = last.u1; u <= rig.end; u += 20) seen.push(rig.picture(u).pose)
  ok('it only rises', seen.every((p, i) => !i || p.dist >= seen[i - 1].dist * 0.9999))
  ok('and never quickly', Math.max(...seen.map((p, i) => (i ? Math.log(p.dist / seen[i - 1].dist) / 20 : 0))) < 0.002)
  // Nor does it stand still or run where one goes over into the other, as measured by the picture: metres of the eye by its distance.
  const eye = (p) => { const c = p.dist * Math.cos(p.pitch); return [p.x + Math.sin(p.az) * c, p.dist * Math.sin(p.pitch) + p.lift + on.height(p.x, p.z), p.z + Math.cos(p.az) * c] }
  const stir = (u) => { const [p, q] = [rig.picture(u).pose, rig.picture(u + 10).pose], [x, y] = [eye(p), eye(q)]; return Math.max(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(...x.map((k, i) => k - y[i]))) / Math.min(p.dist, q.dist) / 10 }
  const about = Array.from({ length: Math.floor((rig.end - last.u1) / 20) }, (_, i) => stir(last.u1 - 200 + i * 20))
  ok('nor does the picture run', Math.max(...about) < 0.002, Math.max(...about).toFixed(5))
  ok('and nowhere round the joint does it stop', Math.min(...about.slice(0, 60)) > 0.00012, Math.min(...about.slice(0, 60)).toFixed(5))
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1 && Math.abs(a.dist / b.dist - 1) < 1e-6 && Math.abs(a.az - b.az) < 1e-6 && Math.abs(a.pitch - b.pitch) < 1e-6
  for (let i = 0; i < 40; i++) { rig.walk(700); step(12) }
  step(120)
  ok('scrolling leads to the whole route', rig.now.up === 1 && near(rig.pose, rig.overview()), get().mode)
  for (let i = 0; i < 300 && rig.uGoal > last.u1 - 300; i++) { rig.walk(-700); step(12) }
  step(400)
  ok('and back down to the last scan', !rig.now.up && rig.visiting === last, [rig.u, last.u0, last.u1, rig.stops.length, last.p.id].join(' '))
  rig.finish(); step(600); rig.toOverview(); step(300); rig.begin(); step(1)
  ok('from there the walk begins at the start', rig.u === 0 && get().mode === 'path')
}
const { place } = world.words.arrival, i = world.route.stages.findIndex((s) => world.names[s.id].to === place)
ok('the path comes to ' + place, i >= 0 && world.names[world.route.stages[i].id].along.some(([, n]) => n === place), `day ${i + 1}`)
process.exit(bad ? 1 : 0)
