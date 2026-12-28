import { start } from './browse.mjs'
const [url, out, id, phone] = process.argv.slice(2), P = phone === 'phone'
if (/5230/.test(url)) throw 1
const t = await start(url, out, P), { page, say, js, wait, pic } = t
const k = id.slice(-4) + '-', T = Date.now()
const press = async (l) => { try { P ? await l.tap({ timeout: 5000 }) : await l.click({ timeout: 5000 }); return true } catch (e) { say('CANNOT PRESS', String(e).slice(0, 200)); return false } }
const cam = () => js(() => { const c = studio.site.cam; return c.position.toArray() })
const moved = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(2)
const text = () => js(() => document.querySelector('.panel')?.innerText.replace(/\n+/g, ' | ').slice(0, 900))
await page.goto(url + 'camino/?id=' + id)
const ready = () => page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready && !studio.site.stage.rig.flight, null, { timeout: 45000 })
await ready(); await wait(2500); await press(page.locator('#tab-look')); await wait(300)
let c = await cam()
await press(page.locator('button:has-text("Show all settings")')); await wait(1200); await pic(k + 'all'); say('all: cam moved', moved(c, await cam())); say('grips', await js(() => [...document.querySelectorAll('.grip')].filter((g) => g.getBoundingClientRect().width).map((g) => g.getAttribute('aria-label')).join(', ')))
await press(page.locator('button:has-text("Show all settings"), button.every')); 
for (const g of ['Where it stands', 'How it is shown', 'Clean up', 'Way in and out']) {
  c = await cam(); if (!await press(page.locator('.fold h3 button', { hasText: g }))) continue; await wait(900); await pic(k + g.replaceAll(' ', '')); say(g, 'cam moved', moved(c, await cam())); say(await js((g) => [...document.querySelectorAll('.fold.open')].map((e) => e.innerText.replace(/\n+/g, ' | ')).join('').slice(0, 900), g))
  if (g === 'How it is shown') {
    const l = page.locator('.fold.open .line .head').first(); c = await cam(); await press(l); await wait(1500); await pic(k + 'circle'); say('first line', await l.innerText(), 'cam', moved(c, await cam()))
    const grips = await js(() => [...document.querySelectorAll('.grip')].map((g) => { const b = g.getBoundingClientRect(); return [g.getAttribute('aria-label'), Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), Math.round(b.width)] }).filter((g) => g[3])); say('grips', grips)
    if (grips[0]) { const [, x, y] = grips[0]; c = await cam(); if (P) await t.swipe([x, y], [x - 30, y - 20]); else { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 60, y - 20, { steps: 10 }); await pic(k + 'dragging'); await page.mouse.up() } await wait(1200); await pic(k + 'dragged'); say('dragged; cam moved', moved(c, await cam()), await l.innerText()) }
  }
  if (g === 'Clean up') { const b = page.locator('.fold.open button', { hasText: /Box|Ball|Take out|Add/ }).first(); if (await b.count()) { say('press', await b.innerText()); await press(b); await wait(700); const [x, y] = P ? [180, 220] : [520, 420]; P ? await page.touchscreen.tap(x, y) : await page.mouse.click(x, y); await wait(1300); await pic(k + 'clean-shape'); say(await js(() => document.querySelector('.fold.open')?.innerText.replace(/\n+/g, ' | ').slice(0, 700))) } }
  if (g === 'Way in and out') { const b = page.locator('button:has-text("Play the way in and out")'); if (await b.count()) { await press(b); for (const i of [1, 2, 3, 4]) { await wait(2500); await pic(k + 'way' + i) } await page.keyboard.press('Escape'); await wait(900); await pic(k + 'way-end') ; say('after film cam', moved(c, await cam())) } }
}
const sv = page.locator('.savebar .go'); if (await sv.count()) { c = await cam(); await press(sv); await wait(1500); say('save says', await js(() => document.querySelector('.savebar')?.innerText), 'cam', moved(c, await cam())) } else say('no save bar')
if (Date.now() - T < 62000) { await page.reload(); await ready(); await wait(2000); await pic(k + 'reloaded'); say('reloaded', await text()) }
await t.br.close()
