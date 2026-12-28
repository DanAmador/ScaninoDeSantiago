import { start } from './browse.mjs'
const [url, out, id, phone] = process.argv.slice(2), P = phone === 'phone'
if (/5230/.test(url)) throw 1
const t = await start(url, out, P), { page, say, js, wait, pic } = t
const k = id.slice(-4) + '-'
const tapOn = async (l) => P ? l.tap() : l.click()
const cam = () => js(() => { const c = studio.site.cam; return [...c.position.toArray(), ...c.quaternion.toArray()].map((v) => +v.toFixed(3)) })
const moved = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(2)
const panel = () => js(() => document.querySelector('.panel')?.innerText.replace(/\n+/g, ' | ').slice(0, 1100))
await page.goto(url + 'camino/?id=' + id)
await page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready && !studio.site.stage.rig.flight, null, { timeout: 45000 })
await wait(3500); let c = await cam(); const c0 = c; await tapOn(page.locator('#tab-look')); await wait(400)
await tapOn(page.locator('button:has-text("Go through them")')); await wait(1500)
for (let n = 0; n < 12; n++) {
  const d = await cam(); say(n, 'cam moved', moved(c, d), 'from start', moved(c0, d)); c = d; say(await panel()); await pic(k + 'tip' + n)
  const bs = await js(() => [...document.querySelectorAll('.panel button')].map((b) => b.innerText.replace(/\s+/g, ' ')).filter(Boolean)); 
  const f = page.locator('.panel button', { hasText: n % 3 === 2 ? /^Later/ : /^Looks right/ }).first()
  if (!(await f.count())) { say('buttons', bs.join(' / ')); break }
  const hold = page.locator('.panel button:has-text("Look through it")'); if (await hold.count()) { await tapOn(hold.first()); await wait(1600); await pic(k + 'tip' + n + '-through') }
  say('press', await f.innerText()); await tapOn(f); await wait(1700)
}
say(await panel())
await pic(k + 'after')
const sv = page.locator('.savebar .go'); if (await sv.count()) { await tapOn(sv); await wait(1500); say('after save', await js(() => document.querySelector('.savebar')?.innerText)); await pic(k + 'saved'); say('camera while saving', moved(c, await cam())) }
await page.reload(); await page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && !studio.site.stage.rig.flight, null, { timeout: 45000 }); await wait(2500); say('after reload cam', moved(c, await cam())); await pic(k + 'reloaded'); say(await panel())
await t.br.close()
