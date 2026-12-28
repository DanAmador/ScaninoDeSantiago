// A phone has space for two scans. Halfway between two rooms of one building it is those two, whichever way one came, and the picture is the same.
//   VITE_TRY=1 build, served with the 98 scans, then   node tests/between.mjs <http://localhost:port/> [wide]
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [, , url, wide] = process.argv
if (!url) { console.error('node tests/between.mjs <http://localhost:port/> [wide]'); process.exit(2) }
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await b.newPage(wide ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const errors = [], pictures = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(url + '#luma-gallego-boats')
await page.waitForFunction(() => window.camino?.rig?.stops?.length && camino.splats.live.size, null, { timeout: 30000 })
// The flight there has to be over, and the name of the chapter gone.
await page.waitForFunction(() => !camino.rig.flight && document.querySelector('canvas'), null, { timeout: 30000 })
await page.waitForTimeout(7000)
let bad = 0
for (const i of [0, 1, 2, 3]) {
  const seen = []
  for (const dir of [1, -1]) {
    await page.evaluate(async ([i, dir]) => {
      const { rig } = camino, id = rig.stops.find((v) => v.p.of?.spot && v.p.of.rooms.length > 1).p.of.id, v = rig.stops.filter((q) => q.p.of?.id === id), [a, z] = [v[i].u1, v[i + 1].u0]
      const go = (u) => (rig.u = rig.uGoal = u)
      go(dir > 0 ? a - 600 : z + 600); await new Promise((f) => setTimeout(f, 1500))
      const from = rig.u, to = (a + z) / 2, t0 = performance.now()
      await new Promise((f) => { const g = () => { const k = Math.min(1, (performance.now() - t0) / 1200); go(from + (to - from) * k); k < 1 ? requestAnimationFrame(g) : f() }; g() })
    }, [i, dir])
    await page.waitForTimeout(3000)
    seen.push(await page.evaluate(() => [...camino.splats.live].filter(([, l]) => l.mesh).map(([id]) => id).sort().join(' and ')))
    pictures.push((await page.screenshot()).toString('base64'))
  }
  const differs = await page.evaluate(async (P) => {
    const [a, b] = await Promise.all(P.map(async (q) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + q)).blob()), g = new OffscreenCanvas(im.width, im.height).getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data }))
    let n = 0
    for (let k = 0; k < a.length; k += 4) if (Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2])) > 24) n++
    return (400 * n) / a.length
  }, pictures.slice(-2))
  const yes = (wide || seen[0] === seen[1]) && differs < 2
  if (!yes) bad++
  console.log(yes ? '  ok ' : ' BAD ', `way ${i + 1} of 4: ${seen[0]}${seen[0] === seen[1] ? '' : `, backwards ${seen[1]}`}; ${differs.toFixed(2)} % of the picture differs`)
}
if (errors.length) { bad++; console.log(' BAD  page errors', errors.slice(0, 3)) }
await b.close()
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
