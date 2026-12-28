// Proof of the change from one version to another, with the real scans: one short run on the graphics card.
//   bash ../polish/gpu.sh node tests/morph.mjs <http://localhost:5281/camino/> <folder for pictures>
// Compares ways of drawing the middle, and measures light, cover and camera on the way.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, id = 'drone-0103', A = 'test-3-20k-steps', B = 'test-1-current-recipe', C = 'test-2-3M-splats-20k-steps'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(30000)
const t0 = Date.now()
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
page.on('pageerror', (e) => log('PAGE ERROR', e.stack))
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log(m.type(), m.text().slice(0, 300)))
const pic = (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: 1080, height: 900 } })
try {
  await page.goto(`${url}?id=${id}&way=${A}`)
  await page.waitForFunction((id) => window.studio?.versions.holds(id) && studio.versions.inside().held[0]?.drawn > 0, id, { timeout: 60000 })
  log('first one stands')
  await page.evaluate(() => {
    const s = studio.site.stage.splats.group.parent
    const c = Object.assign(document.createElement('canvas'), { width: 180, height: 150 })
    const x = c.getContext('2d', { willReadFrequently: true })
    const old = s.onAfterRender
    window.seen = []
    window.last = {}
    s.onAfterRender = (gl, ...r) => {
      old(gl, ...r)
      if (gl.getRenderTarget()) return
      x.drawImage(gl.domElement, 0, 0, 180, 150)
      const d = x.getImageData(0, 0, 180, 150).data
      let light = 0, bare = 0
      for (let i = 0; i < d.length; i += 4) { light += d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1; bare += Math.abs(d[i] - 255) + d[i + 1] + Math.abs(d[i + 2] - 255) < 90 }
      const cam = studio.site.cam
      const v = studio.versions.inside()
      window.last = { t: performance.now(), light: +(light / d.length * 4).toFixed(2), bare: +(bare / d.length * 400).toFixed(3), cam: [...cam.matrixWorld.elements, ...cam.projectionMatrix.elements], main: v.main, w: v.held.map((h) => +h.weight.toFixed(3)), drawn: v.held.map((h) => h.drawn) }
      if (window.rec) window.seen.push(window.last)
    }
  })
  await page.waitForTimeout(2500)
  // Metres of ground to look at: from closer than the arrival, moving freely.
  const cam0 = await page.evaluate(() => last.cam)
  const turnTo = async (way) => {
    const t = Date.now()
    await page.evaluate((w) => { seen = []; rec = true; studio.show(w) }, way)
    await page.waitForFunction((w) => { const v = studio.versions.inside(); return v.main === w && !v.goal && !v.next }, way, { timeout: 60000 })
    await page.waitForTimeout(300)
    const s = await page.evaluate(() => { rec = false; return seen })
    const light = s.map((q) => q.light)
    const gaps = s.slice(1).map((q, i) => q.t - s[i].t)
    const mid = s.filter((q) => q.w.filter((w) => w > 0.02 && w < 0.98).length > 1)
    log(`to ${way}: ${Date.now() - t} ms in all, ${s.length} frames, ${mid.length} between, light ${Math.min(...light)} to ${Math.max(...light)}, ends ${light[0]} ${light.at(-1)}; shares always one: ${s.every((q) => Math.abs(q.w.reduce((a, b) => a + b, 0) - 1) < 0.003)}; camera moved ${Math.max(...s.map((q) => Math.max(...q.cam.map((c, i) => Math.abs(c - cam0[i])))))}; longest frame ${Math.max(...gaps).toFixed(0)} ms, usual ${gaps.sort((a, b) => a - b)[gaps.length >> 1].toFixed(0)} ms`)
  }
  await turnTo(B)
  await turnTo(A)
  await turnTo(B)
  await turnTo(C)
  await turnTo(B)
  log('kept', JSON.stringify(await page.evaluate(() => [studio.versions.inside().held, performance.memory.usedJSHeapSize / 1e6 | 0])))
  // The middle, drawn in different ways
  const kinds = {
    share: null,
    fade: ['fragmentShader', 'if (part < 1.0) rgba.a = 1.0 - pow(max(1.0 - rgba.a, 0.002), part);', 'rgba.a *= part;'],
    dissolve: ['vertexShader', 'if (vWay.x <= 0.0 &&', 'vWay.x = fract(sin(float(splatIndex) * 0.7131) * 43758.5453) < vWay.x ? 1.0 : 0.0;\n if (vWay.x <= 0.0 &&'],
    shrink: ['vertexShader', 'mat3 RS = scaleQuaternionToMatrix(scales,', 'scales *= sqrt(vWay.x); vWay.x = 1.0; mat3 RS = scaleQuaternionToMatrix(scales,'],
  }
  await page.evaluate(() => { const m = studio.site.stage.splats.spark.material; window.was = { vertexShader: m.vertexShader, fragmentShader: m.fragmentShader } })
  for (const bare of [false, true]) {
    if (bare) await page.evaluate(() => {
      const w = studio.site.stage; const s = w.splats.group.parent
      window.gone = [w.terrain.group, w.towns.group, w.ribbon.group, w.markers.group, w.sky]
      for (const o of gone) s.remove(o)
      s.background = new (studio.site.cam.position.constructor.prototype.isVector3 ? Object : Object)()
    }).catch(() => {})
    if (bare) await page.evaluate(() => { const s = studio.site.stage.splats.group.parent; const c = studio.site.stage.terrain.tint; s.background = null; studio.site.gl.setClearColor(0xff00ff, 1) })
    for (const [name, swap] of Object.entries(kinds)) {
      const ok = await page.evaluate((swap) => {
        const m = studio.site.stage.splats.spark.material
        Object.assign(m, was)
        if (swap) { if (m[swap[0]].split(swap[1]).length !== 2) return false; m[swap[0]] = m[swap[0]].replace(swap[1], () => swap[2]) }
        m.needsUpdate = true
        return true
      }, swap)
      if (!ok) { log('cannot swap', name); continue }
      const row = []
      for (const at of [0, 0.25, 0.5, 0.75, 1]) {
        await page.evaluate((v) => studio.versions.hold(v), at)
        await page.waitForTimeout(120)
        const l = await page.evaluate(() => last)
        row.push(bare ? l.bare : l.light)
        if (!bare && at === 0.5) await pic(`mid-${name}`)
        if (!bare && name === 'share' && at % 1 === 0) await pic(at ? 'end-B' : 'end-A')
      }
      log(bare ? 'share of the picture without splats, %' : 'light', name, row.join(' '))
    }
  }
} catch (e) { log('STOPPED', e.message.split('\n')[0], JSON.stringify(await page.evaluate(() => studio.versions.inside()).catch(() => ''))); await pic('stopped') }
await browser.close()
