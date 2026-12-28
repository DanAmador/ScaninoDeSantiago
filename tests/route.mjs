// The real page along the whole route, there and back, checked in every frame: the camera is never in a scan, a house or
// the ground, no part of the land is taken away, and nothing but the walk is on. walk.mjs does the same with numbers only.
//   node tests/route.mjs <address of a build with window.camino> [part 0..7] [phone]
import { createRequire } from 'node:module'
const { chromium } = createRequire(new URL('../site/package.json', import.meta.url))('playwright-core')
const [url, part, phone] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 760 } })).newPage()
let errors = 0
page.on('pageerror', (e) => { errors++; console.log('PAGE ERROR', e.message) })
await page.goto(url)
await page.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 })
let bad = 0
for (const k of part === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [+part]) {
  const r = await page.evaluate(async (k) => {
    const c = camino, rig = c.rig, end = rig.way.end, a = (end * k) / 8, b = (end * (k + 1)) / 8
    const out = { frames: 0, scan: {}, house: {}, ground: 0, room: 0, land: 0, mode: 0, nearest: 1e9, lowest: 1e9 }
    c.set({ mode: 'path', playing: false, title: undefined })
    rig.flight = undefined
    for (const dir of [1, -1]) {
      rig.u = rig.uGoal = dir > 0 ? a : b; rig.put()
      await new Promise((r) => setTimeout(r, 1500))
      while (dir > 0 ? rig.u < b - 1 : rig.u > a + 1) {
        // Slowly at the scans, quickly between them.
        rig.u = rig.uGoal = Math.min(b, Math.max(a, rig.u + dir * (rig.now.stop ? 400 : rig.near > 0.4 ? 110 : 260))); rig.put()
        await new Promise((r) => requestAnimationFrame(r))
        const g = c.camera.position, x = g.x + c.origin.x, z = g.z + c.origin.z
        out.frames++
        for (const q of rig.stops) {
          const d = Math.hypot(x - q.p.x - q.shape.focus[0], z - q.p.z - q.shape.focus[2])
          if (d < q.shape.edge && g.y < rig.base(q.p) + q.shape.tall * 1.1) out.scan[q.p.id] = (out.scan[q.p.id] ?? 0) + 1
        }
        if (rig.pose.dist < 900 && g.y < c.towns.roof(x, z) - 0.3) { const n = rig.now.by?.p.id ?? 'between'; out.house[n] = (out.house[n] ?? 0) + 1 }
        const over = g.y - c.terrain.height(x, z) * c.U.uExag.value
        out.lowest = Math.min(out.lowest, over); out.nearest = Math.min(out.nearest, rig.pose.dist)
        if (over < 0) out.ground++
        if (c.U.uRoom.value > 0) out.room++
        if (!c.terrain.group.visible) out.land++
        if (c.get().mode !== 'path') out.mode++
      }
    }
    return out
  }, k)
  if (Object.keys(r.scan).length || Object.values(r.house).some((n) => n > 20) || // a house needs a moment to step aside
     r.ground || r.room || r.land || r.mode) bad++
  console.log(k, JSON.stringify(r))
}
await browser.close()
console.log(bad || errors ? 'BAD' : 'all fine'); process.exit(bad || errors ? 1 : 0)
