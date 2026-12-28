import { createRequire } from 'node:module'
import fs from 'node:fs'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
export async function start(url, out, phone, extra = {}) {
  fs.mkdirSync(out, { recursive: true })
  const br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
  const ctx = await br.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 820 } }), ...extra })
  const page = await ctx.newPage(); page.setDefaultTimeout(12000)
  const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), ...a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)))
  page.on('pageerror', (e) => say('PAGE ERROR', e.stack?.slice(0, 500)))
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text()) && say(m.type(), m.text().slice(0, 250)))
  page.on('response', (r) => r.status() >= 400 && say('HTTP', r.status(), r.url()))
  const js = (f, a) => page.evaluate(f, a), wait = (ms) => page.waitForTimeout(ms)
  const pic = async (n) => { await page.screenshot({ path: `${out}/${phone ? 'ph-' : ''}${n}.jpg`, type: 'jpeg', quality: 82 }); say('pic', n) }
  const cdp = await ctx.newCDPSession(page)
  const touch = (type, ps) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (ps ?? []).map(([x, y], id) => ({ x, y, id })) })
  const swipe = async (a, b, n = 12, ms = 16) => { await touch('touchStart', [a]); for (let i = 1; i <= n; i++) { await touch('touchMove', [[a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]]); await wait(ms) } await touch('touchEnd') }
  const pinch = async (c, d0, d1, n = 14) => { const q = (d) => [[c[0] - d / 2, c[1]], [c[0] + d / 2, c[1]]]; await touch('touchStart', q(d0)); for (let i = 1; i <= n; i++) { await touch('touchMove', q(d0 + (d1 - d0) * i / n)); await wait(16) } await touch('touchEnd') }
  const forward = async () => phone ? swipe([195, 560], [195, 260]) : page.mouse.wheel(0, 120)
  /** per-frame record of the picture camera */
  const rec = () => js(() => { const l = (window.__r = []); let last = performance.now(); const f = () => { if (window.__r !== l) return; const t = performance.now(), c = (window.camino ?? studio.site.stage).camera ?? studio.site.cam, p = c.position, q = c.quaternion; const g = window.camino?.get(); const o = window.camino?.origin ?? { x: 0, z: 0 }; l.push([t, t - last, p.x + o.x, p.y, p.z + (o.z ?? 0), q.x, q.y, q.z, q.w, g?.active, g?.mode, window.camino?.rig.pose.dist]); last = t; requestAnimationFrame(f) }; requestAnimationFrame(f) })
  const took = () => js(() => { const l = window.__r; window.__r = null; const dt = l.slice(1).map((q) => q[1]).sort((a, b) => a - b); const ang = []; for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i]; const d = Math.abs(a[5] * b[5] + a[6] * b[6] + a[7] * b[7] + a[8] * b[8]); ang.push([2 * Math.acos(Math.min(1, d)) * 57.3, i, b[9]]) } const step = l.slice(1).map((b, i) => [Math.hypot(b[2] - l[i][2], b[3] - l[i][3], b[4] - l[i][4]) / (b[11] || 100), i + 1, b[9]]); return { n: l.length, mid: +dt[dt.length >> 1].toFixed(1), p95: +dt[Math.floor(dt.length * .95)].toFixed(1), worst: dt.slice(-4).map(Math.round), over50: dt.filter((x) => x > 50).length, turn: ang.sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => [+x[0].toFixed(1), x[2]]), jump: step.sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => [+x[0].toFixed(2), x[2]]) } })
  const st = () => js(() => { const g = camino.get(), r = camino.rig; return { mode: g.mode, active: g.active, km: +g.km.toFixed(1), dist: Math.round(r.pose.dist), live: [...camino.splats.live].map(([k, v]) => k.slice(-8) + ':' + (v.form ?? 0).toFixed(1)).join(' ') } })
  return { br, ctx, page, say, js, wait, pic, touch, swipe, pinch, forward, rec, took, st, phone }
}
