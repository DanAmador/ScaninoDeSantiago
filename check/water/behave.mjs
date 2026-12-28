// bash gpu.sh node behave.mjs <arrive|slow|hang|live|leak> [phone]   what the water does while things go wrong or change
import { createRequire } from 'node:module'
const W = 'C:/Users/me/Videos/Camino/_work/water', { chromium } = createRequire(W + '/site/package.json')('playwright-core')
const [what, phone] = process.argv.slice(2), S = process.env.SHOTS ?? W + '/out/shots'
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const c = await b.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 720 } })
const p = await c.newPage(); p.on('pageerror', (e) => console.log('PAGE ' + e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 300)))
const go = async (id) => {
  await p.goto('about:blank'); await p.goto(`http://127.0.0.1:5301/open/#${id}`); await p.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 })
  await p.evaluate((id) => camino.rig.enter(camino.world.byId.get(id)), id); await p.addStyleTag({ content: '.ui,.labels,#still,header,footer,nav,aside,main,button{visibility:hidden!important}' })
}
const formed = (id) => p.waitForFunction((h) => camino.splats.formOf(h) > 0.99, id, { timeout: 25000 }).then(() => true, () => false)
const shot = (n) => p.screenshot({ path: `${S}/beh-${n}.jpg`, type: 'jpeg', quality: 88 })
if (what === 'arrive') {
  await go('luma-brunnen'); await formed('luma-brunnen'); await p.waitForTimeout(2500)
  await p.evaluate(() => { const w = camino.waters, o = w.update.bind(w); w.update = (p, l, t, ...a) => { if (window.hold != null) l.fx.t.value = t = window.hold; return o(p, l, t, ...a) || window.hold != null } })
  for (const h of [0.64, 0.7, 0.76, 0.82, 0.88, 0.94]) { await p.evaluate((h) => (window.hold = h), h); await p.waitForTimeout(900); await shot('t' + h) }
}
if (what === 'slow') {
  await go('luma-brunnen'); await formed('luma-brunnen'); await p.waitForTimeout(5000)
  console.log(JSON.stringify(await p.evaluate(async () => {
    const { waters: w } = camino, o = w.tick.bind(w), log = []; const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < 130; i++) o(0.04, 0, 0, 0, 0, 1000); log.push(['full picture, slow', w.on])
    localStorage.setItem('camino-quality', 'light'); return log
  })))
  await go('luma-brunnen'); await formed('luma-brunnen'); await p.waitForTimeout(5000)
  console.log(JSON.stringify(await p.evaluate(() => {
    const w = camino.waters, o = w.tick.bind(w), log = [['light', w.on]]
    for (let i = 0; i < 130; i++) o(0.04, 0, 0, 0, 0, 1000); log.push(['light, slow', w.on])
    w.on = true; w.slow = 0; w.busy = 0; for (let i = 0; i < 90; i++) o(0.04, 0, 0, 0, 0, 1000); log.push(['light, slow only while a scan rises', w.on]); return log
  })))
}
if (what === 'hang') {
  await p.route(/water\.json/, () => {}); const t = Date.now(); await go('luma-brunnen'); console.log('water.json never comes; scan there', await formed('luma-brunnen'), ((Date.now() - t) / 1000).toFixed(1) + ' s')
  await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.route(/water\.json/, (r) => r.fulfill({ status: 404 })); await go('luma-brunnen'); console.log('404; scan there', await formed('luma-brunnen'))
}
if (what === 'live') {
  // What the studio does: the settings of a place change while one looks at it.
  await go('luma-brunnen'); await formed('luma-brunnen'); await p.waitForTimeout(3000)
  for (const [name, kind] of [['colour only', 'look'], ['level', 'where']]) console.log(name, JSON.stringify(await p.evaluate(async (kind) => {
    const { waters: w } = camino, pl = camino.world.byId.get('luma-brunnen'), base = w.listAll(pl.id), gaps = []; let last = performance.now()
    for (let i = 0; i < 60; i++) { pl.scene = { ...pl.scene, water: base.map((q) => (kind === 'look' ? { ...q, waves: 0.5 + i / 60 } : { ...q, level: q.level - i / 600 })) }; await new Promise((r) => requestAnimationFrame(r)); const t = performance.now(); gaps.push(t - last); last = t }
    gaps.sort((a, b) => a - b); return { usual: +gaps[30].toFixed(1), worst: +gaps[59].toFixed(1), textures: camino.gl.info.memory.textures }
  }, kind)))
  await p.evaluate(() => { const pl = camino.world.byId.get('luma-brunnen'); pl.scene = { ...pl.scene, water: [{ kind: 'basin', level: 1, outline: [[]] }, { ...camino.waters.listAll(pl.id)[0], holes: [null] }] } }); await p.waitForTimeout(600); await shot('live-broken')
  await p.evaluate(() => { const pl = camino.world.byId.get('luma-brunnen'); pl.scene = { ...pl.scene, water: [] } }); await p.waitForTimeout(600); await shot('live-none')
}
if (what === 'leak') {
  const mem = () => p.evaluate(() => ({ ...camino.gl.info.memory })); await go('luma-brunnen'); await formed('luma-brunnen')
  for (let i = 0; i < 4; i++) for (const id of ['drone-0098', 'luma-brunnen']) { await p.evaluate((id) => camino.rig.enter(camino.world.byId.get(id)), id); await formed(id); await p.waitForTimeout(1200); if (id[0] === 'l') console.log(i, JSON.stringify(await mem())) }
}
await b.close()
