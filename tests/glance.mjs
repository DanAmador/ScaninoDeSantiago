// Numbers only: the short look around on the walk, the way back from the loose map, and going from day to day.
//   node tests/glance.mjs
import { THREE, make } from './load.mjs'
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const deg = (v) => (v * 180) / Math.PI
for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  console.log(shape)
  const m = await make(undefined, aspect), { rig, camera } = m
  m.set({ mode: 'path' })
  const wait = (s) => { for (let i = 0; i < s * 60; i++) m.step(1 / 60) }
  const g = rig.glance, sees = () => camera.getWorldDirection(new THREE.Vector3())
  // Somewhere between two scans, far from both.
  let u = rig.end / 2
  while (rig.picture(u).near > 0.05 || rig.picture(u).stop) u += 100
  rig.scrub ? rig.scrub(rig.picture(u).s) : 0
  wait(6)
  const s = rig.s, before = sees()
  for (let i = 0; i < 300; i++) g.turn(0.05, 0.05, 0.95)
  wait(2)
  ok('at most 35 degrees aside, 12 up, 1.6 times nearer', deg(g.now[0]) > 25 && deg(g.now[0]) <= 35 && deg(g.now[1]) <= 12 && Math.exp(-g.now[2]) <= 1.6, [deg(g.now[0]).toFixed(1), deg(g.now[1]).toFixed(1), Math.exp(-g.now[2]).toFixed(2)].join())
  ok('it stays on the walk, at the same spot', m.get().mode === 'path' && Math.abs(rig.s - s) < 1)
  g.end(); wait(0.8)
  ok('back after 0.8 s', Math.abs(deg(g.now[0])) < 2, deg(g.now[0]).toFixed(2))
  wait(2)
  ok('and exactly as before', sees().angleTo(before) < 1e-3, sees().angleTo(before).toExponential(1))
  g.turn(0.5, 0); wait(0.5); const far = g.now[0]; rig.walk(500); wait(0.35)
  ok('walking on ends it sooner', Math.abs(g.now[0]) < 0.12 * far, (g.now[0] / far).toFixed(3)); g.end(); wait(2)
  // The first push on the loose map only leads back.
  rig.pan(200, 80, 800, 45); wait(1); const was = rig.s
  ok('moving the map leaves the path', m.get().mode === 'free')
  rig.walk(700); wait(0.05); rig.walk(700); wait(4)
  ok('scrolling leads back to it, and to the same spot', m.get().mode === 'path' && Math.abs(rig.s - was) < 5, (rig.s - was).toFixed(1)); wait(1)
  const { route } = rig.world, wrong = []
  for (let i = 0; i < route.stages.length; i++) { rig.toDay(i); wait(9); if (rig.stage !== i || rig.s - route.stageStart(i) > 400) wrong.push([i + 1, rig.stage + 1, Math.round(rig.s - route.stageStart(i))].join('/')) }
  ok('every day is reached at its start', !wrong.length, wrong.join(' '))
  const chapters = rig.world.visits.filter((v) => v.back)
  rig.toDay(0); wait(9); rig.day(-1); wait(3); ok('before the first day there is none', rig.stage === 0 && rig.around.back === undefined)
  rig.toDay(route.stages.length - 1); wait(9); rig.day(1); wait(9)
  ok('behind the last one comes the town the walk goes back to, or nothing', chapters.length ? rig.visiting?.p === chapters[0].places[0] && rig.around.on === undefined : rig.stage === route.stages.length - 1)
  rig.day(-1); wait(9); ok('and from there it is the last day again, or the one before it', rig.stage === route.stages.length - (chapters.length ? 1 : 2) && !rig.town)
  rig.toDay(4); wait(9); rig.day(1); wait(0.1); rig.day(1); wait(9); ok('two presses, two days', rig.stage === 6, rig.stage + 1)
}
// Low, near and wide before a statue, as filmed.py makes it: a look around there keeps the lens and the fog, and springs back.
const low = { in: [-9.19, 5.17, 5.09], via: [[-5.425, 2.011, 1.744], [-4.147, 0.605, 0.407], [-5.844, 1.914, -0.323]], out: [-10.62, 5.17, -1.93], look: [0.9, 2.4, -0.62], lens: [42, 61.2, 70.4, 61.2, 42], blur: [0, 0.33, 0.5, 0.33, 0], fog: [0, 0.2, 0.3, 0.2, 0] }
for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  console.log(shape + ', at a low wide view')
  const m = await make((w) => { const p = w.byId.get('luma-vakner'); p.scene = { ...p.scene, path: low } }, aspect), { rig, camera } = m, g = rig.glance
  m.set({ mode: 'path' }); m.step(1 / 60)
  const wait = (s) => { for (let i = 0; i < s * 60; i++) m.step(1 / 60) }
  const all = () => ({ u: rig.u, fov: camera.fov, fog: rig.focus.fog, blur: rig.focus.blur, film: rig.focus.film, near: rig.near, open: rig.open, eye: camera.position.toArray(), sees: camera.getWorldDirection(new THREE.Vector3()).toArray() })
  const apart = (a, b) => Math.max(...Object.keys(a).map((k) => (Array.isArray(a[k]) ? Math.hypot(...a[k].map((v, i) => v - b[k][i])) : Math.abs(a[k] - b[k]))))
  rig.visit(rig.world.byId.get('luma-vakner')); wait(8)
  const was = all()
  ok('it is wide, with its fog', was.fov > 65 && was.fog > 0.25 && was.film > 0.99, `${was.fov.toFixed(1)} degrees, fog ${was.fog.toFixed(2)}`)
  let kept = true, moved = 0, low_ = 1e9
  for (const [side, up, nearer] of [[0.06, 0.02, 1], [-0.12, -0.05, 1], [0, 0, 0.94], [0, -0.05, 1.03]]) for (let i = 0; i < 40; i++) {
    g.turn(side, up, nearer); m.step(1 / 60)
    const now = all()
    kept &&= Math.abs(now.fov - was.fov) < 1e-9 && Math.abs(now.fog - was.fog) < 0.02 && Math.abs(now.blur - was.blur) < 0.02 && now.near === was.near && now.u === was.u && now.open > 0.99
    moved = Math.max(moved, apart(now, was)); low_ = Math.min(low_, camera.position.y - m.ground(camera.position.x, camera.position.z))
  }
  ok('a look around keeps lens, blur and fog, and the spot of the walk', kept && moved > 1)
  ok('and stays above the ground', low_ > 0.15, low_.toFixed(2) + ' m')
  g.end(); wait(3)
  ok('it springs back to the same picture', apart(all(), was) < 1e-3, apart(all(), was).toExponential(1))
  // Walking on in the middle of a look: the lens follows the walk, not the hand.
  g.turn(0.5, 0); wait(0.3); rig.walk(700); wait(4); g.end(); wait(2)
  const on = all(), clean = rig.picture(rig.u).pose
  ok('walking on during a look goes on with the lens of the walk', on.u > was.u + 600 && Math.abs(rig.pose.lens - clean.lens) < 1e-9 && !g.on, `${was.fov.toFixed(1)} -> ${on.fov.toFixed(1)}`)
  // Straight to the day it lies in and back again: the usual lens there, and the wide one here.
  rig.toDay(rig.stage); wait(8)
  ok('a day begins with the usual lens and no fog of the scan', rig.focus.fog === 0 && Math.abs(camera.fov - (aspect < 1 ? 42 + 8 * rig.near : 42)) < 0.5, camera.fov.toFixed(1))
  rig.arrive({ place: rig.world.byId.get('luma-vakner') }); wait(8)
  ok('and a link to the scan is exactly the same picture', apart(all(), was) < 1e-3, apart(all(), was).toExponential(1))
}
process.exit(bad ? 1 : 0)
