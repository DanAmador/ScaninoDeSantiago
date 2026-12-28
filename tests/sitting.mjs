// Small pictures are taken unseen: while they are, nothing may flicker on screen.
//   bash ../polish/gpu.sh node tests/sitting.mjs <http://localhost:5281/camino/>
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
let bad = 0; page.on('pageerror', (e) => { bad++; console.log(e.stack) })
await page.goto(process.argv[2] + '?id=drone-0103')
await page.waitForFunction(() => window.studio?.versions.inside().held.filter((h) => h.state === 'ready').length >= 2, null, { timeout: 60000 })
const r = await page.evaluate(() => new Promise((done) => {
  const c = Object.assign(document.createElement('canvas'), { width: 96, height: 60 }).getContext('2d', { willReadFrequently: true })
  const V = studio.versions; const count = () => Object.values(V.useVersions.getState().pictures).filter((p) => p.view && p.view === V.useVersions.getState().view).length
  let was; let bright = 0; const steps = []; const start = performance.now(); let n0; let slow = 0; let last = start
  // Asked for after the site's own callback, so it sees what the screen gets
  const f = (t) => {
    c.drawImage(studio.site.gl.domElement, 0, 0, 96, 60); const d = c.getImageData(0, 0, 96, 60).data
    const n = count(); bright = Math.max(bright, d.reduce((a, b, i) => a + (i % 4 < 3 ? b : 0), 0) / d.length); n0 ??= n
    if (was) { let s = 0; for (let i = 0; i < d.length; i++) s += Math.abs(d[i] - was[i]); steps.push([s / d.length, n]); slow = Math.max(slow, t - last) }
    was = d; last = t
    if (t - start < 25000) requestAnimationFrame(f); else done({ bright, frames: steps.length, pictures: [n0, n], most: Math.max(...steps.map((x) => x[0])), whenTaken: steps.filter((x, i) => i && x[1] !== steps[i - 1][1]).map((x) => +x[0].toFixed(3)), slow: Math.round(slow) })
  }
  requestAnimationFrame(f)
}))
console.log(JSON.stringify(r)); if (!(r.pictures[1] >= 3) || r.most > 1.5 || !(r.bright > 20)) { bad++; console.log('FAIL') }
await browser.close(); console.log(bad ? 'WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
