// Does the page grow while it is walked through, and does it live through a lost picture? On the graphics card, one part a turn:
//   bash polish/gpu.sh node tests/lost.mjs <address> <part> [desk|phone] [more]        parts: walk laps lose early close none refused
// The address is a build with OPEN=1 (vite.slice.config.ts). SOFT=1 draws in software, without the card and without the limit.
// Ends by itself after 78 s. A run that is ended from outside (gpu.sh: 90 s) kills the browser, and that looks like "Target crashed".
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const { chromium } = createRequire('C:/Users/me/AppData/Local/Temp/claude/s/840407068222/scratchpad/shoot/x.mjs')('playwright-core')
const here = path.dirname(fileURLToPath(import.meta.url)), shots = path.join(here, '../out/shots')
const [url, part, dev = 'desk', more = ''] = process.argv.slice(2)
const t0 = Date.now(), T = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5), left = () => (process.env.SOFT ? 400000 : 78000) - (Date.now() - t0)
const soft = process.env.SOFT ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
const br = await chromium.launch({ channel: 'chrome', headless: true, args: [...soft, '--js-flags=--expose-gc', '--enable-precise-memory-info'] })
const shape = dev === 'phone' ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: process.env.SOFT ? { width: 480, height: 320 } : { width: 1280, height: 760 } }
const p = await (await br.newContext(shape)).newPage()
let crashed = 0, bad = 0
const L = (...a) => console.log(T(), ...a)
p.on('crash', () => { crashed++; L('CRASH') }); p.on('pageerror', (e) => L('PAGE ERROR', e?.stack ?? e?.message ?? String(e)))
let loads = 0; p.on('load', () => { loads++; L('loaded', loads) })
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/X4000|X3203|THREE.Clock|GPU stall|X3557|X4008/.test(m.text()) && L('[' + m.type() + ']', m.text().slice(0, 300)))
await p.addInitScript(fs.readFileSync(path.join(here, 'count-page.js'), 'utf8'))
const ok = (what, yes, x = '') => { if (!yes) bad++; L(yes ? ' ok ' : 'BAD ', what, x) }
const bc = await br.newBrowserCDPSession(), cdp = await p.context().newCDPSession(p)
/** Memory of the browser's processes on the card, as Windows counts it, in MB. */
const card = async () => {
  if (process.env.SOFT) return
  const { processInfo } = await bc.send('SystemInfo.getProcessInfo'), pid = processInfo.find((q) => q.type === 'GPU')?.id
  return new Promise((r) => execFile('powershell', ['-NoProfile', '-Command', `(Get-Counter '\\GPU Process Memory(pid_${pid}_*)\\Dedicated Usage').CounterSamples | Measure-Object CookedValue -Sum | % Sum`], (_, o) => r(Math.round(Number(String(o).trim().replace(',', '.')) / 1e6) + ' (gpu process ' + pid + ')')))
}
const ready = (ms = 25000) => p.waitForFunction(() => window.camino?.get().ready, null, { timeout: Math.max(1, Math.min(ms, left())) }).then(() => true, () => false)
const read = async (what) => {
  await cdp.send('HeapProfiler.collectGarbage')
  const m = await p.evaluate(() => {
    const c = window.camino, i = c?.gl.info, s = c?.splats.spark, C = COUNT
    return { heap: Math.round(performance.memory.usedJSHeapSize / 1e6), 'made on card MB': Math.round(C.bytes / 1e6), tex: C.live.Texture, buf: C.live.Buffer, fbo: C.live.Framebuffer, vao: C.live.VertexArray, prog: C.live.Program, info: i && [i.memory.textures, i.memory.geometries, i.programs.length].join('/'), live: c?.splats.live.size, 'spark acc/free pages': s && [s.accumulators?.length, s.pager?.pageFreelist?.length ?? '-', s.pager?.pageToSplatsChunk?.filter(Boolean).length ?? '-', s.lodInstances?.size ?? '-', s.lodIds?.size ?? '-'].join('/'), contexts: C.contexts, lost: C.lost, workers: C.workers, 'calls on a lost one': C.dead, errors: C.errors }
  })
  L(what.padEnd(26), JSON.stringify(m), 'card MB', await card()); return m
}
const where = () => p.evaluate(() => { const c = window.camino; return { mode: c?.get().mode, at: c?.rig.now?.stop?.p.id, near: +(c?.rig.near ?? 0).toFixed(2), ready: c?.get().ready, lost: c?.get().lost, quality: undefined, note: sessionStorage.getItem('camino.at')?.slice(0, 200), says: document.querySelector('.moment')?.textContent } })
const go = (id, t = 0.5) => p.evaluate(([id, t]) => { const r = camino.rig, v = typeof id === 'number' ? r.stops[id] : r.stops.find((q) => q.p.id === id); camino.set({ mode: 'path', playing: false, title: undefined }); r.flight = r.rest = undefined; r.dir = 0; r.u = r.uGoal = v.u0 + t * (v.u1 - v.u0); r.put(); return v.p.id }, [id, t])
const lose = () => p.evaluate(() => { const c = [...document.querySelectorAll('canvas')].map((c) => c.getContext('webgl2')).find((g) => g && !g.isContextLost()); c?.getExtension('WEBGL_lose_context').loseContext(); return !!c })
const shot = (n) => p.screenshot({ path: path.join(shots, n + '.jpg'), type: 'jpeg', quality: 85, timeout: 15000 }).catch((e) => L('no picture', e.message.slice(0, 80)))
const parts = {
  /** Walks from stop to stop, `more` = first,last; a measurement every few, then back at the first. */
  async walk() {
    const [a, b] = more.split(',').map(Number); await go(a); await p.waitForTimeout(5000); await read('stop ' + a)
    const step = a < b ? 1 : -1; let n = 0
    for (let i = a + step; step > 0 ? i <= b : i >= b; i += step) { await go(i); await p.waitForTimeout(1900); if (++n % 6 === 0) await read('stop ' + i); if (left() < 12000) { L('time is up at', i); break } }
    await go(a); await p.waitForTimeout(7500); await read('again at ' + a)
  },
  /** The same few stops again and again: what still grows then is a leak. more = first,last */
  async laps() {
    const [a, b] = more.split(',').map(Number)
    for (let n = 0; left() > 9000 + (b - a) * 1300; n++) { for (let i = a; i <= b; i++) { await go(i); await p.waitForTimeout(1200) } await read('lap ' + n) }
  },
  /** The picture is taken away again and again. Does the page come back each time, to the same scan? more = how often,way: ext, or gpu for a real crash
   *  of the browser's graphics part (once: after the second Chrome refuses for two minutes, see refused) */
  async lose() {
    const [times, way] = [Number(more.split(',')[0]) || 3, more.split(',')[1]]
    await go('luma-vakner'); await p.waitForTimeout(3500); await read('before')
    for (let n = 1; n <= times && left() > 14000; n++) {
      const was = loads; L('--- loss', n, way ?? '')
      if (way === 'gpu') await bc.send('Browser.crashGpuProcess').catch((e) => L('(', e.message.slice(0, 80), ')')); else ok('taken', await lose())
      await p.waitForTimeout(1800); await back(n, was)
    }
    await read('at the end')
  },
  /** The graphics part of the browser really crashes twice. Chrome then refuses a picture for two minutes: does the walk go on by
   *  itself after that? SOFT=1 (software drawing, no card), it takes four minutes. */
  async refused() {
    await go('luma-vakner'); await p.waitForTimeout(3000)
    for (let n = 1; n <= 2; n++) { await bc.send('Browser.crashGpuProcess').catch(() => {}); await p.waitForTimeout(2500); if (n < 2) ok('back after crash ' + n, await ready(60000)); await p.waitForTimeout(4000) }
    L('rests', await p.evaluate(() => document.querySelector('.rest, .plain')?.innerText.replace(/\n+/g, ' | '))); await shot('soft-refused')
    ok('goes on by itself', await ready(200000)); await p.waitForTimeout(3000); const w = await where(); L(JSON.stringify(w)); ok('at the same scan', w.at === 'luma-vakner')
  },
  /** Taken away before the walk stands, three times. */
  async early() {
    for (let n = 1; n <= 3; n++) {
      const was = loads; if (n > 1) await p.reload(); await p.waitForSelector('canvas', { timeout: 20000 }); await p.waitForTimeout(300 * n)
      L('--- loss while loading', n, await lose()); await p.waitForTimeout(1800); await back(n, was)
    }
    await read('at the end')
  },
  /** The browser gives no picture at all (REFUSE=1), or none for the walk (THROWS=1). */
  async none() { L(JSON.stringify(await where().catch((e) => e.message.slice(0, 100))), await p.evaluate(() => document.body.innerText.slice(0, 300).replace(/\n+/g, ' | '))); await shot(`${dev}-${process.env.NAME ?? 'x'}-none`) },
  /** Rests after three falls: does "Start from the beginning" do that, and does one more fall lead back to the still? */
  async afresh() {
    await p.evaluate(() => sessionStorage.setItem('camino.at', JSON.stringify({ at: { id: 'luma-vakner', stay: true, e: 0.5 }, away: true, falls: [Date.now() - 3000, Date.now() - 2000, Date.now() - 1000] })))
    // Leaving the walk as usual clears the note, so it is put back for the next page.
    await p.addInitScript((n) => { if (!sessionStorage.getItem('put')) { sessionStorage.setItem('put', 1); sessionStorage.setItem('camino.at', n) } }, await p.evaluate(() => sessionStorage.getItem('camino.at')))
    await p.goto(url + '?again#luma-vakner'); await p.locator('text=Start from the beginning').click(); ok('it stands', await ready(60000)); const w = await where(); L(JSON.stringify(w)); ok('at the beginning', w.mode === 'overview')
    await lose(); await p.waitForSelector('.rest .primary', { timeout: 20000 }).then(() => ok('rests again after one more fall', true), () => ok('rests again after one more fall', false))
  },
  /** Taken away in the close look. */
  async close() {
    await go('luma-vakner'); await p.waitForTimeout(3500); await p.getByText('Explore freely').click(); await p.waitForTimeout(3000); L('close', JSON.stringify(await where()))
    await lose(); await p.waitForTimeout(1800); await back(1, loads, 'luma-vakner')
  },
}
/** After a loss: came back by itself, or asks. If it asks, the button is pressed. */
const back = async (n, was) => {
  let w = await where().catch((e) => ({ gone: e.message.slice(0, 80) }))
  if (!(await ready(3000))) { w = await where().catch((e) => ({ gone: e.message.slice(0, 80) })); L('state', JSON.stringify(w)); await shot(`${dev}-${process.env.NAME ?? 'x'}-${part}-${n}-asks`)
    const b = p.locator(".moment button, .rest .primary").first(); if (await b.count()) { L('presses:', await b.textContent())
      // The opening picture lets clicks through, so a button behind it can be pressed but not seen.
      ok('the button can be seen', await b.evaluate((e) => { const s = document.getElementById('still'), z = (n) => { for (; n; n = n.parentElement) { const v = getComputedStyle(n).zIndex; if (v !== 'auto') return +v } return 0 }; return !s || s.className.includes('gone') || z(e) > z(s) })); await b.click() } }
  ok('it stands again', await ready()); await p.waitForTimeout(2500); w = await where(); L('came back', JSON.stringify(w)); if (part !== 'early') ok('at the same scan', w.at === 'luma-vakner')
  await shot(`${dev}-${process.env.NAME ?? 'x'}-${part}-${n}`); await read('after ' + n)
}
if (process.env.REFUSE) await p.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a) } })
if (process.env.THROWS) await p.addInitScript(() => { let n = 0; const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) && n++ > 0 ? null : g.call(this, t, ...a) } })
await p.goto(url + (process.env.HASH ?? '')); if (part !== 'early') L('start', await ready(process.env.REFUSE || process.env.THROWS ? 6000 : 25000))
try { await parts[part]() } catch (e) { bad++; L('BAD ', e.message.slice(0, 300)) }
L(crashed ? 'CRASHED' : 'no crash', bad ? bad + ' BAD' : 'all good'); await br.close(); process.exit(bad || crashed ? 1 : 0)
