// Moving around a splat with real pointer, wheel, touch and key events, measured on the drawn camera.
//   python tests/serve.py 5291 tests/data/m
//   bash ../polish/gpu.sh node tests/move.mjs http://localhost:5291/camino/ <folder for pictures> mouse|pad|keys|stay|views|touch|any [place, drone-0084] [soft small.spz]
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, id = 'drone-0084', soft, small] = process.argv.slice(2)
if (/:5230/.test(url)) throw new Error('5230 is the real page')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const phone = part === 'touch'
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: soft ? 1 : 2 } : { viewport: soft ? { width: 1000, height: 560 } : { width: 1440, height: 900 } })
// What the picture shows, and who moves it: behind one button now.
const menu = async (n) => { if (!(await page.$('.tools .menu > div'))) await page.click('.tools .menu > button'); await page.click(`.tools .menu button[aria-label="${n}"]`); await page.click('.tools .menu > button') }
const reset = async () => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Reset view")') }
page.setDefaultTimeout(soft ? 60000 : 12000)
const t0 = Date.now(); let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a)
const r = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r(x)])) : v)
const ok = (what, good, x = '') => { bad += !good; say(good ? 'ok  ' : 'FAIL', what, JSON.stringify(r(x))) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack) })
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 200)))
if (small) await page.route(/\/splat\?/, (q) => q.fulfill({ body: fs.readFileSync(small), contentType: 'application/octet-stream' }))
const js = (f, a) => page.evaluate(f, a)
const pic = async (n) => { await page.screenshot({ path: `${out}/${part}${part === 'any' ? '-' + id : ''}-${n}.jpg`, type: 'jpeg', quality: 86 }); say('picture', n) }
const cdp = await page.context().newCDPSession(page)
const wait = (ms) => page.waitForTimeout(ms)
const stop = () => page.waitForFunction(() => !studio.camera.move.holding().busy && !studio.site.stage.rig.flight, null, { polling: 50 }).then(() => wait(120))
/** Writes down every drawn picture: camera, spot on screen, and how long the frame took. */
const watch = () => js(() => {
  const { site, camera } = studio, V = site.cam.position.constructor, log = (window.log = [])
  const n = (window.logs = (window.logs ?? 0) + 1); let last = performance.now()
  const f = () => { if (window.logs !== n) return
    const g = camera.move.holding(), c = site.cam, t = performance.now(), b = site.gl.domElement.getBoundingClientRect(), s = g?.spot
    const eye = c.position.toArray(), dir = c.getWorldDirection(new V()).toArray(); let on
    if (s) { const v = camera.scan.world(s).project(c); on = [b.x + (v.x + 1) / 2 * b.width, b.y + (1 - v.y) / 2 * b.height] }
    log.push({ t, dt: t - last, eye, dir, on, spot: s?.toArray(), up: new V(0, 1, 0).applyQuaternion(c.quaternion).y, high: camera.move.body.at.y - camera.scan.floor(camera.move.body.at) }); last = t; requestAnimationFrame(f) }
  requestAnimationFrame(f)
})
const seen = () => js(() => window.log)
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
/** In metres from the place: if the scan is set down a little higher, the camera has to go with it. */
const cam = () => js(() => { const c = studio.site.cam; c.updateMatrixWorld(); return [...c.position.clone().applyMatrix4(studio.camera.scan.toPlace()).toArray(), ...c.quaternion.toArray(), c.fov] })
const same = (a, b, d = 1e-3) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) < d
const state = () => js(() => ({ camera: studio.now().camera, guest: studio.now().guest, mode: studio.get().mode, screen: studio.now().screen, zoom: visualViewport.scale, back: studio.camera.move.useViews.getState().back }))
const pick = (x, y) => js(([x, y]) => { const b = studio.site.gl.domElement.getBoundingClientRect(); const p = studio.camera.scan.spot({ x: ((x - b.x) / b.width) * 2 - 1, y: 1 - ((y - b.y) / b.height) * 2 }); return p?.toArray() }, [x, y])
const stand = async (eye, look) => { await js(([e, l]) => studio.camera.lookFrom(e, l), [eye, look]); await js(() => new Promise((r) => { let n = 0; const f = () => (++n > 4 ? r() : requestAnimationFrame(f)); f() })); await wait(200) }
const box = await (async () => {
  await page.goto(`${url}?id=${id}`)
  await page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready && studio.camera.scan.ready() && !studio.site.stage.rig.flight, null, { timeout: 80000, polling: 200 })
  await wait(400); say('ready')
  return js(() => { const b = document.querySelector('.glass').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })
})()
const M = { x: box.x + box.w * 0.5, y: box.y + box.h * (phone ? 0.3 : 0.55) }
const wheel = (x, y, dx, dy, modifiers = 0) => cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, modifiers })
try {
  await pic('0-arrived'); await watch()
  if (part === 'mouse') {
    // ---- the first touch takes the camera without a jump
    const a = await cam(); await page.mouse.move(M.x, M.y); await page.mouse.down(); await wait(80)
    ok('touching the picture moves nothing', same(a, await cam(), 2e-3), [a, await cam()])
    await page.mouse.move(M.x + 5, M.y, { steps: 2 }); await wait(80); const b = await cam()
    ok('and beginning to turn does not jump', dist(a.slice(0, 3), b.slice(0, 3)) < 1.5, dist(a.slice(0, 3), b.slice(0, 3)))
    // ---- turning
    const spot = (await js(() => studio.camera.move.holding().spot.toArray())); const [sx, sy] = (await seen()).at(-1).on
    ok('the turning point is under the pointer', Math.hypot(sx - M.x, sy - M.y) < 6, [sx - M.x, sy - M.y])
    await js(() => void (window.log.length = 0)); await page.mouse.move(M.x + 260, M.y - 60, { steps: 30 }); await wait(50); await pic('1-turning')
    let l = (await seen()).filter((q) => q.on)
    ok('while turning it stays on its dot', Math.max(...l.map((q) => Math.hypot(q.on[0] - sx, q.on[1] - sy))) < 1, Math.max(...l.map((q) => Math.hypot(q.on[0] - sx, q.on[1] - sy))))
    ok('and is the same spot all the time', l.every((q) => dist(q.spot, spot) < 1e-6)); ok('it has turned', dist(l[0].eye, l.at(-1).eye) > 5, dist(l[0].eye, l.at(-1).eye))
    await page.mouse.up(); await stop(); l = await seen()
    const speed = l.slice(1).map((q, i) => dist(q.dir, l[i].dir)); ok('no step at letting go', Math.max(...speed) < 0.25, Math.max(...speed))
    say('frames', l.length, 'middle', r(l.map((q) => q.dt).sort((x, y) => x - y)[l.length >> 1]), 'ms')
    // ---- choosing other spots changes nothing
    const c0 = await cam(); let worst = 0
    for (const [x, y] of [[0.2, 0.7], [0.8, 0.5], [0.5, 0.05], [0.35, 0.85]]) { await page.mouse.move(box.x + box.w * x, box.y + box.h * y); await page.mouse.down({ button: 'right' }); await page.mouse.move(box.x + box.w * x + 5, box.y + box.h * y); await page.mouse.move(box.x + box.w * x + 6, box.y + box.h * y); await wait(60); await page.mouse.move(box.x + box.w * x + 5, box.y + box.h * y); await wait(120); await page.mouse.up({ button: 'right' }); await stop(); const c = await cam(); worst = Math.max(worst, dist(c0.slice(0, 3), c.slice(0, 3))) }
    ok('taking hold in four other places, also of the sky, moves nothing', worst < 0.4, worst)
    // ---- panning with the right button and with Shift
    for (const [name, button, shift] of [['right button', 'right', false], ['Shift and left', 'left', true]]) {
      await stand([70, 60, 80], [0, 8, 0]); if (shift) await page.keyboard.down('Shift')
      await page.mouse.move(M.x, M.y); const under = await pick(M.x, M.y); await page.mouse.down({ button }); await page.mouse.move(M.x + 5, M.y, { steps: 1 })
      let off = 0
      for (let i = 1; i <= 14; i++) { const [x, y] = [M.x + 5 + i * 16, M.y - i * 8]; await page.mouse.move(x, y); await wait(40); const q = (await seen()).at(-1); off = Math.max(off, Math.hypot(q.on[0] - x, q.on[1] - y)) }
      const now = await pick(M.x + 229, M.y - 112)
      ok(`${name}: what was taken hold of stays under the pointer`, off < 6, off); ok('and is what lies there when asked anew', dist(under, now) < 4, [under, now]); await pic('2-moved-' + button)
      await page.mouse.up({ button }); if (shift) await page.keyboard.up('Shift'); await stop()
    }
    // ---- the wheel
    await stand([70, 60, 80], [0, 8, 0]); const [wx, wy] = [M.x + 130, M.y + 40]; await page.mouse.move(wx, wy); const target = await pick(wx, wy); const e0 = await cam()
    await js(() => void (window.log.length = 0)); for (let i = 0; i < 6; i++) { await wheel(wx, wy, 0, -120); await wait(60) } await stop(); l = (await seen()).filter((q) => q.on)
    ok('the wheel zooms towards the pointer', Math.max(...l.map((q) => Math.hypot(q.on[0] - wx, q.on[1] - wy))) < 1.5, Math.max(...l.map((q) => Math.hypot(q.on[0] - wx, q.on[1] - wy))))
    const e1 = await cam(); const back = dist(target, e1.slice(0, 3)); ok('nearer, but not into it', dist(e0.slice(0, 3), e1.slice(0, 3)) > 5 && back > 3, [dist(e0.slice(0, 3), e1.slice(0, 3)), back]); await pic('3-zoomed')
    for (let i = 0; i < 60; i++) { await wheel(wx, wy, 0, -120); await wait(12) } await stop(); const near = await seen()
    ok('sixty more steps: still outside and above the ground', near.at(-1).high > -0.01, near.at(-1).high); await pic('4-nearest')
    for (let i = 0; i < 90; i++) { await wheel(wx, wy, 0, 120); await wait(8) } await stop(); await pic('5-farthest')
    ok('all the way out one is still at this place', (await state()).screen === 'place' && (await state()).mode === 'place', await state())
    ok('always upright', (await seen()).every((q) => q.up > 0))
    // ---- twice: from now on around this spot
    await stand([70, 60, 80], [0, 8, 0]); const p2 = await pick(M.x - 200, M.y + 60); const before = await cam()
    await page.mouse.dblclick(M.x - 200, M.y + 60); await wait(300); await stop(); const c2 = await cam()
    ok('a double click turns the head and leaves the camera where it is', dist(before.slice(0, 3), c2.slice(0, 3)) < 0.05); ok('nothing was marked by it', !(await js(() => studio.now().mark)))
    await page.mouse.move(M.x + 250, M.y + 100); await page.mouse.down(); await page.mouse.move(M.x + 330, M.y + 100, { steps: 8 }); await wait(60)
    const f = await js(() => studio.camera.move.holding().spot.toArray()); ok('dragging elsewhere turns around it', dist(f, p2) < 0.6, [f, p2]); await page.mouse.up(); await stop(); await pic('6-around-a-spot')
    await page.mouse.click(M.x, M.y); await wait(900); ok('one click marks a spot', !!(await js(() => studio.now().mark?.spot)))
    // ---- time for a pick
    ok('a pick takes less than 10 ms', (await js(() => { const { scan } = studio.camera; const l = []; for (let i = 0; i < 60; i++) { scan.spot({ x: Math.sin(i * 7) * 0.8, y: Math.cos(i * 5) * 0.7 }); l.push(scan.timing.last) } l.sort((a, b) => a - b); return (window.picks = { median: l[30], most: l[57], worst: l[59] }).most })) < 10, await js(() => window.picks))
  }
  if (part === 'any') {
    // ---- the same at a place of any size, in parts of its size
    const { size, mid } = await js(() => { const s = studio.camera.scan.scope_(); return { size: s.size, mid: s.mid.toArray() } }); say('size', r(size))
    const from = (a, d) => stand([mid[0] + Math.sin(a) * d * size, mid[1] + 0.6 * d * size, mid[2] + Math.cos(a) * d * size], mid)
    let off = 0, hop = 0, up = 1, low = 1e9; const times = []
    for (const [a, d] of [[0.4, 1.2], [2.5, 0.8], [4.4, 1.6]]) {
      await from(a, d)
      for (const [button, dx, dy] of [['left', 130, 20], ['right', -150, 60], ['left', -60, -90], ['right', 80, -70]]) {
        const [x, y] = [M.x + dx * 0.4, M.y + dy * 0.3]; await js(() => void (window.log.length = 0)); const c = await cam(); await page.mouse.move(x, y); await page.mouse.down({ button }); await page.mouse.move(x + 5, y); await wait(50); hop = Math.max(hop, dist(c.slice(0, 3), (await cam()).slice(0, 3)) / size)
        for (let i = 1; i <= 12; i++) { const [px, py] = [x + 5 + (dx * i) / 12, y + (dy * i) / 12]; await page.mouse.move(px, py); await wait(25); const q = (await seen()).at(-1); const want = button === 'left' ? [x + 5, y] : [px, py]; if (q.high > 0.02 * size) off = Math.max(off, Math.hypot(q.on[0] - want[0], q.on[1] - want[1])) }
        await page.mouse.up({ button }); await stop(); const l = await seen(); times.push(...l.map((q) => q.dt)); up = Math.min(up, ...l.map((q) => q.up)); low = Math.min(low, ...l.map((q) => q.high / size))
      }
      for (let i = 0; i < 25; i++) { await wheel(M.x, M.y, 0, -120); await wait(12) } await stop(); if (d === 1.2) await pic('1-near'); const n = (await seen()).at(-1); low = Math.min(low, n.high / size); ok('zoomed in as far as it goes: metres to the spot', dist(n.spot, await cam().then((c) => c.slice(0, 3))) > 0.2, dist(n.spot, (await cam()).slice(0, 3)))
      for (let i = 0; i < 40; i++) { await wheel(M.x, M.y, 0, 120); await wait(8) } await stop(); ok('and out: parts of its size away', dist(mid, (await cam()).slice(0, 3)) < 9.2 * size && (await state()).screen === 'place', dist(mid, (await cam()).slice(0, 3)) / size)
    }
    await pic('2-far'); ok('spots stay on their dots', off < 1.5, off); ok('taking hold moves nothing', hop < 0.02, hop); ok('upright', up > 0, up); ok('never under the ground', low > -0.02, low)
    times.sort((a, b) => a - b); say('ms a frame: middle', r(times[times.length >> 1]), '19 of 20 below', r(times[Math.floor(times.length * 0.95)])); await page.keyboard.press('f'); await wait(900); await stop(); await pic('3-whole')
    ok('picks', true, await js(() => studio.camera.scan.timing))
  }
  if (part === 'pad') {
    await stand([70, 60, 80], [0, 8, 0]); await page.mouse.move(M.x, M.y)
    // Chrome gives its own numbers to a wheel event it is sent; here they are written as a Mac writes them.
    const pad = (l, more = {}) => js(async ([l, more, x, y]) => { for (const [dx, dy] of l) { const e = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, clientX: x, clientY: y, bubbles: true, cancelable: true, ...more }); Object.defineProperty(e, 'wheelDeltaY', { value: -3 * dy }); Object.defineProperty(e, 'wheelDeltaX', { value: -3 * dx }); document.elementFromPoint(x, y).dispatchEvent(e); (window.stopped ??= []).push(e.defaultPrevented); await new Promise(requestAnimationFrame) } }, [l, more, M.x, M.y])
    const glide = Array.from({ length: 24 }, (_, i) => [Math.round(-9 * Math.sin((i / 24) * Math.PI)), Math.round(7 * Math.sin((i / 24) * Math.PI)) || 1])
    const under = await pick(M.x, M.y); const e0 = await cam(); await pad(glide); await stop()
    const [sx, sy] = glide.reduce((s, q) => [s[0] - q[0], s[1] - q[1]], [0, 0]); const now = await pick(M.x + sx, M.y + sy)
    ok('two fingers move: the splat goes along with them', now && dist(under, now) < 4, [under, now, sx, sy]); ok('and that is no zoom', Math.abs((await cam())[1] - e0[1]) < 0.01); await stop(); await pic('1-moved')
    const e1 = await cam(); await pad(glide.slice(0, 16), { shiftKey: true }); await stop(); ok('with Shift they turn', dist(e1.slice(3, 7), (await cam()).slice(3, 7)) > 0.02)
    // Pinching comes as a wheel with Ctrl.
    await stand([70, 60, 80], [0, 8, 0]); await js(() => void (window.log.length = 0)); await pad(Array.from({ length: 30 }, () => [0, -2.5]), { ctrlKey: true }); await stop(); let l = (await seen()).filter((q) => q.on)
    ok('a pinch zooms towards the pointer', dist(l[0].eye, l.at(-1).eye) > 5 && Math.max(...l.map((q) => Math.hypot(q.on[0] - M.x, q.on[1] - M.y))) < 1.5, [dist(l[0].eye, l.at(-1).eye), Math.max(...l.map((q) => Math.hypot(q.on[0] - M.x, q.on[1] - M.y)))])
    ok('neither page zoom nor page back: every one was stopped', await js(() => window.stopped.length > 60 && window.stopped.every(Boolean))); await pic('2-pinched')
    // Real wheel events with Ctrl, through the browser.
    for (let i = 0; i < 6; i++) await wheel(M.x, M.y, 0, 5, 2); await stop(); ok('the page itself is not zoomed', (await state()).zoom === 1 && (await js(() => devicePixelRatio)) === 1)
    const panel = await page.locator('.panel').boundingBox(); await wheel(panel.x + 100, panel.y + 400, 0, 5, 2); await wait(200); ok('also not over the panel', (await js(() => devicePixelRatio)) === 1 && innerWidthSame(await js(() => innerWidth)))
    const c = await cam(); await wheel(panel.x + 100, panel.y + 400, 0, 200); await wait(300); ok('the panel scrolls, and the picture stays', same(c, await cam()))
    // Safari on a Mac.
    await stand([70, 60, 80], [0, 8, 0]); await js(() => void (window.log.length = 0))
    await js(async ([x, y]) => { const el = document.elementFromPoint(x, y); const go = (type, scale, rotation) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { scale, rotation, clientX: x, clientY: y }); el.dispatchEvent(e); return e.defaultPrevented }
      window.g = [go('gesturestart', 1, 0)]; for (let i = 1; i <= 20; i++) { window.g.push(go('gesturechange', 1 + i * 0.04, i)); await new Promise(requestAnimationFrame) } window.g.push(go('gestureend', 1.8, 20)) }, [M.x, M.y]); await stop(); l = (await seen()).filter((q) => q.on)
    ok('Safari: pinching zooms and twisting turns around the pointer', dist(l[0].eye, l.at(-1).eye) > 5 && Math.max(...l.map((q) => Math.hypot(q.on[0] - M.x, q.on[1] - M.y))) < 1.5 && (await js(() => window.g.every(Boolean))), Math.max(...l.map((q) => Math.hypot(q.on[0] - M.x, q.on[1] - M.y))))
    // An event with the numbers of a mouse wheel afterwards.
    await wait(400); const w = await cam(); await wheel(M.x, M.y, 0, -120); await stop(); ok('a mouse wheel after that zooms at once', Math.abs((await cam())[1] - w[1]) > 0.5)
    ok('still here', (await state()).screen === 'place')
  }
  if (part === 'keys') {
    await stand([70, 60, 80], [0, 8, 0]); const press = async (k, ms = 400) => { const a = await cam(); await page.keyboard.down(k); await wait(ms); await page.keyboard.up(k); await stop(); return [a, await cam()] }
    for (const k of ['ArrowLeft', 'ArrowUp', 'w', 'a', 's', 'd', 'e', 'q', '+', '-']) { const [a, b] = await press(k); ok(`key ${k} moves`, dist(a.slice(0, 3), b.slice(0, 3)) > 0.5, dist(a.slice(0, 3), b.slice(0, 3))) }
    const [a] = await press('f', 60); await wait(900); await stop(); ok('F shows the whole place', dist(a.slice(0, 3), (await cam()).slice(0, 3)) > 5); await pic('1-whole')
    for (const k of [' ', 'PageDown', 'Escape']) { const [x, y] = await press(k, 60); ok(`"${k}" does not lead away`, same(x, y) && (await state()).mode === 'place' && (await state()).screen === 'place') }
    await page.click('.tabs button:has-text("Comments")'); await page.click('textarea'); const c = await cam(); await page.keyboard.type('wasd f +- a wall'); await wait(300); ok('typing a comment moves nothing', same(c, await cam()) && (await page.inputValue('textarea')) === 'wasd f +- a wall')
  }
  if (part === 'stay') {
    // ---- whatever is pressed in the studio, the picture stays
    await stand([64, 41, 73], [4, 9, -6]); await stop(); const c = await cam(); const still = async (what) => { let n; for (let i = 0; i < 8; i++) { await wait(350); n = await cam(); if (same(c, n, 2e-3)) break }; ok(`${what}: the camera stays`, same(c, n, 2e-3), same(c, n, 2e-3) ? '' : [c, n]) }
    for (const t of ['Photos', 'Comments', 'Facts', 'Look']) { await page.click(`.tabs button:has-text("${t}")`); await still(`tab ${t}`) }
    await page.click('.fold h3 button:has-text("Mood")'); await page.locator('.slide', { hasText: 'Soft fog' }).locator('input').fill((await js(() => studio.entry(studio.now().id).scene?.look?.haze)) === 0.4 ? '0.3' : '0.4'); await still('soft fog')
    await page.locator('.slide', { hasText: 'Brightness' }).locator('input').fill('0.5'); await still('brightness')
    await page.click('.fold h3 button:has-text("How it is shown")'); await page.click('.line .head:has-text("Circle that is shown")'); await page.locator('.slide', { hasText: 'Show only up to' }).locator('input').fill('60'); await wait(700); await still('shown circle'); await page.click('.savebar .go'); await page.waitForSelector('text=It goes online'); await still('save')
    await menu('Raw splat'); await wait(700); await still('raw splat'); await menu('As on the site'); await wait(500); await still('as on the site')
    await page.click('.tools .hide'); await still('hide panel'); await page.click('.unhide'); await still('show panel')
    await page.click('.tools .shape'); await wait(400); await page.click('.tools .shape'); await still('phone shape and back')
    const n = await js(() => studio.now().rows.find((r) => r.id === studio.now().id).ways.length); if (n > 1) { const other = await js(() => { const { rows, id, way } = studio.now(); return rows.find((r) => r.id === id).ways.map((w) => w.way).find((w) => w !== way) }); await js((w) => void studio.show(w), other); await wait(1200); await page.waitForFunction(() => studio.site.stage.splats.live.get(studio.now().id)?.ready, null, { timeout: 60000 }); await wait(700); const v = await cam(); ok('another version: seen from the same spot', dist(c.slice(0, 3), v.slice(0, 3)) < 1.5 && dist(c.slice(3, 7), v.slice(3, 7)) < 1e-3, dist(c.slice(0, 3), v.slice(0, 3))); await pic('1-other-version') }
    await js(() => studio.undo?.(studio.now().id))
  }
  if (part === 'views') {
    if (!(await page.$('.views .all'))) await page.click('.views > button')
    await stand([64, 41, 73], [4, 9, -6]); const c = await cam()
    const go = async (name, n) => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await js(() => void (window.log.length = 0)); await page.click(`.views button:text-is("${name}")`); await wait(950); await stop(); const l = await seen(); const step = Math.max(...l.slice(1).map((q, i) => dist(q.dir, l[i].dir))); ok(`${name}: gets there without a cut`, step < 0.6 && (await state()).camera === 'free', step); await pic(n) }
    await go('Whole place', '1-whole'); await go('From above', '2-above'); await go('Front', '3-front'); for (const [i, s] of ['N', 'E', 'S', 'W'].entries()) await go(s, `4-${i}-${s}`)
    for (let i = 0; i < 7; i++) { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Last view")'); await wait(900); await stop() } ok('"Last view", seven times, leads back to the first one', same(c, await cam(), 0.02), [c, await cam()])
    if (!(await page.$('.views .all'))) await page.click('.views > button')
    await page.click('.views button:text-is("How to move")'); await wait(200); await pic('5-how'); await page.click('.views .help button:text-is("Close")')
    // As a visitor, and back
    const e = await cam(); await menu('Limits of a visitor'); await wait(40); const j = await cam(); ok('"As a visitor" begins where one stands', dist(e.slice(0, 3), j.slice(0, 3)) < 6, dist(e.slice(0, 3), j.slice(0, 3))); await wait(900); await pic('6-visitor')
    await page.mouse.move(M.x, M.y); await page.mouse.down(); await page.mouse.move(M.x + 100, M.y, { steps: 6 }); await page.mouse.up(); await wait(900); ok('the visitor’s own camera turns, within its limits', (await state()).camera === 'visitor' && (await state()).guest)
    await page.waitForFunction(() => { const { pose: a, goal: b } = studio.site.stage.rig; return Math.abs(a.az - b.az) + Math.abs(a.pitch - b.pitch) < 1e-4 }); await wait(700)
    const v = await cam(); await menu('Move freely'); await wait(200); ok('and moving freely goes on from there', same(v, await cam(), 0.02) && (await state()).camera === 'free', [v, await cam()])
  }
  if (part === 'touch') {
    const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) })
    await stand([70, 60, 80], [0, 8, 0]); await js(() => void (window.log.length = 0)); await T('touchStart', [[M.x, M.y]]); for (let i = 1; i <= 20; i++) { await T('touchMove', [[M.x + i * 5, M.y - i]]); await wait(16) }
    let l = (await seen()).filter((q) => q.on); ok('one finger turns around what is under it', dist(l[0].eye, l.at(-1).eye) > 4 && Math.max(...l.map((q) => Math.hypot(q.on[0] - l[0].on[0], q.on[1] - l[0].on[1]))) < 1, [dist(l[0].eye, l.at(-1).eye), l[0].on, M]); await pic('1-turning'); await T('touchEnd', []); await stop()
    await stand([70, 60, 80], [0, 8, 0]); let [a, b] = [[M.x - 40, M.y], [M.x + 40, M.y]]; await js(() => void (window.log.length = 0)); await T('touchStart', [a]); await T('touchStart', [a, b]); let off = 0
    for (let i = 1; i <= 25; i++) { const [x, y] = [M.x + i * 2, M.y - i * 2]; await T('touchMove', [[x - 40, y], [x + 40, y]]); await wait(30); const q = (await seen()).at(-1); if (q.on && i > 2) off = Math.max(off, Math.hypot(q.on[0] - x, q.on[1] - y)) }
    ok('two fingers move the splat along with them', off < 5, off)
    const [x, y] = [M.x + 50, M.y - 50]; l = await seen(); const e0 = l.at(-1).eye; off = 0; for (let i = 1; i <= 25; i++) { await T('touchMove', [[x - 40 - i * 2, y], [x + 40 + i * 2, y]]); await wait(30); const q = (await seen()).at(-1); off = Math.max(off, Math.hypot(q.on[0] - x, q.on[1] - y)) }
    ok('spreading them comes nearer, to what lies between them', off < 5 && dist(e0, (await seen()).at(-1).eye) > 10, [off, dist(e0, (await seen()).at(-1).eye)])
    const d0 = (await seen()).at(-1).dir; off = 0; for (let i = 1; i <= 25; i++) { const w = i * 0.03; await T('touchMove', [[x - 90 * Math.cos(w), y - 90 * Math.sin(w)], [x + 90 * Math.cos(w), y + 90 * Math.sin(w)]]); await wait(30); const q = (await seen()).at(-1); off = Math.max(off, Math.hypot(q.on[0] - x, q.on[1] - y)) }
    ok('twisting them turns around it', off < 5 && dist(d0, (await seen()).at(-1).dir) > 0.2, [off, dist(d0, (await seen()).at(-1).dir)]); await pic('2-two-fingers')
    const s = (await seen()).at(-1); await T('touchEnd', [[x - 60, y - 60]]); await wait(250); const u = (await seen()).at(-1); ok('lifting one of them does not jump', dist(s.eye, u.eye) < 0.5, dist(s.eye, u.eye)); await T('touchEnd', []); await stop()
    ok('no zoom of the page', (await state()).zoom === 1, await state()); const c = await cam(); const p = await pick(M.x - 60, M.y + 20)
    for (let i = 0; i < 2; i++) { await T('touchStart', [[M.x - 60, M.y + 20]]); await T('touchEnd', []); await wait(90) } await wait(500); await stop(); const g = await js(() => studio.camera.move.holding().fixed?.toArray()); ok('a double tap: from now on around this spot', p && g && dist(g, p) < 0.6 && (await state()).zoom === 1, [g, p]); ok('and the camera stays', dist(c.slice(0, 3), (await cam()).slice(0, 3)) < 0.05)
    await page.tap('.views > button'); await wait(300); await pic('3-views'); await page.tap('.views button:text-is("Whole place")'); await wait(900); await stop(); await pic('4-whole')
  }
} catch (e) { bad++; say('STOPPED', e.stack.split('\n').slice(0, 4).join(' | ')); await pic('stopped') }
function innerWidthSame(w) { return w === (soft ? 1000 : 1440) }
await browser.close(); say(bad ? bad + ' WRONG' : 'all fine'); process.exit(bad ? 1 : 0)
