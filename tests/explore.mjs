// Numbers only: exploring a scan freely, by turning, moving, zooming and pressing twice, as rough as somebody can be.
//   node tests/explore.mjs
import { THREE, make } from './load.mjs'
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  console.log(shape)
  const m = await make(undefined, aspect), { rig, camera, ground } = m
  m.set({ mode: 'path' }); m.step(1 / 60)
  const wait = (s) => { for (let i = 0; i < s * 60; i++) m.step(1 / 60) }
  const eye = () => camera.position.clone()
  let startAt = '', slipAt = '', what_ = '', start = 0, back = 0, steps = 0, stepAt = '', low = 1e9, out = 0, slip = 0, uOff = 0, rest = 0, nearer = 0
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const v of rig.stops) for (const t of [0.15, 0.8]) {
    rig.u = rig.uGoal = v.u0 + t * v.long; rig.flight = undefined; m.set({ mode: 'path' }); rig.put(); m.step(1 / 60)
    const [u, a, fov, q0] = [rig.u, eye(), camera.fov, camera.quaternion.clone()]
    const d0 = rig.pose.dist
    rig.explore(v.p); m.step(1 / 60)
    { const b = a.distanceTo(eye()) / d0; if (b > start) { start = b; startAt = v.p.id + ' ' + t } }
    let prev = eye()
    const watch = (n, hand) => { for (let i = 0; i < n; i++) { hand?.(i); m.step(1 / 60); const c = eye(); const go = c.distanceTo(prev) / rig.pose.dist; if (go > steps) { steps = go; stepAt = v.p.id + ' ' + what_ + ' d ' + rig.pose.dist.toFixed(2) + ' near ' + rig.near.toFixed(2) } prev = c; low = Math.min(low, (c.y - ground(c.x, c.z)) / Math.max(0.2, 0.035 * rig.pose.dist)) } }
    wait(1); prev = eye()
    const h = rig.explorer
    // The spot under the pointer stays there while zooming, also with the picture still settling.
    const p = new THREE.Vector3(h.now.x, h.now.y, h.now.z).add(new THREE.Vector3(0.2 * d0, 0.05 * d0, 0.1 * d0)), s0 = p.clone().project(camera)
    watch(50, (i) => i < 4 && h.zoom(0.93, p))
    const slid = Math.hypot(p.clone().project(camera).x - s0.x, p.clone().project(camera).y - s0.y); if (slid > slip) { slip = slid; slipAt = v.p.id + ' ' + t }
    for (let k = 0; k < 6; k++) {
      what_ = 'hand'; const what = Math.floor(rnd() * 4), [x, y] = [rnd() - 0.5, rnd() - 0.5]
      if (what < 3) { rig.grip(true); watch(14, () => (what === 0 ? h.turn(x * 0.25, y * 0.2) : what === 1 ? h.shift(x * 0.1 * rig.pose.dist, y * 0.1 * rig.pose.dist) : h.zoom(1 + x * 0.2, p, 16))); rig.grip(false) } else watch(8, () => h.zoom(1 + x * 0.6, p))
      watch(50)
    }
    // As far as it goes in every direction.
    for (const f of [() => h.turn(0.2, 0.3), () => h.shift(0.1 * rig.pose.dist, 0), () => h.zoom(1.3), () => h.zoom(0.7), () => h.turn(-0.2, -0.3)]) { what_ = f.toString(); watch(20, f); watch(150) }
    const { room, now } = h
    // Only a wall of its room right behind the eye brings it nearer than `near`, see within().
    const wall = Math.max(0.2, room.back?.(now) ?? Infinity), walled = wall < room.near
    out = Math.max(out, Math.hypot(now.x - room.c.x, now.y - room.c.y, now.z - room.c.z) / room.r, Math.exp(now.far) / Math.min(room.far, wall), (walled ? wall : room.near) / Math.exp(now.far))
    rest = Math.max(rest, +h.moving)
    const far = Math.exp(h.now.far); h.zoom(2.5); watch(90); const f0 = Math.exp(h.now.far)
    h.nearer({ x: room.c.x, y: room.c.y, z: room.c.z }); watch(150); if (f0 > 2.5 * room.near && !(Math.exp(h.now.far) < 0.6 * f0)) nearer++
    rig.leave(); watch(150)
    uOff = Math.max(uOff, Math.abs(rig.u - u)); back = Math.max(back, a.distanceTo(eye()) / d0, Math.abs(camera.fov - fov) / 40, 1 - Math.abs(q0.dot(camera.quaternion)))
  }
  ok('it begins with the picture that is there', start < 0.004, `${start.toExponential(1)} ${startAt}`)
  ok('the spot under the pointer stays under it', slip < 0.01, `${slip.toExponential(1)} ${slipAt}`)
  ok('no jump, however rough', steps < 0.3, `${steps.toFixed(3)} of the distance in a picture, ${stepAt}`)
  ok('never into the ground', low > 0.99, low.toFixed(2))
  ok('it stays round the sphere', out < 1.01, out.toFixed(3)); ok('it comes to rest', !rest); ok('pressing twice goes nearer', !nearer, nearer)
  ok('and back to the same picture of the same spot', uOff === 0 && back < 1e-3, `${uOff} ${back.toExponential(1)}`)
}
process.exit(bad ? 1 : 0)
