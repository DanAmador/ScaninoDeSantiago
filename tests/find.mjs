// Finding Dan, with real events, on the graphics card, one part a turn:
//   cd site && OPEN=1 npx vite build --config vite.slice.config.ts --outDir ../out/find/dist && cp -r public/. ../out/find/dist/
//   python tests/find-serve.py 5341 out/find
//   bash polish/gpu.sh node tests/find.mjs http://localhost:5341/ <folder for pictures> <part> <place, 0090> [phone] [still]
// Parts: views (from where is Dan in sight, with close pictures), press, burst, walk, lost, keys, all.
// "still": as for somebody who asked for less motion.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const [url, out, part, place, ...more] = process.argv.slice(2)
const [phone, quiet] = [more.includes('phone'), more.includes('still')]
fs.mkdirSync(out, { recursive: true })
const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
const context = await br.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 820 }, deviceScaleFactor: 1.5 }), reducedMotion: quiet ? 'reduce' : 'no-preference' })
const page = await context.newPage()
const t0 = Date.now()
let bad = 0
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), ...a)
const ok = (what, good, x = '') => { bad += !good; say(good ? 'ok  ' : 'FAIL', what, typeof x === 'string' ? x : JSON.stringify(x)) }
page.on('pageerror', (e) => { bad++; say('PAGE ERROR', e.stack?.slice(0, 600)) })
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text()) && say(m.type(), m.text().slice(0, 300)))
const js = (f, a) => page.evaluate(f, a)
const wait = (ms) => page.waitForTimeout(ms)
const tag = (id) => `${id.slice(-4)}${phone ? '-phone' : ''}${quiet ? '-still' : ''}`
const pic = (name, clip) => page.screenshot({ path: `${out}/${name}.png`, ...(clip && { clip }) })

