// What was repaired after the reviews of the joined version, tried as a visitor.
//   bash gpu.sh node tests/join-fixes.mjs http://127.0.0.1:5341/ tests/pictures/fixes <part> [phone]
// parts: padron, stops=<id,id,...>, wheel, night (a day's title), weak (no server needed: the first files never come)
import { start } from './browse.mjs'
const [url, out, what, shape] = process.argv.slice(2)
const [part, list] = what.split('=')
const t = await start(url, out, shape === 'phone'), { page, js, wait, pic } = t
const ok = (name, good, ...more) => { t.say(good ? 'ok  ' : 'FAILED', name, ...more); if (!good) process.exitCode = 1 }
const go = async (id) => {
  await page.goto('about:blank'); await page.goto(url + '#' + id)
  await page.waitForFunction((id) => window.camino?.get().ready && camino.get().active === id && !camino.rig.flight && camino.splats.formOf(id) > 0.99, id, { timeout: 40000, polling: 100 }).catch(() => t.say('NOT READY', id)); await wait(1800)
}
const forms = () => js(() => Object.fromEntries([...camino.splats.live].map(([k, l]) => [k, +l.fx.t.value.toFixed(2)])))
const rig = () => js(() => ({ mode: camino.get().mode, active: camino.get().active, km: +(camino.rig.s / 1000).toFixed(2), dist: +camino.rig.pose.dist.toFixed(1), az: +camino.rig.pose.az.toFixed(3), room: +camino.rig.room.toFixed(2) }))
if (part === 'padron') {
  await go('drone-0084'); let f = await forms()
  ok('the convent stands and the phone scan inside does not', f['drone-0084'] > 0.99 && !(f['luma-padron-church'] > 0), f); await pic('padron-convent')
  await go('luma-padron-church'); f = await forms()
  ok('the stop of the church shows the house from outside', f['drone-0084'] > 0.99 && !(f['luma-padron-church'] > 0), f, await rig()); await pic('padron-church')
  await page.getByRole('button', { name: 'Explore freely' }).click(); await wait(5500); f = await forms()
  ok('looked at closely it is the room, without the house', f['luma-padron-church'] > 0.95 && !(f['drone-0084'] > 0), f, await rig()); await pic('padron-inside')
  await page.getByRole('button', { name: 'Back to the walk' }).click(); await wait(5000); f = await forms()
  ok('and outside again', f['drone-0084'] > 0.95 && !(f['luma-padron-church'] > 0), f); await pic('padron-back')
} else if (part === 'stops') for (const id of list.split(',')) { await go(id); await pic('stop-' + id); t.say(id, await rig(), await forms(), await js(() => +camino.scenery.companion.shown.toFixed(2))) }
else if (part === 'closer') for (const id of list.split(',')) {
  await go(id); await page.getByRole('button', { name: 'Explore freely' }).click(); await wait(4500); await pic('closer-' + id)
  for (const dir of [1, -1]) { for (let k = 0; k < 4; k++) await js((d) => camino.rig.orbit(d, 0), dir); await wait(1500); t.say(id, dir, await rig()); await pic(`closer-${id}-turned${dir > 0 ? 1 : 2}`) }
}
else if (part === 'wheel') for (const id of (list ?? 'drone-0098,drone-0062').split(',')) for (const n of [8, 14, 25]) {
  await go(id); const a = await rig()
  await page.getByRole('button', { name: 'Explore freely' }).click(); await wait(4000)
  for (let k = 0; k < n; k++) { await page.mouse.wheel(0, 120); await wait(70) }
  await wait(5000); const b = await rig()
  ok(`${n} notches out of ${id} end beside it`, b.mode === 'path' && Math.abs(b.km - a.km) < 0.05, a, b)
  if (n === 14) { await page.mouse.wheel(0, 120); await wait(300); for (let k = 0; k < 6; k++) { await page.mouse.wheel(0, 120); await wait(60) } await wait(2500); const c = await rig(); ok('and the next push walks on', c.km > b.km + 0.01, c) }
}
else if (part === 'near') for (const id of list.split(',')) { // on the way down to a scan
  await go(id); for (const d of [1100, 600]) { await js(([id, d]) => { const { rig } = camino, v = rig.stops.find((v) => v.p.id === id); rig.u = rig.uGoal = v.u0 - d; rig.put() }, [id, d]); await wait(3500); t.say(await rig(), await forms()); await pic(`near-${id}-${d}`) }
}
else if (part === 'fly') {
  await go('drone-0062'); const next = page.locator('button[aria-label="Next scan"]')
  for (let k = 0; k < 4; k++) { const a = Date.now(); await next.click(); await wait(100); await page.waitForFunction(() => !camino.rig.flight && camino.splats.formOf(camino.get().active) > 0.99, null, { timeout: 15000, polling: 50 }); t.say('next', Date.now() - a, 'ms', await rig()) }
  const s = await js(() => camino.rig.stops.map((v) => v.p.id)); const i = s.indexOf((await rig()).active)
  await next.click(); await wait(700); await next.click(); await wait(6000); const r = await rig(); ok('a second press goes straight to the one after', r.active === s[i + 2], r)
}
else if (part === 'weak') {
  await page.route('**/data/terrain.json', (r) => r.abort()); await page.goto(url); await wait(9000); await pic('weak')
  ok('it says so in plain words', (await page.locator('body').innerText()).includes('The connection is weak')); ok('there is a button', await page.getByRole('button', { name: 'Try now' }).isVisible())
  await page.unroute('**/data/terrain.json'); await page.waitForFunction(() => window.camino?.get().ready, null, { timeout: 40000 }); ok('it goes on by itself', true); await pic('weak-over')
}
await t.br.close()
