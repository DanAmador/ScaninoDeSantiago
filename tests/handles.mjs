// The handles in the scene, with real events.
//   python tests/serve.py 5291 tests/data/h
//   bash ../polish/gpu.sh node tests/handles.mjs http://localhost:5291/camino/ <folder for pictures> <part> [place, drone-0084] [phone]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, id = 'drone-0084', phone] = process.argv.slice(2)
if (/:5230/.test(url)) throw new Error('5230 is the real page')
fs.mkdirSync(out, { recursive: true })
// Every run begins with the same copy of the settings.
if (!process.env.KEEP && /tests\/handles\.mjs/.test(process.argv[1].replaceAll('\\', '/'))) fs.copyFileSync('tests/data/m/scenes.json', 'tests/data/h/scenes.json')
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.SOFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(process.env.SOFT ? 60000 : 9000)
// SOFT=tests/data/small.spz: without the graphics card, with a small splat. For the look of the panel and for what is saved, not for speed.
if (process.env.SOFT) await page.route(/\/splat\?/, (q) => q.fulfill({ body: fs.readFileSync(process.env.SOFT), contentType: 'application/octet-stream' }))
// RAD=<file>: the light file of the place comes from here, as compress.py made it for visitors.
if (process.env.RAD) await page.route(/\.rad(\?|$)/, (q) => { const url = q.request().url(); if (!url.includes(id + '.rad')) return q.continue(); const b = fs.readFileSync(process.env.RAD), m = /bytes=(\d+)-(\d*)/.exec(q.request().headers().range ?? ''); return m ? q.fulfill({ status: 206, body: b.subarray(+m[1], m[2] ? +m[2] + 1 : b.length), headers: { 'content-range': `bytes ${m[1]}-${m[2] ? Math.min(+m[2], b.length - 1) : b.length - 1}/${b.length}`, 'accept-ranges': 'bytes', 'content-type': 'application/octet-stream' } }) : q.fulfill({ body: b }) })
const t0 = Date.now(); let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const r = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r(x)])) : v)
const ok = (what, good, x = '') => { bad += !good; say(good ? 'ok  ' : 'FAIL', what, JSON.stringify(r(x))) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack.slice(0, 900)) })
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 300)))
const js = (f, a) => page.evaluate(f, a)
const pic = async (n) => { await page.screenshot({ path: `${out}/${phone ? 'phone-' : ''}${part}-${id}-${n}.jpg`, type: 'jpeg', quality: 88 }); say('picture', n) }
const wait = (ms) => page.waitForTimeout(ms)
const still = () => page.waitForFunction(() => !studio.camera.move.holding()?.busy && !studio.site.stage.rig.flight, null, { polling: 50 }).then(() => wait(150))
const own = () => js(() => { const { drafts, saved, id } = studio.now(); return drafts[id] ?? saved[id] ?? {} })
const cam = () => js(() => { const c = studio.site.cam; c.updateMatrixWorld(); return [...c.position.clone().applyMatrix4(studio.camera.scan.toPlace()).toArray(), ...c.quaternion.toArray()] })
const box = (sel) => page.locator(sel).first().boundingBox()
const mid = async (sel) => { const b = await box(sel); return [b.x + b.width / 2, b.y + b.height / 2] }
const pull = async (name, dx, dy, how = {}) => { const [x, y] = await mid(`.grip[aria-label="${name}"]`); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 }); await page.mouse.move(x + dx, y + dy, { steps: 5 }); await wait(90); if (how.pic) await pic(how.pic); if (how.esc) { await page.keyboard.press('Escape'); await wait(60) } await page.mouse.up(); await wait(120); return [x + dx, y + dy] }
const frameTimes = (ms) => js((ms) => new Promise((done) => { const l = []; let last = performance.now(), t0 = last; const f = () => { const t = performance.now(); l.push(t - last); last = t; t - t0 > ms ? (l.sort((a, b) => a - b), done({ middle: l[l.length >> 1], p95: l[Math.floor(l.length * 0.95)], n: l.length })) : requestAnimationFrame(f) }; requestAnimationFrame(f) }), ms)
const group = (n) => page.locator('.fold h3 button', { hasText: n }).click()
const line = (n) => page.locator('.line .head', { has: page.locator(`span:text-is("${n}")`) }).click()
try {
  await page.goto(`${url}?id=${id}`)
  await page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready && studio.camera.scan.ready() && !studio.site.stage.rig.flight, null, { timeout: process.env.SOFT ? 240000 : 70000, polling: 200 })
  await wait(700); say('ready')
  const parts = { ...(await import('./handles-parts.mjs')), ...(await import('./clean-parts.mjs')), ...(await import('./fixes-parts.mjs')), ...(await import('./water-parts.mjs')), ...(await import('./find-parts.mjs')) }
  await parts[part]({ page, js, ok, pic, wait, still, own, cam, box, mid, pull, frameTimes, group, line, say, phone, id })
} catch (e) { bad++; say('STOPPED', String(e.stack).slice(0, 700)); await pic('stopped').catch(() => {}) }
await browser.close()
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
