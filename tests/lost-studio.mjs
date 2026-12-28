// The picture is taken away in the studio: while two versions are compared (compare), and with changes that are not saved (draft).
//   python tests/serve.py 5291 tests/data-l
//   bash ../polish/gpu.sh node tests/lost-studio.mjs http://localhost:5291/camino/ <folder for pictures> compare|draft [place]
// The camera, the version and the changes must come back. Ends by itself.
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part = 'compare', place = 'drone-0103'] = process.argv.slice(2), t0 = Date.now(), L = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1280, height: 760 } }); p.setDefaultTimeout(20000); p.on('crash', () => L('CRASH')); p.on('load', () => L('loaded')); p.on('pageerror', (e) => L('PAGE ERROR', e?.stack ?? String(e)))
if (/:5230/.test(url)) throw new Error('5230 is the real page')
let bad = 0; const ok = (what, good, x = '') => { bad += !good; L(good ? 'ok  ' : 'FAIL', what, x) }
const ID = place, U = 'test-1-current-recipe'
const inside = () => p.evaluate(() => { const v = studio.versions.inside(); return { main: v.main, held: v.held.length } })
const cam = () => p.evaluate(() => { const c = studio.site.cam; return [...c.matrixWorld.elements].map((v) => +v.toFixed(4)) })
const stands = () => p.waitForFunction((id) => window.studio?.versions.holds(id) && studio.versions.inside().held.some((h) => h.weight === 1 && h.drawn > 0), ID, { timeout: 40000 }).then(() => true, () => false)
await p.goto(`${url}?id=${ID}`); L('stands', await stands()); await p.waitForTimeout(1500)
if (part === 'compare') { await p.locator('.strip button', { hasText: 'Usual training' }).first().click(); await p.waitForTimeout(3500); await p.evaluate(() => studio.versions.hold(0.5)) }
// A change that is not saved, and a view of one's own.
const drafts = () => p.evaluate((id) => JSON.stringify(studio.now().drafts[id] ?? null), ID), look = 0.6
if (part === 'draft') { await p.evaluate(([id, v]) => studio.draft(id, { scene: { look: { exposure: v } } }), [ID, look]); await p.mouse.move(640, 300); await p.mouse.down(); await p.mouse.move(740, 320, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(2500) }
await p.waitForTimeout(300); const was = await inside(), d0 = await drafts(); L('not saved', d0); const c0 = await cam(); L('before', JSON.stringify(await inside()), p.url().split('?')[1])
for (let n = 1; n <= 3 && Date.now() - t0 < 60000; n++) {
  await p.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.getContext('webgl2')).find((g) => g && !g.isContextLost())?.getExtension('WEBGL_lose_context').loseContext())
  await p.waitForTimeout(2500); const r = p.locator('.rest .primary'); await p.waitForTimeout(1000)
  if (await r.count()) { await p.screenshot({ path: `${out}/${part}-rest-${n}.jpg`, type: 'jpeg', quality: 80 }); L('rests, pressed'); await r.click() }
  const up = await stands(); await p.waitForTimeout(1500); const c = up ? await cam() : []
  const off = up ? Math.max(...c.map((v, i) => Math.abs(v - c0[i]))) : 99, now = up ? await inside() : {}
  ok(`loss ${n}: it stands again, with the same version`, up && now.main === was.main, now.main); ok('the camera did not move', off < 0.02, off.toFixed(3)); ok('what was not saved is still there', (await drafts()) === d0)
  await p.screenshot({ path: `${out}/${part}-${n}.jpg`, type: 'jpeg', quality: 80 })
}
L(bad ? bad + ' FAIL' : 'all good'); await b.close(); process.exit(bad ? 1 : 0)
