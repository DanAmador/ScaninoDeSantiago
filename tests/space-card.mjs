// The real splat in the studio on the graphics card, in one short run:
//   bash ../../polish/gpu.sh node tests/space-card.mjs <http://localhost:port/camino/> <folder for pictures> [place] [phone]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, id = 'drone-0084', phone] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 820 } })
const t0 = Date.now()
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
let bad = 0
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text()) && say(m.type(), m.text().slice(0, 200)))
const js = (f, a) => page.evaluate(f, a)
const shot = async (n) => { await page.screenshot({ path: `${out}/${phone ? 'phone-' : ''}${n}.png` }); say(n) }
const here = (way) => page.waitForFunction((w) => { const l = studio.site.stage?.splats.live.get(studio.now().id); return l?.ready && (!w || l.place.splat.url.includes('way=' + w)) }, way, { timeout: 30000 }).then(() => say('there', way ?? ''), () => { bad++; say('NOT THERE', way ?? '') })
await page.goto(url + `?id=${id}`)
await page.waitForFunction(() => window.studio); await here(); await page.waitForTimeout(3000); await shot('1-visitor')
await js(() => studio.camera.toFree()); await page.waitForTimeout(400); await shot('2-free')
await js(() => studio.camera.home()); await js(() => studio.tell({ frames: true })); await page.waitForTimeout(3000); await shot('3-frames')
await js(() => studio.tell({ raw: true })); await page.waitForTimeout(2500); await shot('4-raw')
await js(() => studio.photos.enter(40)); await page.waitForTimeout(2500); await js(() => studio.tell({ fade: 0 })); await page.waitForTimeout(500); await shot('5-photo-splat')
await js(() => studio.tell({ fade: 1 })); await page.waitForTimeout(300); await shot('6-photo')
await js(() => { studio.photos.leave(); studio.camera.toVisitor(); studio.tell({ raw: false, frames: false }) })
const speed = await js(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (performance.now() - t > 2000 ? r(n / 2) : (n++, requestAnimationFrame(f))); f() }))
say('pictures a second', speed)
const way = await js(() => studio.now().rows.find((r) => r.id === studio.now().id).ways.map((w) => w.way).find((w) => w !== studio.now().way))
if (way) { await js((w) => void studio.show(w), way); await here(way); await page.waitForTimeout(800); await shot('7-other') }
await js(() => void studio.show()); await page.waitForTimeout(6000); await shot('8-online')
await js(() => { void studio.open('luma-fiddler') }); await here(); await page.waitForTimeout(4000); await shot('9-phone-scan')
await js(() => studio.tell({ raw: true })); await page.waitForTimeout(1500); await shot('10-phone-raw')
await js(() => studio.tell({ screen: 'map' })); await page.waitForTimeout(5000); await shot('11-map')
await b.close(); say(bad ? bad + ' WRONG' : 'no page errors'); process.exit(bad ? 1 : 0)
