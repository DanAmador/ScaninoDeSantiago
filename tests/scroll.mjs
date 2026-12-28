// Numbers only, on the real land with its real houses: goes through the whole walk in small steps of scrolling, with some paths
// that were made up here, and proves that the picture never jumps, not in place, direction or speed; that the camera is never
// below the ground or in a house that is drawn; that every scan is reached and left; and that the way back shows the same.
// JOURNEY=<another journey.json>, or DATA=<folder of preview.py>, takes its paths instead.
//   node --max-old-space-size=6000 tests/scroll.mjs [-v]
import { land, loadWorld, real } from './load.mjs'
const verbose = process.argv.includes('-v')
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
const round = (c, r, h, look, from, to, n = 1) => {
  const at = (a) => [c[0] + r * Math.sin(a), h, c[2] + r * Math.cos(a)]
  return { in: at(from), via: Array.from({ length: n }, (_, i) => at(from + ((to - from) * (i + 1)) / (n + 1))), out: at(to), look }
}
export const made = {
  'luma-vakner': { sphere: { c: [0.9, 1.7, -0.6], r: 4.5 }, path: round([0.9, 0, -0.6], 7, 1.7, [0.9, 1.8, -0.6], -1.7, 0.1) },
  'luma-villa-cha': { sphere: { c: [0.4, 1, 0], r: 3.2 }, path: { in: [2.4, 1.5, -2.6], via: [[1.2, 1.4, -1.9]], out: [-0.6, 1.6, -2.2], look: [[0.4, 1.1, 0], [0.4, 1.0, 0.1], [0.6, 1.1, 0.3]] } },
  // In an S between two sculptures, looking at the one, at the other, and back at the first.
  'luma-albergue-pontevedra': { sphere: { c: [-1.9, 1.6, -4.5], r: 14 }, path: ((a, b) => ({ in: [3.6, 6.3, 0.4], via: [[-2, 1.2, 9.7], [-4.8, 1.3, 3], [-3.7, 1.3, -1], [0, 1.4, -1.2], [1.8, 1.5, -4], [0.6, 1.6, -7.4], [-3, 1.8, -8.5], [-5.5, 2, -6]], out: [-6, 4.4, -1], look: [b, b, b, b, b, a, a, a, a, b] }))([-1.6, 1.2, -4], [-1.5, 1.3, 2]) },
  'drone-0095': { sphere: { c: [0, 8, 0], r: 60 }, path: round([0, 0, 0], 95, 42, [0, 8, 0], 0.4, 2.2, 2), fog: 0.3 },
  'drone-0070': { sphere: { c: [0, 6, 0], r: 45 }, path: { in: [-80, 40, 60], via: [], out: [70, 25, 50] } },
}
const world = await loadWorld()
// The two drone scans without a file of their own borrow the measures of another one.
const model = world.byId.get('drone-0001')
for (const [id, scene] of (process.env.JOURNEY || process.env.DATA) ? [] : Object.entries(made)) {
  const p = world.byId.get(id)
  if (!p) { ok(id + ' is there', false); continue }
  if (!p.splat) Object.assign(p, { splat: model.splat, assets: model.assets, transform: { ...model.transform, offset: [0, 0, 0] } })
  p.scene = { ...p.scene, ...scene }
  if (!world.stops.includes(p)) world.stops.push(p)
}
world.stops.sort((a, b) => a.s - b.s)
// The two that stand closest together get paths as well, one of them in the direction opposite to the other.
const pair = world.stops.slice(1).map((b, i) => [world.stops[i], b]).filter((q) => q.every((p) => p.splat && !made[p.id])).sort((p, q) => Math.hypot(p[0].x - p[1].x, p[0].z - p[1].z) - Math.hypot(q[0].x - q[1].x, q[0].z - q[1].z))[0]
if (!process.env.JOURNEY && !process.env.DATA) pair.forEach((p, i) => (p.scene = { ...p.scene, sphere: { c: [0, 1, 0], r: 4 }, path: round([0, 0, 0], 6, 2, [0, 1, 0], i * 3.1, i * 3.1 + 1.6) }))
console.log('close together:', pair.map((p) => p.id).join(' and '), Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z).toFixed(1), 'm')
console.time('land'); const on = await land(world); console.timeEnd('land')
console.log(on.towns.taken.size, 'spots with houses')

