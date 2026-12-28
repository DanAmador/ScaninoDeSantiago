// bash gpu.sh node shot.mjs <build> <views.json> <tag> [phone]
// views: [{ id, name, eye:[e,u,s], at:[e,u,s], t?, set?, wait? }] metres around the place, up from its base. `land`: up from the sea instead.
import { createRequire } from 'node:module'; import fs from 'node:fs'
const W = 'C:/Users/me/Videos/Camino/_work/water', { chromium } = createRequire(W + '/site/package.json')('playwright-core')
const [build, file, tag, phone] = process.argv.slice(2), views = JSON.parse(fs.readFileSync(file, 'utf8'))
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 760 } })
if (process.env.STILL) await c.close()
const c2 = process.env.STILL ? await b.newContext({ viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' }) : c
const p = await c2.newPage(), seen = new Set()
const say = (t) => { t = t.slice(0, 1500); if (!seen.has(t)) { seen.add(t); console.log(t) } }
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text()) && say('[' + m.type() + '] ' + m.text())); p.on('pageerror', (e) => say('PAGE ' + e.message))
let last
for (const v of views) {
  if (v.id !== last) {
    await p.goto('about:blank'); await p.goto(`http://127.0.0.1:5301/${build}/#${v.id}`)
    await p.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 }).catch(() => console.log('NOT READY'))
    await p.evaluate(() => { const r = camino.rig, o = r.update.bind(r); r.update = (dt, cam, ...a) => { const x = o(dt, cam, ...a), v = window.view; if (v) { const pl = camino.world.byId.get(v.id), y = v.land ? 0 : r.base(pl), og = a[2]; cam.position.set(pl.x - og.x + v.eye[0], y + v.eye[1], pl.z - og.z + v.eye[2]); cam.clearViewOffset(); cam.fov = v.fov ?? 42; const d = Math.hypot(...v.eye.map((q, i) => q - v.at[i])); cam.near = Math.max(0.04, d * 0.02); cam.lookAt(pl.x - og.x + v.at[0], y + v.at[1], pl.z - og.z + v.at[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld() } return x }
      const l = camino.light, u = l.update.bind(l); l.update = (dt, t, ...a) => u(window.view?.time ? 9 : dt, window.view?.time ? Date.parse(window.view.time) : t, ...a) })
    await p.evaluate((id) => camino.rig.enter(camino.world.byId.get(id)), v.id).catch((e) => say(String(e)))
    await p.addStyleTag({ content: '.ui,.labels,#still,header,footer,nav,aside,main,button{visibility:hidden!important}' })
    await p.waitForFunction((h) => (window.camino?.splats.formOf(h) ?? 1) > 0.99, v.id, { timeout: 20000 }).catch(() => console.log('not formed', v.id))
    last = v.id
  }
  await p.evaluate((v) => { window.view = v; if (v.run) (0, eval)(v.run) }, v); await p.waitForTimeout(v.wait ?? 2500)
  await p.screenshot({ path: `${W}/out/shots/${tag}-${v.name}.jpg`, type: 'jpeg', quality: 90 })
  if (v.ask) console.log(v.name, JSON.stringify(await p.evaluate(v.ask)))
}
await b.close()
