// The town stands before the camera comes down to it, on the first pass and at both speeds: back to Santiago, back to Muxía, and from the whole route down.
//   VITE_TRY=1 build, served with the 98 scans, then   node tests/coming.mjs <http://localhost:port/> [there|home|down] [speed] [phone]
// speed: scrolling a second, 840 as it walks by itself, 2500 as with a quick hand. SHOTS=<folder and first part of the name> takes pictures on the way,
// and of the same spots once everything stands.
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [, , url, way = 'there', speed = '840', phone] = process.argv, { SHOTS } = process.env
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
// Not by a link to either end: the way there would be ready before it began.
await page.goto(url + (way === 'there' ? '#stage-18' : way === 'home' ? '#luma-carts' : '#stage-10'))
await page.waitForFunction(() => window.camino && !document.querySelector('.ui.early'), null, { timeout: 45000 })
await page.waitForTimeout(3000)
await page.evaluate(async ([way, speed]) => {
  const { rig, towns } = window.camino, L = rig.world.route.length, i = rig.stops.findIndex((v) => v.s > L), [a, b, last] = [rig.stops[i - 1], rig.stops[i], rig.stops.at(-1)]
  const [from, to, at] = way === 'there' ? [a.u0 - 4000, b.u0, b.p] : way === 'home' ? [b.u1 + 200, a.u1, a.p] : [rig.end, last.u1, last.p], dir = Math.sign(to - from), d = way === 'there' ? a.u1 : way === 'home' ? b.u0 : rig.end
  const run = (window.run = { rows: [], hold: 1, at: (h) => (rig.u = rig.uGoal = d + (to - d) * h) })
  rig.u = rig.uGoal = from
  if (way === 'down') await new Promise((f) => setTimeout(f, 3000))
  let t0 = performance.now()
  const f = () => {
    const now = performance.now(), u = rig.u + (dir * speed * Math.min(now - t0, 200)) / 1000
    if (run.hold) rig.u = rig.uGoal = (to - u) * dir < 0 ? to : u
    run.rows.push([(rig.u - d) / (to - d), towns.laid(at.x, at.z), rig.pose.dist, now - t0])
    t0 = now
    requestAnimationFrame(f)
  }
  f()
}, [way, +speed])
const spots = [0.7, 0.8, 0.9]
for (const h of [...spots, 0.999]) {
  await page.waitForFunction((h) => run.rows.at(-1)[0] >= h, h, { timeout: 60000 })
  if (SHOTS && h < 0.99) await page.screenshot({ path: `${SHOTS}-${h}.jpg`, type: 'jpeg', quality: 80 })
}
const rows = await page.evaluate(() => run.rows)
if (SHOTS) for (const h of spots) {
  await page.evaluate((h) => { run.hold = 0; run.at(h) }, h)
  await page.waitForTimeout(4000)
  await page.screenshot({ path: `${SHOTS}-${h}-still.jpg`, type: 'jpeg', quality: 80 })
}
// The top of the way is somewhere in the middle; what counts is the way down from it.
const fly = rows.filter((r) => r[0] >= 0.5), low = fly.find((r) => r[2] < 1200), ms = rows.map((r) => r[3]).sort((a, b) => a - b)
const good = !!low && low[1] > 0.95 && !errors.length
console.log(good ? 'ok  ' : 'FAIL', way, speed, phone ?? 'wide', 'stands:', spots.map((h) => { const r = fly.find((q) => q[0] >= h); return `${h * 100} % ${r[1].toFixed(2)} (${Math.round(r[2])} m off)` }).join(', '), `at 1200 m ${low?.[1].toFixed(2)}`, `| frames ${ms[ms.length >> 1].toFixed(0)} ms, longest ${ms.at(-1).toFixed(0)}`, ...errors)
await browser.close()
process.exit(good ? 0 : 1)