for (const [shape, aspect] of [['wide', 1.75], ['upright', 0.46]]) {
  const m = await real(world, on, aspect), { rig, camera } = m
  const { stops } = rig, legs = rig.way.legs
  console.log(`${shape}: ${stops.length} scans, ${Math.round(rig.end)} of scrolling, along a scan ${Math.min(...stops.map((v) => v.long)).toFixed(0)} to ${Math.max(...stops.map((v) => v.long)).toFixed(0)}`)
  const name = (u) => { const i = stops.findIndex((v) => u <= v.u1), v = stops[i]; return v && u >= v.u0 ? `${v.p.id} at ${((u - v.u0) / v.long).toFixed(2)}` : `${legs[i < 0 ? legs.length - 1 : i].short ? 'hop' : 'way'} to ${v?.p.id ?? 'the end'}, ${v ? (v.u0 - u).toFixed(0) + ' before' : ''}` }
  /** Exactly the picture of a spot, as it is drawn: eye, a point in front of it at the distance looked at, opening of the lens. */
  const at = (u) => {
    rig.u = rig.uGoal = u; rig.rush = 0; rig.left = undefined; rig.pose = rig.along(u); rig.near = rig.picture(u).close
    rig.update(0, camera, m.height, () => 1, { x: 0, z: 0 })
    const c = camera.position, e = camera.matrixWorld.elements, d = rig.pose.dist
    return { d, v: [c.x, c.y, c.z, c.x - e[8] * d, c.y - e[9] * d, c.z - e[10] * d, camera.fov * d / 57] }
  }
  // Steps of ten: at the speed of an easy scroll, a sixtieth of a second.
  const H = 10
  const rate = (a, b, h) => a.v.map((x, k) => (b.v[k] - x) / (h * Math.min(a.d, b.d)))
  const size = (v) => Math.max(Math.hypot(v[0], v[1], v[2]), Math.hypot(v[3], v[4], v[5]), Math.abs(v[6]))
  let [p0, last, most, where, still, stillAt, low, inside] = [at(0), undefined, 0, '', 0, 0, 1e9, []]
  const kinks = [], from = new Map(), light = new Map()
  let lowAt = ''
  for (let u = H; u <= rig.end; u += H) {
    const p = at(u), r = rate(p0, p, H), s = size(r)
    if (s > most) { most = s; where = name(u) }
    // Scrolling always moves the picture.
    if (s < 2e-6) { still++; stillAt = u }
    if (last) { const j = size(r.map((x, k) => x - last[k])); if (j > 2e-5) kinks.push([u - H, j]) }
    last = r; p0 = p
    const c = camera.position, g = c.y - on.height(c.x, c.z)
    if (g < low) { low = g; lowAt = name(u) }
    const top = on.towns.top(c.x, c.z)
    if (top > c.y - 0.2 && top < 1e4 && g < 200) {
      // Is that house drawn, once those in between have stepped aside?
      for (let i = 0; i < 60; i++) { rig.update(1 / 60, camera, m.height, () => 1, { x: 0, z: 0 }); on.towns.step(1 / 60) }
      if (on.towns.roof(c.x, c.z) > c.y - 0.2) inside.push(name(u))
    }
  }
  ok('no jump of place or direction', most * H < 0.12, `at most ${(100 * most * H).toFixed(1)}% of the distance looked at in a step of ten, ${where}`)
  // A corner in the speed keeps its size however close one looks; a bend shrinks with the step.
  kinks.sort((a, b) => b[1] - a[1])
  let worst = [0, 0]
  for (const [u, j] of kinks.slice(0, 1500)) {
    let [a, b] = [u - H, u + H]
    for (let k = 0; k < 6; k++) {
      const n = 6, h = (b - a) / n, q = Array.from({ length: n + 1 }, (_, i) => at(a + i * h)), r = q.slice(1).map((x, i) => rate(q[i], x, h))
      const d = r.slice(1).map((x, i) => size(x.map((y, l) => y - r[i][l])))
      const i = d.indexOf(Math.max(...d))
      ;[a, b] = [a + i * h, a + (i + 2) * h]
      if (k === 5) { if (d[i] > worst[0]) worst = [d[i], (a + b) / 2]; if (verbose && d[i] > 1e-4) console.log('     corner', d[i].toExponential(1), q[i].v.map((_, l) => +((r[i + 1][l] - r[i][l]) * 1e6).toFixed(0)).join(' '), q[i].d.toFixed(1), d[i].toExponential(1), 'of', j.toExponential(1), name((a + b) / 2)) }
    }
  }
  ok('no jump of speed', worst[0] < 2e-4, `biggest corner ${(100 * worst[0] / most).toFixed(1)}% of the fastest pace, ${name(worst[1])}; quickest bend ${kinks[0]?.[1].toExponential(1)} ${name(kinks[0]?.[0])}`)
  ok('scrolling always moves the picture', still === 0, still ? `${still} steps, last ${name(stillAt)}` : '')
  ok('never under the ground', low > 0.18, `${low.toFixed(2)} m, ${lowAt}`)
  ok('never inside a drawn house', !inside.length, `${inside.length} ${[...new Set(inside.map((x) => x.split(' at')[0].split(',')[0]))].slice(0, 6).join('; ')}`)
  // Every scan: come down to, along its path, and up again. How high in between?
  const miss = stops.filter((v) => { at(v.u0); const a = rig.now.stop === v, x = rig.pose.dist; at(v.u1); const b = rig.now.stop; at(v.d0); const y = v.over ? rig.pose.dist : x; return !a || b !== v || Math.abs(y - v.in.pose.dist) > 0.02 * y }).map((v) => v.p.id)
  ok('each scan is reached and left', !miss.length, miss.join())
  // A path counts in the scan as it was measured, and turns and grows with it (shift.ts).
  const lying = ([x, y, z], { turn = 0, size = 1 } = {}) => [(x * Math.cos(turn) + z * Math.sin(turn)) * size, y * size, (z * Math.cos(turn) - x * Math.sin(turn)) * size]
  const ends = stops.filter((v) => v.chosen && v.p.scene.path.in).map((v) => v.p.id).filter((id) => {
    const v = rig.stopOf(world.byId.get(id)), path = v.p.scene.path, base = rig.base(v.p)
    return v.p.scene.setting !== undefined ? false : [['in', v.u0], ['out', v.u1]].some(([k, u]) => { at(u); const c = camera.position, e = lying(path[k], v.p.scene.shift), f = shape === 'wide' ? 1 : 1.13, want = [v.p.x + e[0], base + e[1], v.p.z + e[2]]; const off = Math.hypot(c.x - want[0], c.z - want[2]); const l = Array.isArray(path.look?.[0]) ? path.look.at(k === 'in' ? 0 : -1) : path.look ?? v.p.scene.sphere?.c ?? [0, 0, 0]; return off > (f - 1) * Math.hypot(e[0] - l[0], e[1] - l[1], e[2] - l[2]) + 0.05 })
  })
  ok('the chosen paths begin and end where they were set', !ends.length, ends.join())
  // Forwards and backwards by hand, with the filters of the real camera: at rest it is the same picture, and on the way too.
  let off = 0, offAt = ''
  for (let i = 0; i < 400; i++) {
    const u = ((i * 0.618034) % 1) * rig.end
    const a = at(u)
    for (const from of [-1500, 1500]) {
      at(Math.min(rig.end, Math.max(0, u + from)))
      rig.uGoal = u
      for (let k = 0; k < 600 && rig.u !== u; k++) m.step(1 / 60)
      m.step(1 / 60)
      const c = camera.position, d = Math.hypot(c.x - a.v[0], c.y - a.v[1], c.z - a.v[2]) / a.d + Math.abs(rig.u - u) * 1e-3
      if (d > off) { off = d; offAt = name(u) }
    }
  }
  ok('forwards equals backwards', off < 1e-3, `${off.toExponential(1)} ${offAt}`)
  // The wheel as a hand turns it: no picture may be far from the one before.
  let jolt = 0, joltAt = '', n = 0; at(0)
  let pre = camera.position.clone(), beside = 0, spun = 0, az = rig.pose.az
  for (let k = 0; k < 90000 && rig.u < rig.end - 1; k++) {
    if (k % 9 === 0) rig.walk(700)
    const stop = rig.now.stop
    m.step(1 / 60); n++
    if (rig.now.stop) { beside++; if (rig.now.stop === stop) spun = Math.max(spun, Math.abs(Math.atan2(Math.sin(rig.pose.az - az), Math.cos(rig.pose.az - az))) * 60 * 180 / Math.PI) }
    az = rig.pose.az
    const go = camera.position.distanceTo(pre) / rig.pose.dist
    if (go > jolt) { jolt = go; joltAt = name(rig.u) }
    pre.copy(camera.position)
  }
  // Counted for each scan: how many there are is not the camera's doing.
  const each = n / 60 / stops.length
  ok('the wheel leads through all of it', rig.u > rig.end - 2, `${(n / 60).toFixed(0)} s of turning quickly`)
  ok('and is no chore', each < 9 && beside / 60 / stops.length < 4.5, `${each.toFixed(1)} s for each scan with the way to it, ${(beside / 60 / stops.length).toFixed(1)} s of them beside it, ${(rig.end / 700 / stops.length).toFixed(0)} notches`)
  ok('nor does it make dizzy', spun < 72, `at most ${spun.toFixed(0)} degrees in a second round a scan`)
  ok('and is never quicker than one can see', jolt < 0.12, `${(100 * jolt).toFixed(1)}% of the distance in a picture, ${joltAt}`)
  if (verbose) for (const v of stops) console.log(v.p.id.padEnd(30), v.long.toFixed(0).padStart(6), 'from', v.in.pose.dist.toFixed(1), v.pose.dist.toFixed(1), v.out.pose.dist.toFixed(1))
}
process.exit(bad ? 1 : 0)
