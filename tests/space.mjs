// The 3D side of the studio (world.ts, camera.ts, photos.ts) in Chrome with software drawing and a thinned splat.
//   python tests/serve.py 5251 tests/data/b      (with CAMINO_SITE=<studio build>)
//   node tests/space.mjs http://localhost:5251/camino/ <folder for pictures> <small.spz, see thin.mjs>
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, small, ...more] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const phone = more.includes('phone')
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: 1000, height: 560 } })
const t0 = Date.now()
let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const ok = (what, good, more = '') => { bad += !good; say(good ? 'ok  ' : 'FAIL', what, good ? '' : JSON.stringify(more)) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && say(m.type(), m.text().slice(0, 300)))
page.on('response', (r) => r.status() >= 400 && say(r.status(), r.url()))
const asked = []
await page.route(/\/splat\?/, (r) => { asked.push(new URL(r.request().url()).searchParams.get('way')); return r.fulfill({ body: fs.readFileSync(small), contentType: 'application/octet-stream' }) })
const shot = (n) => page.screenshot({ path: `${out}/${phone ? 'phone-' : ''}${n}.png`, timeout: 60000 })
const js = (f, a) => page.evaluate(f, a)
const until = (f, ms = 90000) => page.waitForFunction(f, null, { timeout: ms, polling: 300 }).then(() => true, () => false)
const frames = () => js(() => new Promise((r) => { let n = 0; const f = () => (++n > 3 ? r() : requestAnimationFrame(f)); f() }))
/** Where the camera is, in metres from the place, and what is on screen. */
const state = () => js(() => {
  const { site, now, get, camera } = studio
  const p = site.world.byId.get(now().id ?? '')
  const s = p && camera.seen()
  return { ...Object.fromEntries(['screen', 'id', 'way', 'camera', 'raw', 'shot'].map((k) => [k, now()[k]])), mode: get().mode, active: get().active, url: location.search + location.hash, eye: s?.eye.toArray(), look: s?.look.toArray(), live: [...(site.stage?.splats.live.values() ?? [])].map((l) => [l.place.id, l.ready, l.form, l.place.splat?.url.slice(-40)]) }
})
const near = (a, b, d) => a && b && Math.hypot(...a.map((v, i) => v - b[i])) < d
const here = '!!studio.site.stage && [...studio.site.stage.splats.live.values()].some((l) => l.place.id === studio.now().id && l.ready)'

await page.goto(url + '?id=drone-0084&way=long')
await page.waitForFunction(() => window.studio?.now().screen === 'place', null, { timeout: 30000 })
say('address', (await state()).url)
ok('a link opens its place', await until(here), await state())
await frames()
let s = await state()
ok('in the version it names (or the recommended one)', s.id === 'drone-0084' && s.mode === 'place' && s.camera === 'visitor' && asked.at(-1) === s.way, [s, asked])
ok('and the address keeps it', s.url === `?way=${s.way}#drone-0084`, s.url)
await page.waitForTimeout(500); await shot('1-link')

// ---- move freely, without a jump
await js(() => studio.camera.toFree()); await frames()
let f = await state()
ok('moving freely starts from the same picture', f.camera === 'free' && near(f.eye, s.eye, 0.5) && near(f.look, s.look, 0.5), [f, s])
await js(() => studio.camera.lookFrom([60, 50, 70], [0, 10, 0])); await frames()
f = await state(); ok('stands where it was told', near(f.eye, [60, 50, 70], 0.01) && near(f.look, [0, 10, 0], 0.01), f)
const real = await js(() => { const { site, camera } = studio; const p = site.world.byId.get('drone-0084'); const c = site.cam.position; return [c.x + site.stage.origin.x - p.x, c.y - site.stage.splats.base(p), c.z + site.stage.origin.z - p.z] })
ok('the drawn camera too', near(real, [60, 50, 70], 0.05), real)
const box = await page.locator('.glass').boundingBox()
const [cx, cy] = [box.x + box.width / 2, phone ? 190 : box.y + box.height / 2]
if (!phone) {
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 120, cy + 10, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(700)
  const d = await state(); ok('dragging turns', !near(d.eye, f.eye, 5) && d.shot === -1, d)
  await page.mouse.wheel(0, -300); await page.waitForTimeout(700)
  const z = await state(); ok('the wheel zooms, and the walk stays put', Math.hypot(...z.eye.map((v, i) => v - z.look[i])) < Math.hypot(...d.eye.map((v, i) => v - d.look[i])) * 0.95 && z.mode === 'place', z)
}
const kept = await js(() => { const c = studio.camera.capture(); return c })
ok('capture gives view and height', kept.high > 1 && kept.eye.length === 3, kept)

