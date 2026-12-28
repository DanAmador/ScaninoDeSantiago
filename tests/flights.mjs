// Numbers only, on the real land with its real houses, for a computer and a phone: nowhere on the walk does a drawn house stand in the way of the
// camera, however fast somebody scrolls, and nowhere is there a long stretch without a scan. The houses are asked wall by wall, as they are drawn.
//   DATA=<folder of preview.py> node --max-old-space-size=6000 tests/flights.mjs [-v]
import { grounds, land, loadWorld, real, walls } from './load.mjs'
const verbose = process.argv.includes('-v')
let bad = 0
const ok = (what, yes, more = '') => { console.log(yes ? '  ok ' : ' BAD ', what, more); if (!yes) bad++ }
/** As much of the picture as houses close before the lens may fill, and the least metres to a wall. A wall counts as close nearer than half as far
 *  as what is looked at. */
const FULL = 0.5, GRAZE = 0.6
const world = await loadWorld()
const on = await land(world)
const ask = walls(world, on)
const only = process.env.ONLY?.split(',')
for (const [shape, aspect] of [['computer', 1.75], ['phone', 390 / 844]]) {
  const m = await real(world, on, aspect), { rig, camera } = m, { stops, way } = rig, legs = way.legs
  const near = grounds(world, rig)
  rig.part = (eye, at, wide, ...more) => on.towns.part(near().filter((g) => !g.air), eye, at, wide, ...more)
  const name = (u) => { const i = stops.findIndex((v) => u <= v.u1), v = stops[i]; return v && u >= v.u0 ? `${v.p.id} at ${((u - v.u0) / v.long).toFixed(2)}` : `${legs[i < 0 ? legs.length - 1 : i].short ? 'hop' : 'way'} ${stops[(i < 0 ? stops.length : i) - 1]?.p.id ?? 'start'} > ${v?.p.id ?? 'end'} ${v ? (v.u0 - u).toFixed(0) + ' before' : ''} ${i > 0 ? (u - stops[i - 1].u1).toFixed(0) + ' after' : ''}` }
  const drawn = () => {
    const air = near().filter((g) => g.air && g.on)
    const opened = new Map([...on.towns.opened.values()].flatMap(({ spots, k, tall }) => [...on.towns.standing(spots).keys()].map((h) => [h, h.stays ? tall : k])))
    return (h) => (opened.get(h) ?? on.towns.gone.get(h)?.now ?? 0) < 0.6 && !air.some((g) => Math.hypot(h.x - g.x, h.z - g.z) < g.r)
  }
  const long = legs.map((l, i) => [l.u1 - l.u0, `${l.a?.p.id ?? 'start'} > ${l.b?.p.id ?? 'end'}`, l.s1 - l.s0, l.short, i])
  if (verbose) for (const [n, who, s, short] of [...long].sort((a, b) => b[0] - a[0])) console.log(n.toFixed(0).padStart(7), (short ? 'hop' : 'way'), s.toFixed(0).padStart(7), 'm', who)
  const [far] = [...long].sort((a, b) => b[0] - a[0]), back = long.filter((l, i) => legs[i].s1 > world.route.length && legs[i].s0 <= world.route.length), [hop] = long.filter((l) => l[3] && !back.includes(l)).sort((a, b) => b[0] - a[0])
  // To a town the walk goes back to: nothing stands close together there.
  ok(`${shape}: nor is the way back to a town`, back.every((l) => l[0] < 14000), back.map((l) => `${l[0].toFixed(0)} (${l[1]})`).join())
  ok(`${shape}: no stretch without a scan is endless`, far[0] < 19000 && hop[0] < 9000, `at most ${far[0].toFixed(0)} of scrolling (${far[1]}, ${(far[2] / 1000).toFixed(1)} km), between two that stand close together ${hop[0].toFixed(0)} (${hop[1]})`)
  // Each scan stands long enough to be seen, also where hardly anything turns.
  const stood = new Map()
  // A hand that scrolls on and on, quickly, forwards and back again.
  for (const dir of [1, -1]) {
    const spots = []
    let most = 0
    const from = only ? [] : [[0, rig.end]]
    if (only) for (const id of only) { const v = stops.find((q) => q.p.id === id); from.push([Math.max(0, v.u0 - 5000), Math.min(rig.end, v.u1 + 5000)]) }
    for (const [a, b] of from) {
      rig.u = rig.uGoal = dir > 0 ? a : b; rig.rush = 0; rig.put()
      for (let k = 0; k < 60; k++) m.step()
      for (let k = 0; k < 200000 && (dir > 0 ? rig.u < b - 1 : rig.u > a + 1); k++) {
        if (k % 12 === 0) rig.walk(dir * 1400)
        m.step()
        most = Math.max(most, on.towns.gone.size)
        const v = rig.now.stop
        if (v && dir > 0) stood.set(v, (stood.get(v) ?? 0) + 1 / 60)
        if (k % 2 || rig.pose.dist > 700) continue
        const { share, gap } = ask(camera, Math.min(60, Math.max(3, 0.5 * rig.pose.dist)), drawn())
        if (share > FULL || gap < GRAZE) spots.push({ u: rig.u, share, gap, dist: rig.pose.dist })
      }
    }
    ok(`${shape}: room for all houses that step aside`, most < on.towns.aside.uAside.value.length, `${most} at once at the most`)
    if (dir > 0) {
      const brief = [...stood].filter(([v, s]) => s < 3 && !v.p.scene?.path?.seconds && !v.p.scene?.path?.metres).map(([v, s]) => `${v.p.id} ${s.toFixed(1)} s`)
      ok(`${shape}: every scan stands for three seconds at the least`, !brief.length, brief.join(', '))
    }
    const rows = []
    for (const s of spots) { const l = rows.at(-1); const w = name(s.u).split(/ \d| -/)[0]; if (l && l.w === w) { l.n++; l.share = Math.max(l.share, s.share); l.gap = Math.min(l.gap, s.gap) } else rows.push({ w, at: name(s.u), n: 1, share: s.share, gap: s.gap, dist: s.dist }) }
    ok(`${shape}, ${dir > 0 ? 'forwards' : 'backwards'}: no house in the way`, !rows.length, rows.length ? `${spots.length * 2} pictures in ${rows.length} places` : '')
    for (const r of rows) console.log(`       ${(r.n / 30).toFixed(2)} s, ${(100 * r.share).toFixed(0)}% of the picture, ${r.gap.toFixed(1)} m, from ${r.dist.toFixed(0)} m: ${r.at}`)
  }
}
process.exit(bad ? 1 : 0)