/** Opens the page at a place, as with a link, and waits until the scan stands. */
async function open(id, fresh = true) {
  if (fresh) { await page.goto('about:blank'); await page.goto(url + '#' + id) }
  await page.waitForFunction((id) => window.camino?.get().ready && camino.splats.live.get(id)?.form > 0.99 && camino.get().active === id && !camino.rig.flight, id, { timeout: 40000 })
  await wait(1500)
}
/** Where Dan is on the screen now: feet and head, pixels between them, and how much of them is in sight. */
const dan = (id, n = 0) => js(async ([id, n]) => {
  const f = camino.finder, l = f.live(id), cam = camino.camera, H = innerHeight
  const p = camino.world.byId.get(id), h = f.hidings(p)[n]
  if (!l || !h) return
  const s = f.body(h, l.group, cam, H), q = (v) => { v = v.clone().project(cam); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * H] }
  const [a, b] = [q(s.feet), q(s.head)], front = s.head.clone().project(cam).z < 1
  return { a, b, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], tall: s.tall, dist: s.dist, front, clear: front && f.clear(id, h, s, cam), light: f.light }
}, [id, n])
const orbit = (id, az, pitch, dist) => js(([id, az, pitch, dist]) => { const { rig, get, world } = camino; if (get().mode !== 'place') { rig.enter(world.byId.get(id)); rig.flight = undefined } Object.assign(rig.goal, rig.at(world.byId.get(id), az), { az, pitch, dist }); Object.assign(rig.pose, rig.goal); rig.run = undefined }, [id, az, pitch, dist])
const bounds = (id) => js((id) => camino.rig.bounds(camino.world.byId.get(id)), id)
const inside = ([x, y], m = 30) => x > m && x < (phone ? 390 : 1440) - m && y > m && y < (phone ? 844 : 820) - m
/** On the picture itself, not under words or buttons. */
const bare = ([x, y]) => js(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', [x, y])
const range = (b, n) => Array.from({ length: n }, (_, i) => (b.yaw ? b.yaw[0] + b.yaw[1] * (((i + 0.5) / n) * 2 - 1) : (i / n) * 2 * Math.PI))

const parts = {
  /** Goes round a place in the ways that are open to visitors, and takes a close picture from where Dan is plainest. */
  async views(id) {
    await open(id)
    const s = await dan(id)
    say(id, 'on the walk', s && { at: s.mid.map(Math.round), tall: +s.tall.toFixed(1), dist: Math.round(s.dist), clear: s.clear, light: s.light })
    const b = await bounds(id), many = await js((id) => camino.finder.hidings(camino.world.byId.get(id)).length, id)
    say('may go', b)
    await page.addStyleTag({ content: '.ui, .labels { visibility: hidden }' })
    for (let n = 0; n < many; n++) {
      const seen = []
      let shown = 0
      for (const pitch of [b.pitch[0] + 0.03, (b.pitch[0] + b.pitch[1]) / 2, b.pitch[1] - 0.05]) for (const dist of [b.near * 1.02, Math.min(b.far * 0.9, b.near * 2.2)]) for (const az of range(b, 12)) {
        await orbit(id, az, pitch, dist)
        await wait(150)
        const s = await dan(id, n)
        if (!s.front || !inside(s.mid)) continue
        shown++
        if (s.clear) seen.push({ az, pitch, dist, tall: s.tall, light: Math.max(...s.light) })
        if (Date.now() - t0 > 80000) break
      }
      seen.sort((a, b) => b.tall * b.light - a.tall * a.light)
      say(`spot ${n}: in the picture in ${shown} of 72 views, in sight in ${seen.length}`)
      for (const [i, v] of seen.slice(0, 3).entries()) {
        await orbit(id, v.az, v.pitch, v.dist); await wait(700)
        const { mid: [x, y], tall, light } = await dan(id, n)
        const w = Math.max(40, tall * 2)
        say('  best', { az: +v.az.toFixed(2), pitch: +v.pitch.toFixed(2), dist: Math.round(v.dist), tall: +tall.toFixed(1), light: light.map((l) => +l.toFixed(2)) })
        await pic(`views-${tag(id)}-${n}-${i}`, { x: Math.max(0, x - 1.5 * w), y: Math.max(0, y - w), width: 3 * w, height: 2 * w })
      }
    }
  },
  /** All the ways a visitor can turn and step back: where on the screen is Dan then? */
  async reach(id) {
    await open(id)
    const b = await bounds(id)
    say(b)
    for (const pitch of [b.pitch[0], (b.pitch[0] + b.pitch[1]) / 2, b.pitch[1]]) for (const az of range(b, 9)) for (const dist of [b.near, (b.near + b.far) / 2, b.far * 0.98]) {
      await orbit(id, az, pitch, dist); await wait(60)
      const s = await dan(id)
      if (s.front && inside(s.mid, 4)) say({ pitch: +pitch.toFixed(2), az: +az.toFixed(2), dist: Math.round(dist), at: s.mid.map(Math.round).join(), tall: +s.tall.toFixed(1), clear: s.clear, bare: await bare(s.mid) })
    }
  },
  /** Off the path, by the visitor's own hands: pinched away from it, moved over the land, and near again. */
  async free(id) {
    await open(id)
    await js((id) => { const { rig, set, world } = camino, p = world.byId.get(id), [x, , z] = camino.finder.hidings(p)[0].feet; set({ mode: 'free', active: undefined, playing: false }); rig.flight = undefined; Object.assign(rig.goal, { x: p.x + x, z: p.z + z, dist: 45, pitch: 0.6, lift: 0 }); Object.assign(rig.pose, rig.goal) }, id)
    await wait(5000)
    const s = await dan(id)
    await pic(`free-${tag(id)}`)
    say(s && { at: s.mid.map(Math.round).join(), tall: +s.tall.toFixed(1), clear: s.clear, bare: await bare(s.mid) })
    if (s) { await press(s.mid); ok('pressed off the path', await met(id)) }
  },
  /** The reward at several moments, after a real press. The clock is held for each picture. */
  async burst(id) {
    await open(id)
    await plain(id)
    const s = await dan(id)
    say(id, { at: s.mid.map(Math.round), tall: +s.tall.toFixed(1), dist: Math.round(s.dist), clear: s.clear })
    await press(s.mid)
    ok('found', await met(id))
    for (const [i, t] of [0.12, 0.35, 0.65, 1.1, 1.5, 1.9, 2.4, 2.8].entries()) {
      await js((t) => { const f = camino.finder; f.update = () => {}; f.prize.t = f.prize.u.uT.value = t; f.prize.group.visible = true }, t)
      await wait(90)
      const [w, h] = phone ? [390, 430] : [540, 400]
      await pic(`burst-${tag(id)}-${i}`, { x: Math.min((phone ? 390 : 1440) - w, Math.max(0, s.mid[0] - w / 2)), y: Math.min((phone ? 844 : 820) - h, Math.max(0, s.mid[1] - h * 0.68)), width: w, height: h })
    }
  },
  /** Presses that count, and all those that must not. */
  async press(id) {
    await open(id)
    const mode = () => js(() => camino.get().mode)
    let s = await dan(id)
    if (s.clear && s.tall > 5.5 && inside(s.mid) && (await bare(s.mid))) {
      await press(s.mid); ok(`${id} pressed on the walk`, (await met(id)) && (await mode()) === 'path', { tall: +s.tall.toFixed(1), dist: Math.round(s.dist) })
    } else say('-   ', id, 'not to be pressed from where the walk stops', { at: s.mid.map(Math.round), tall: +s.tall.toFixed(1), clear: s.clear })
    const v = await plain(id)
    s = await dan(id)
    await press(s.mid); ok('pressed closer', await met(id), { tall: +s.tall.toFixed(1), ms: await js(() => camino.finder.ms) })
    const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]], l = Math.hypot(dx, dy), side = [-dy / l, dx / l], wide = s.tall * 0.17
    const reach = wide + Math.max(4, (phone ? 22 : 11) - wide)
    const beside = (px, k = 1) => [s.mid[0] + side[0] * px * k, s.mid[1] + side[1] * px * k]
    await press(beside(reach - 2)); ok(`${Math.round(reach - 2)} px beside still counts`, await met(id))
    const at = await js(() => JSON.stringify(camino.rig.goal))
    for (const k of [1, -1]) { const q = beside(reach + 4, k); if (await bare(q)) { await press(q); ok(`${Math.round(reach + 4)} px beside does not`, !(await met(id)) && (await mode()) === 'place' && (await js(() => JSON.stringify(camino.rig.goal))) === at) } }
    if (phone) {
      const cdp = await context.newCDPSession(page), touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
      await touch('touchStart', s.mid); for (let i = 1; i < 7; i++) { await touch('touchMove', [s.mid[0] + i * 5, s.mid[1]]); await wait(16) } await touch('touchEnd')
    } else { await page.mouse.move(...s.mid); await page.mouse.down(); await page.mouse.move(s.mid[0] + 30, s.mid[1], { steps: 5 }); await page.mouse.move(...s.mid, { steps: 5 }); await page.mouse.up() }
    await wait(300); ok('a drag that begins on Dan does not', !(await met(id)))
    if (!phone) { await orbit(id, v.az, v.pitch, v.dist); await wait(300); await page.mouse.click(...(await dan(id)).mid, { button: 'right' }); await wait(60); ok('the right button does not', !(await met(id))) }
    const b = await bounds(id)
    let hid
    for (const pitch of [b.pitch[0] + 0.03, 0.02]) for (const dist of [b.near * 1.05, b.near * 1.9]) for (const az of range({}, 16)) if (!hid) {
      await orbit(id, az, pitch, dist); await wait(110)
      const q = await dan(id)
      if (q.front && !q.clear && inside(q.mid) && q.tall > 5.6 && (await bare(q.mid))) hid = { ...q, az, pitch }
    }
    if (hid) { await wait(500); const q = await dan(id); if (!q.clear) { await press(q.mid); ok('behind something does not', !(await met(id)), { az: +hid.az.toFixed(2), light: q.light.map((x) => +x.toFixed(2)) }); await pic(`hidden-${tag(id)}`, { x: Math.max(0, q.mid[0] - 150), y: Math.max(0, q.mid[1] - 100), width: Math.min(300, (phone ? 390 : 1440) - Math.max(0, q.mid[0] - 150)), height: 200 }) } } else say('-   ', 'never hidden by something in the views tried')
    await orbit(id, v.az, 0.6, 900); await wait(500)
    const q = await dan(id)
    if (q && inside(q.mid) && (await bare(q.mid))) { await press(q.mid); ok('from far away does not', !(await met(id)), { tall: +q.tall.toFixed(1), dist: Math.round(q.dist) }) }
    ok('kept in the browser', (await js(() => localStorage.getItem('camino-found'))).includes(id))
  },
  /** While the walk goes on by itself, and while it glides along. */
  async walk(id) {
    await open(id)
    for (const how of ['by itself', 'pushed']) {
      await js(([id, how]) => { const r = camino.rig, v = r.stopOf(camino.world.byId.get(id)); r.u = r.uGoal = v.u0 + 900; r.put(); camino.set({ mode: 'path', playing: how === 'by itself' }) }, [id, how])
      await wait(900)
      if (how === 'pushed') { await js(() => camino.rig.move(camino.rig.u + 2200)); await wait(120) }
      const u = await js(() => camino.rig.u), s = await dan(id)
      if (!s.clear || !(await bare(s.mid))) { say('-   ', how, 'Dan is not to be pressed there', s); continue }
      await press(s.mid)
      const m = await js(() => ({ u: camino.rig.u, playing: camino.get().playing, mode: camino.get().mode }))
      if (s.tall < 5.5) { ok(`${id} ${how}: too small to tell, does not count`, !(await met(id)), { tall: +s.tall.toFixed(1) }); continue }
      ok(`${id} ${how}`, (await met(id)) && m.mode === 'path' && !m.playing && m.u !== u, { moved: Math.round(m.u - u), tall: +s.tall.toFixed(1) })
    }
  },
  /** Found, the picture is lost, the page comes back: still found, and Dan can be found again. */
  async lost(id) {
    await open(id); await plain(id)
    await press((await dan(id)).mid); ok('found', await met(id))
    await wait(300)
    await Promise.all([page.waitForNavigation({ timeout: 20000 }), js(() => { camino.gl.getContext().getExtension('WEBGL_lose_context').loseContext() })])
    say('lost in the middle of the reward, and loaded again')
    await open(id, false)
    ok('still found', await js((id) => localStorage.getItem('camino-found').includes(id) && document.querySelector('section.place .met')?.textContent === 'You found me here', id))
    await plain(id); await press((await dan(id)).mid); ok('found again', await met(id))
    await wait(1500); await pic(`lost-${tag(id)}`)
  },
  /** With the keyboard alone, and without a place to keep things. */
  async keys(id) {
    await page.addInitScript(() => { for (const k of ['getItem', 'setItem']) { const was = Storage.prototype[k]; Storage.prototype[k] = function (...a) { if (this === localStorage) throw new Error('refused'); return was.apply(this, a) } } })
    for (const at of [id, 'drone-0103']) {
      await open(at)
      const b = page.locator('.ask')
      ok(at + ' nothing to see of the button', await b.evaluate((e) => getComputedStyle(e).clipPath !== 'none'))
      ok('nor of the game', !(await js(() => document.body.innerText)).match(/found|hidden|here\?/i) || (await js(() => document.body.innerText)), '')
      await page.locator('.acts button', { hasText: 'Share' }).focus(); await page.keyboard.press('Tab')
      ok('the keyboard comes to it', await b.evaluate((e) => document.activeElement === e && getComputedStyle(e).clipPath === 'none'))
      await pic(`keys-${tag(at)}`)
      await page.keyboard.press('Enter'); await wait(1500)
      const said = await page.locator('.notice-line').textContent()
      ok('says', at === id ? said === 'You found me, 1 of 6' : said === 'Not here.', said)
      await pic(`keys-said-${tag(at)}`)
    }
  },
}
const press = async ([x, y]) => { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await wait(60) }
/** Was Dan found here since the last time this was asked? */
const met = (id) => js((id) => { const m = camino.get().met; camino.set({ met: undefined }); return m?.id === id }, id)
/** A closer view in which Dan is plain to see and nothing lies over them, as somebody would find it by turning. */
async function plain(id) {
  const b = await bounds(id)
  let best
  for (const pitch of [0.5, 0.25, 0.8].map((k) => b.pitch[0] + (b.pitch[1] - b.pitch[0]) * k)) {
    for (const dist of [b.near * 1.05, b.near * 1.9]) for (const az of range(b, 10)) {
      if (dist > b.far * 0.95) continue
      await orbit(id, az, pitch, dist); await wait(90)
      const s = await dan(id)
      if (s.clear && inside(s.mid, 60) && s.mid[1] < (phone ? 560 : 640) && (await bare(s.mid)) && s.tall * Math.max(...s.light) > (best?.much ?? 0)) best = { az, pitch, dist, much: s.tall * Math.max(...s.light) }
    }
    if (best) break
  }
  if (!best) throw new Error('nowhere in sight')
  await orbit(id, best.az, best.pitch, best.dist); await wait(900)
  return best
}
try {
  for (const id of place.split(',')) await parts[part](id.startsWith('drone') ? id : 'drone-' + id)
} catch (e) { bad++; say('STOPPED', String(e.stack).slice(0, 700)); await pic('stopped').catch(() => {}) }
await br.close()
console.log(bad ? `${bad} BAD` : 'all good')
process.exit(bad ? 1 : 0)