// ---- photos
ok('cameras are here', await until('studio.now().shots.length > 100', 20000))
await js(() => studio.tell({ frames: true })); await page.waitForTimeout(4000); await shot('2-frames')
await js(() => studio.photos.everyCamera()); await frames(); await page.waitForTimeout(800); await shot('3-every')
await js(() => studio.photos.enter(40)); ok('photo entered', await until('studio.now().shot === 40'))
await page.waitForTimeout(6000); await shot('4-photo')
const at = await js(() => {
  const { site, now } = studio
  const p = site.world.byId.get('drone-0084')
  const c = site.cam, V = c.position.constructor
  // Worked out again here from the numbers of the place, not with the studio's own group.
  const q = p.transform.rotation, [x, y, z, w] = q, [a, b, d] = now().shots[40].at
  const t = [2 * (y * d - z * b), 2 * (z * a - x * d), 2 * (x * b - y * a)]
  const turned = [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], d + w * t[2] + x * t[1] - y * t[0]]
  const want = turned.map((v, i) => v + p.transform.offset[i])
  return { want, is: [c.position.x + site.stage.origin.x - p.x, c.position.y - site.stage.splats.base(p), c.position.z + site.stage.origin.z - p.z] }
})
ok('the camera stands where the drone was', near(at.want, at.is, 0.05), at)
await js(() => studio.tell({ fade: 0.5 })); await frames(); await shot('5-half')
await page.mouse.click(cx + 40, cy + 60); await frames()
let m = await js(() => studio.now().mark)
ok('a press marks the spot on the photo and the splat', m?.photo?.name && m.photo.x > 0 && m.photo.x < 1, m)
await frames(); await shot('6-mark')
const pin = await js(() => { const el = document.querySelector('.pins .new'); if (!el || el.hidden) return; const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, 0] })
ok('the pin lies where it was pressed', near(pin, [cx + 40, cy + 60, 0], 3), [pin, cx + 40, cy + 60])
// Zooming keeps the point under the pointer.
if (!phone) {
  await page.mouse.move(cx + 40, cy + 60); await page.mouse.wheel(0, -500); await page.waitForTimeout(300); await frames()
  const p2 = await js(() => { const b = document.querySelector('.pins .new').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, 0] })
  ok('zooming keeps the point under the pointer', near(p2, [cx + 40, cy + 60, 0], 3), p2); await shot('6b-zoom')
}
const said = await js(() => studio.photos.here())
ok('a comment would know its photo and view', said.photo && said.view.from.length === 3, said)
if (!phone) await page.keyboard.press('Escape'); await frames(); ok('escape first leaves the comment', (await state()).camera === 'photo')
await page.keyboard.press('ArrowRight'); ok('arrow: next photo', await until('studio.now().shot === 41', 10000), await state())
await page.keyboard.press('Escape'); await frames()
s = await state(); ok('escape leaves the photo and nothing else', s.camera === 'free' && Math.hypot(...s.eye.map((v, i) => v - s.look[i])) < 400 && s.shot === -1 && s.screen === 'place' && s.mode === 'place', s)

// ---- raw
await js(() => studio.camera.toVisitor()); await js(() => studio.camera.home()); await page.waitForTimeout(3500)
await js(() => studio.tell({ raw: true })); await frames(); await page.waitForTimeout(3000); await shot('7-raw')
const raw = await js(() => { const { stage } = studio.site; const l = stage.splats.live.get('drone-0084'); return [stage.terrain.group.parent === null, l.mesh.objectModifiers.length, l.mesh.enableLod, l.mesh.numSplats, stage.splats.fog] })
ok('raw: no land, no rules, every point', raw[0] && raw[1] === 0 && (phone || raw[2] === false) && raw[3] > 20000 && !raw[4], raw)
await js(() => studio.tell({ raw: false })); await frames()
const site_ = await js(() => { const { stage } = studio.site; const l = stage.splats.live.get('drone-0084'); return [!!stage.terrain.group.parent, l.mesh.objectModifiers.length, l.mesh.enableLod ?? null] })
ok('and back', site_[0] && site_[1] === 1 && site_[2] === null, site_)

