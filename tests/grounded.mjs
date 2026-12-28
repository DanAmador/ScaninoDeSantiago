// Does everything stand on the land that is drawn? Numbers only, no browser: around every scan (60 m) the height of path, grass, trees, houses and
// their shade against the land on the screen, the step at the edge of a patch, and whether something grows where a scan shows its own ground.
// --late: the shoreline comes when all stands already, as on a slow line, and then the finer land again; the worst figure of any picture on the way.
//   node --max-old-space-size=5000 tests/grounded.mjs [id ...] [--part=1/3] [--json=<file>] [--form=0.5] [--close] [--phone] [--late]
import fs from 'node:fs'
import { page } from './stand.mjs'
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}`))?.split('=')[1]
const { prepare, stand, measure, climbs, late } = page
const kit = await prepare()
const names = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const [part, parts] = (arg('part') ?? '1/1').split('/').map(Number)
const all = kit.stops.filter((p, i) => (names.length ? names.includes(p.id) : i % parts === part - 1))
/** Metres that something may be off, for each kind of thing. The path lies across the pebbles and kerbs of a scan with a corner every 40 cm: 98 of
 *  100 points have to fit, and it is drawn 35 cm nearer to the eye so that a kerb does not cut it. The edge of a patch is over 40 m from the scan. */
const MOST = { height: 0.05, edge: 0.15, path: 0.35, grass: 0.12, trees: 0.05, houses: 0.13, walls: 0.02, shade: 0.05, 'grass in the scan': 0.36, 'trees in the scan': 0.13, 'trees in the outline': 0.5, water: 2.1 }
const wrong = (g) => Math.abs(g.worst) > MOST[g.kind] || (g.kind === 'path' && g.most > (process.argv.includes('--late') ? 0.12 : 0.05))
let bad = 0
// climbs() leaves out the water that the shader does not draw either.
const shader = fs.readFileSync(new URL('../site/src/world/terrain.ts', import.meta.url), 'utf8')
if (!shader.includes('max(smoothstep(0.22, 0.34, bay), bank) * smoothstep(1.0, 1.8, vH)')) { bad++; console.log(' BAD  water ends at a bank by another rule now: change climbs() in grounded-page.ts too') }
const result = {}
for (const p of all) {
  const s = await stand(kit, p, { form: Number(arg('form') ?? 1), close: process.argv.includes('--close') })
  const gaps = process.argv.includes('--late') ? late(kit, s, p) : [...measure(kit, s), climbs(kit, p, s.o)]
  s.dispose()
  result[p.id] = gaps
  const off = gaps.filter(wrong)
  if (off.length) bad++
  console.log(off.length ? ' BAD ' : '  ok ', p.id.padEnd(38), gaps.map((g) => `${g.kind} ${g.worst.toFixed(2)}${g.kind === 'path' ? ` (98 %: ${g.most.toFixed(2)})` : ''}${process.argv.includes('--where') ? ` @${g.at.map(Math.round)}${g.when ? ' ' + g.when : ''}` : ''}`).join('  '), s.took.length ? `  moving ${s.took.sort((a, b) => a - b)[s.took.length >> 1].toFixed(1)} ms` : '')
}
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(result))
console.log(`${Math.max(0, all.length - bad)} of ${all.length} scans: all stands on the land`)
process.exit(bad ? 1 : 0)
