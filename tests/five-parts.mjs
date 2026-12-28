export async function look({ page, js, ok, pic, still, five, tap, say, phone, wait }) {
  if (await page.locator('#tab-look').count()) await tap('#tab-look')
  await wait(400); await pic('0')
  for (const n of ['sphere', 'path', 'me', 'water', 'fog']) {
    await five(n); await wait(500)
    if (await page.locator('.bring').count()) { say('bring', n); await tap('.bring'); await still() }
    await pic(n)
    say(n, JSON.stringify(await js(() => handles.stage.seen().tags.filter((t) => !t.hidden).map((t) => t.id))))
  }
}
export async function edit({ page, js, ok, pic, still, five, tap, say, phone, wait, own, cam, pull, id, ready }) {
  if (await page.locator('#tab-look').count()) await tap('#tab-look')
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const bring = async () => { if (await page.locator('.bring').count()) { await tap('.bring'); await still() } }
  const state = (n) => page.locator(`[data-part="${n}"] .whose`).innerText()
  // The cross missed the scan: the button beside the words brings it back, then once more.
  const shown = async (again) => { const b = page.locator('.said button:has-text("Show the scan")'); if (!(await b.count())) return; await pic('missed'); await tap('.said button:has-text("Show the scan")'); await still(); await pic('shown'); say('scan shown again'); await tap('.' + again); await wait(400) }
  await five('sphere'); await wait(400); await bring()
  await pull('Sphere larger or smaller', -40, 0, { pic: 'sphere-drag' })
  await wait(300)
  const s = (await own()).scene?.sphere; ok('edge dragged', s?.r > 0 && s.c.length === 3, s); ok('says yours', /Yours/.test(await state('sphere')), await state('sphere'))
  await pull('Move the sphere', 30, 20); const s2 = (await own()).scene?.sphere; ok('middle dragged', !eq(s2.c, s.c) && s2.r === s.r, s2)
  await tap('.five .usual button:has-text("Reset")'); await wait(200); ok('reset', !(await own()).scene?.sphere, await own())
  await tap('.bar [aria-label="Undo"]'); await wait(200); ok('undo of the reset', eq((await own()).scene?.sphere, s2), await own())
  await five('path'); await wait(400); await bring()
  await pull('In: drag it', 30, -30); const p = (await own()).scene?.path; ok('In dragged', !!p?.in && p.via.length === 3, p)
  await pull('Dot 1: drag it', 0, 30, { pic: 'dot-drag' }); await wait(200)
  ok('dot 1 is chosen', await page.locator('.within > .dots-row button[aria-pressed=true]').innerText() === '1')
  const c0 = await cam()
  await tap('.pair button:has-text("Remove dot 1")'); await wait(200); ok('dot removed', (await own()).scene.path.via.length === 2)
  // a press on the line, between the last dot and Out
  const at = await js(() => { const t = studio.camera.scan; const c = handles.ctx(); const tr = handles.parts.track(c); const { width, height, left, top } = studio.site.gl.domElement.getBoundingClientRect(); const pts = handles.parts.pointsOf(c); const o = []; for (let i = 0; i <= 60; i++) o.push(handles.simple.ride(tr, i / 60, [0, 0, 0]).eye); const scr = o.map((q) => { const v = t.world(q).project(studio.site.cam); return [left + ((v.x + 1) / 2) * width, top + ((1 - v.y) / 2) * height] }); const gr = [...document.querySelectorAll('.grip')].map((e) => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] }); let best, far = 0; for (const q of scr) { const d = Math.min(...gr.map((g) => Math.hypot(g[0] - q[0], g[1] - q[1]))); if (d > far && document.elementFromPoint(...q)?.closest('.glass')) { far = d; best = q } } return [best, far] })
  say('line', JSON.stringify(at)); phone ? await page.touchscreen.tap(...at[0]) : await page.mouse.click(...at[0]); await wait(400)
  await tap('.hands .press:has-text("Dot here")'); await wait(300)
  ok('a press on the line offers a dot there', (await own()).scene.path.via.length === 3, (await own()).scene.path)
  ok('and no comment', await js(() => !studio.now().mark)); await pic('path-added')
  // Use this view
  const c1 = await cam(); ok('editing never moved the camera', eq(c0, c1))
  await tap('.within > .dots-row button:has-text("Out")'); await tap('.five button:has-text("Use this view")'); await wait(200)
  const o = (await own()).scene.path; ok('Out is where one stands', c1[0].every((v, i) => Math.abs(v - o.out[i]) < 0.02), [c1, o]); ok('and nothing jumped', eq(c1, await cam()))
  await pic('path-use'); await bring(); await pic('path-use-all')
  // Play and slider: they move the small picture and the camera on the line, never the big one (path/second.ts)
  const bar = page.locator('.peek .ride'); const cam0 = await cam()
  await bar.locator('input').evaluate((e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 500); e.dispatchEvent(new Event('input', { bubbles: true })) }); await wait(1300); await pic('ride-mid')
  ok('the slider stands on the path', (await js(() => peek.use.getState().t)) === 0.5)
  const b0 = await js(() => peek.use.getState().t); await bar.locator('.start').click(); await wait(1500); const b1 = await js(() => peek.use.getState().t); ok('Play goes on from there', b1 > b0 + 0.05, [b0, b1]); await bar.locator('.start').click()
  ok('the small picture was drawn', (await js(() => peek.cost.times)) > 1); ok('the big one stayed', eq(cam0, await cam()))
  await five('me'); await wait(300); await bring(); await tap('.five button:has-text("Put it here"), .five button:has-text("Put a pin here")'); await wait(300); await shown('five button:has-text("Put it here"), .five button:has-text("Put a pin here")'); const me = (await own()).scene.me; ok('pin put here', me?.sure >= 0.5 && me.from === 'seen', me)
  await tap('.five .choice button:has-text("A guess")'); await wait(200); ok('a guess', (await own()).scene.me.sure === 0.3); await pic('me')
  await five('water'); await wait(300); await tap('.five button:has-text("Add water here")'); await wait(500); await shown('five button:has-text("Add water here")'); const w = (await own()).scene.water; ok('water added', w?.length >= 1, w?.at(-1)); await bring()
  await pull('Larger or smaller', 40, 0); await pull('Higher or lower', 0, -14); await pull('Move the water', 30, 10, { pic: 'water-drag' }); await wait(500); const w2 = (await own()).scene.water; ok('water moved, lifted, larger', w2.at(-1).level > w.at(-1).level && !eq(w2.at(-1).outline, w.at(-1).outline), w2.at(-1)); await pic('water')
  await five('fog'); await wait(200); await page.locator('.five input[type=range]').evaluate((e) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 0.9); e.dispatchEvent(new Event('input', { bubbles: true })) }); await wait(500); ok('fog', (await own()).scene.fog === 0.9); await pic('fog9')
  await tap('.savebar .go'); await wait(1500); const saved = await js(() => studio.now().saved[studio.now().id]); ok('saved', saved?.scene?.fog === 0.9 && !!saved.scene.path?.in && !!saved.scene.sphere && !!saved.scene.me, saved); await pic('saved')
  // "Where was this?" stands above them and is no part.
  const five_ = await js(() => Object.fromEntries([...document.querySelectorAll('.five:not(.where) section')].map((s) => [s.dataset.part, s.querySelector('.whose').innerText]))); ok('all are yours now', Object.values(five_).every((v) => /Yours/.test(v)), five_)
}
export async function board({ page, url, js, ok, pic, wait, say, tap, ready }) {
  await page.goto(url); await page.waitForFunction(() => window.studio?.site.stage && studio.get().ready, null, { timeout: 60000, polling: 200 })
  await js(() => studio.tell ? studio.tell({ screen: 'board', tab: 'keep' }) : null); await wait(300)
  if (!(await page.locator('.board').count())) { await tap('.top-bar button:has-text("All splats")'); await wait(500); await tap('.groups button:has-text("Accepted")') }
  await wait(1200); await pic('top')
  const next = page.locator('.board .onward:has-text("Next to check")'); say(await next.innerText()); await next.click(); await ready(); await wait(1200); await pic('next')
  ok('the first doubtful part is open', await page.locator('.five section.open').count() === 1, await js(() => handles.use.getState().key))
  await tap('.five button:has-text("Looks right")'); await wait(300); const n = await js(() => document.querySelector('.five section.open .whose').innerText); ok('looked at: no doubt any more', /Automatic/.test(n), n)
}
export async function more({ page, js, ok, pic, tap, wait, own, five }) {
  if (await page.locator('#tab-look').count()) await tap('#tab-look')
  await tap('.spare > h3 button'); await wait(500); await page.locator('.spare').evaluate((e) => e.scrollIntoView()); await wait(200); await pic('open')
  for (const g of ['How it is shown', 'Closer view', 'Way in and out', 'Mood']) { await tap(`.fold h3 button:has-text("${g}")`); await wait(500); await page.locator('.fold.open').evaluate((e) => e.scrollIntoView()); await pic(g.replace(/ /g, '-')) }
}
export async function old({ page, js, ok, pic, tap, wait, own, five, still }) {
  await tap('#tab-look').catch(() => {})
  const st = () => js(() => Object.fromEntries([...document.querySelectorAll('.five:not(.where) section')].map((s) => [s.dataset.part, s.querySelector('.whose').innerText.replace(/\s+/g, ' ') + ' | ' + s.querySelector('em').innerText])))
  const a = await st(); console.log(a); ok('old values count as own', ['sphere', 'path', 'me', 'fog'].every((k) => /Yours/.test(a[k]))); ok('nothing written by looking', await js(() => !studio.now().drafts[studio.now().id]))
  await five('path'); await wait(500); if (await page.locator('.bring').count()) { await tap('.bring'); await still() } await pic('path')
  await five('sphere'); await wait(300); await tap('.five .usual button:has-text("Reset")'); await wait(300); const b = await st(); ok('reset goes to what was worked out, not back to the old', /Automatic/.test(b.sphere), b)
  await tap('.savebar .go'); await wait(1500); const s = await js(() => studio.now().saved[studio.now().id]); ok('the others stay saved as they were', s.scene.look.haze === 0.5 && s.scene.dan && s.scene.walk && !s.scene.clean?.reach, s)
}
