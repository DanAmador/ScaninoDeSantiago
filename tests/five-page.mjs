// The five parts in the panel and in the scene, with real events.
//   CAMINO_SITE=<build of the studio> python -B tests/serve.py 5393 tests/data/five
//   bash ../polish/gpu.sh node tests/five-page.mjs edit|look|more|old|board <place> [phone]     (old: first save clean, walk, haze and dan for it)
// CAMINO_SIMPLE=<simple.json>: the worked-out parts, laid under the places as the server will.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [part, id = 'drone-0062', phone] = process.argv.slice(2)
const S = path.resolve(process.env.OUT ?? 'tests/data/five')
const url = `http://localhost:${process.env.PORT ?? 5393}/camino/`; const file = process.env.CAMINO_SIMPLE ?? 'pipeline/simple.json'
const simple = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).places : {}
fs.mkdirSync(S + '/pics', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(9000)
if (!process.env.PLAIN) await page.route(/data\/journey\.json/, async (q) => {
  const r = await q.fetch(); const j = await r.json()
  for (const p of j.places) if (simple[p.id]) { p.scene = { ...p.scene, ...simple[p.id].scene }; if (p.studio?.base) p.studio.base.scene = { ...p.studio.base.scene, ...simple[p.id].scene } }
  await q.fulfill({ response: r, json: j })
})
const t0 = Date.now(); let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, x = '') => { bad += !good; say(good ? 'ok  ' : 'FAIL', what, JSON.stringify(x)?.slice(0, 400)) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack.slice(0, 900)) })
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 300)))
const js = (f, a) => page.evaluate(f, a)
const pic = async (n) => { await page.screenshot({ path: `${S}/pics/${phone ? 'phone-' : ''}${part}-${id}-${n}.jpg`, type: 'jpeg', quality: 85 }) }
const wait = (ms) => page.waitForTimeout(ms)
const still = () => page.waitForFunction(() => !studio.camera.move.holding()?.busy && !studio.site.stage.rig.flight, null, { polling: 50 }).then(() => wait(900))
const own = () => js(() => { const { drafts, saved, id } = studio.now(); return drafts[id] ?? saved[id] ?? {} })
const cam = () => js(() => { const s = studio.camera.seen(); return [s.eye.toArray(), s.look.toArray()] })
const five = (n) => page.locator(`.five section[data-part="${n}"] h3 button`).click()
const tap = async (sel) => { const l = page.locator(sel).first(); phone ? await l.tap() : await l.click() }
const pull = async (name, dx, dy, how = {}) => {
  const b = await page.locator(`.grip[aria-label="${name}"]`).boundingBox(); const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  if (phone) {
    const c = await page.context().newCDPSession(page); const t = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    await t('touchStart', x, y); for (let i = 1; i <= 8; i++) { await t('touchMove', x + (dx * i) / 8, y + (dy * i) / 8); await wait(16) } if (how.pic) await pic(how.pic); await t('touchEnd')
  } else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 }); await page.mouse.move(x + dx, y + dy, { steps: 5 }); await wait(90); if (how.pic) await pic(how.pic); await page.mouse.up() }
  await wait(150)
}
const ready = () => page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready && studio.camera.scan.ready() && !studio.site.stage.rig.flight, null, { timeout: 60000, polling: 200 })
try {
  if (part !== 'board') { await page.goto(`${url}?id=${id}`); await ready(); await wait(900); say('ready') }
  const m = await import('./five-parts.mjs')
  await m[part]({ page, url, js, ok, pic, wait, still, own, cam, five, tap, pull, say, phone, id, ready })
} catch (e) { bad++; say('STOPPED', String(e.stack).slice(0, 700)); await pic('stopped').catch(() => {}) }
await browser.close()
console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