// ---- another version, from the same spot
await js(() => studio.camera.lookFrom([40, 40, 60], [0, 8, 0])); await frames()
const other = await js(() => studio.now().rows.find((r) => r.id === 'drone-0084').ways.map((w) => w.way).find((w) => w !== studio.now().way))
void js((w) => studio.show(w), other)
ok('another version comes', await until(`studio.site.stage.splats.live.get('drone-0084')?.place.splat.url.includes('way=${other}') && ${here}`), await state())
await frames(); s = await state()
ok('seen from the same spot', s.camera === 'free' && near(s.eye, [40, 40, 60], 1) && asked.at(-1) === other && s.url.includes(other), [s, asked])

// ---- settings
await js(() => studio.draft('drone-0084', { scene: { look: { exposure: 0.8 }, clean: { reach: 60 } } })); await page.waitForTimeout(1200); await frames()
const drawn = await js(() => { const l = studio.site.stage.splats.live.get('drone-0084'); return [l.place.scene?.look.exposure, l.fx.look.value.x, Object.keys(studio.now().drafts)] })
ok('a setting is drawn at once', drawn[0] === 0.8 && drawn[1] > 1.2 && drawn[2][0] === 'drone-0084', drawn)
ok('saved', (await js(() => studio.save('drone-0084'))) === '' && !(await js(() => Object.keys(studio.now().drafts).length)), await js(() => studio.now().saved['drone-0084']))
const wrong = await js(async () => { studio.draft('drone-0084', { scene: { look: { exposure: 9 } } }); return studio.save('drone-0084') })
ok('the laptop refuses in words', /exposure/.test(wrong), wrong)
await js(() => studio.draft('drone-0084', { scene: { look: { exposure: 0.3 } } }))
ok('changes wait for a reload', await js(() => /0\.3/.test(sessionStorage.getItem('camino-studio-drafts'))))

// ---- a comment from the old page
const spot = await js(async () => {
  const p = studio.now().rows.find((r) => r.id === 'drone-0084')
  await studio.photos.openComment({ n: 1, way: studio.now().way, text: 'x', when: '', view: { from: [30, 40, 50], to: [0, 5, 0] } })
  const h = studio.photos.here()
  return h.view
})
ok('an old view comes back the same', near(spot.from, [30, 40, 50], 0.05) && near(spot.to, [0, 5, 0], 0.05), spot)

// ---- on to another place, and away
await js(() => void studio.open('drone-0062')); ok('another place', await until(`studio.now().id === 'drone-0062' && ${here}`), await state())
await page.waitForTimeout(700); await shot('8-other')
if (await js(() => !!studio.site.world.byId.get('drone-0062').studio?.published)) {
  await js(() => void studio.show()); await page.waitForTimeout(1500)
  ok('the one on the site now', await until(here), await state())
  const l = await js(() => { const l = studio.site.stage.splats.live.get('drone-0062'); return [!!l?.mesh?.paged, l?.place.splat.url, studio.now().way ?? null] })
  ok('is the streamed file', l[0] && !/splat\?/.test(l[1]) && l[2] === null, l)
  await page.waitForTimeout(2500); await shot('9-online')
}
await js(() => studio.tell({ screen: 'board' })); await frames()
s = await state(); ok('the board lets go', !s.id && !/way/.test(s.url) && (await js(() => studio.site.stage.terrain.group.parent === null)), s)
await js(() => studio.tell({ screen: 'map' })); await frames()
ok('and the map is back', await js(() => studio.site.stage.terrain.group.parent !== null))
await page.waitForTimeout(6000); await shot('10-map'); s = await state()
ok('the site has its camera again', s.mode !== 'place', s)
await js(() => void studio.open('luma-fiddler')); ok('a phone scan', await until(here), await state())
await js(() => studio.tell({ raw: true })); await page.waitForTimeout(1500); await shot('11-phone-scan')
await js(() => { studio.tell({ raw: false }); for (let i = 0; i < 40; i++) studio.site.stage.rig.zoom(1.2) }); await until("studio.now().screen === 'map'", 30000)
s = await state(); ok('zooming out leads back to the map', s.screen === 'map' && !s.id, s)
await browser.close(); say(bad ? bad + ' WRONG' : 'all good'); process.exit(bad ? 1 : 0)
