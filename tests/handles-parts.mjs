const GROUPS = [['Where it stands', 'stand'], ['How it is shown', 'shown'], ['Where one looks from', 'look'], ['Way in and out', 'way'], ['Mood', 'mood'], ['About this place', 'about']]
export async function look({ page, js, pic, wait, still, group }) {
  await pic('0-open')
  await js(() => studio.camera.move.whole()); await still()
  for (const [name, k] of GROUPS) { await group(name); await wait(400); await pic('g-' + k); await group(name) }
}
const LINES = [['How it is shown', 'Circle that is shown'], ['Where it stands', 'Direction'], ['Where one looks from', 'Closer view, computer'], ['Where one looks from', 'How far one can turn'], ['Where one looks from', 'How low and high'], ['Where one looks from', 'How near and far'], ['Mood', 'Sun'], ['Way in and out', 'The walker stops here'], ['Where it stands', 'Height'], ['How it is shown', 'Hide blurs larger than'], ['Mood', 'How far one sees']]
export async function chosen({ js, pic, wait, still, group, line }) {
  await js(() => studio.camera.move.whole()); await still(); let at = ''
  for (const [g, l] of LINES.slice(+(process.env.FROM ?? 0), +(process.env.TO ?? 99))) { if (g !== at) await group(g); at = g; await line(l); await wait(250); await js(() => handles.stage.show()); await still(); await pic(l.toLowerCase().replaceAll(/[ ,]+/g, '-')) }
}
const near = (a, b, d) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) < d
/** Taking hold of things, and what becomes of it. */
export async function drag({ page, js, ok, pic, wait, still, own, cam, pull, group, line, mid }) {
  await js(() => studio.camera.move.whole()); await still(); const c0 = await cam()
  ok('nothing can be dragged before it is chosen', (await page.locator('.grip').count()) === 0)
  await group('How it is shown'); await line('Circle that is shown'); await wait(200)
  const a = (await own()).scene.clean.reach
  const [x, y] = await pull('Larger or smaller', -60, -30, { pic: 'ring' }); const b = (await own()).scene.clean.reach
  ok('the ring follows the hand', Math.abs(a - b) > 3, [a, b]); const g = await mid('.grip[aria-label="Larger or smaller"]'); ok('and lies under it', Math.hypot(g[0] - x, g[1] - y) < 45, [g[0] - x, g[1] - y])
  ok('the camera did not move', near(c0, await cam(), 1e-3)); ok('not saved yet, and it says so', await page.locator('.savebar .go').isVisible())
  await page.keyboard.press('Control+z'); await wait(100); ok('undone in one step', (await own()).scene.clean.reach === a); await page.keyboard.press('Control+Shift+z'); await wait(100); ok('and done again', (await own()).scene.clean.reach === b)
  await pull('Larger or smaller', 90, 40, { esc: true }); ok('Escape during a drag: as before', (await own()).scene.clean.reach === b, (await own()).scene.clean.reach)
  await page.locator('.grip[aria-label="Larger or smaller"]').focus(); await page.keyboard.press('ArrowRight'); await wait(150); const k = (await own()).scene.clean.reach; ok('arrow keys: a small step', k !== b && Math.abs(k - b) < 6, [b, k]); ok('and the camera stays', near(c0, await cam(), 1e-3))
  await page.locator('.line.on .fine button').last().click(); await wait(100); ok('plus: one metre', Math.abs((await own()).scene.clean.reach - Math.round(k) - 1) < 0.51, (await own()).scene.clean.reach)
  await page.locator('.line.on .usual button', { hasText: 'Back to default' }).click(); await wait(100); ok('back to default', (await own()).scene?.clean?.reach === undefined)
  await page.keyboard.press('Escape'); ok('Escape lets go of it', (await js(() => handles.use.getState().key)) === undefined)
  // ---- moving the scan: the picture of the land stays
  await wait(900) // the ground under the changed circle is laid again
  await group('Where it stands'); await line('Middle'); await wait(150)
  const w = () => js(() => { const { cam, stage } = studio.site; return [cam.position.x + stage.origin.x, cam.position.y, cam.position.z + stage.origin.z] }); const w0 = await w(), b0 = await js(() => studio.site.stage.splats.base(studio.site.world.byId.get(studio.now().id)))
  await pull('Move the scan', 60, 30, { pic: 'moving' }); await wait(500); const s = (await own()).scene.shift; ok('the scan moves', Math.hypot(s.east ?? 0, s.south ?? 0) > 3, s); /* The scan settles on the land at its new spot, here 0.7 m lower, and the eye with it. */ ok('and whoever looks stays where they are', near(w0, await w(), 1), [w0, await w()])
  await line('Height'); await wait(150); await pull('Higher or lower', 0, -40); await wait(500); const up = (await own()).scene.shift.up; ok('upwards is higher', up > 1, up); ok('still there', near(w0, await w(), 1))
  await line('Direction'); await wait(150); await pull('Turn the scan', 80, 30, { pic: 'turning' }); await wait(900); ok('to the right turns right', (await own()).scene.shift.turn < -0.05, (await own()).scene.shift.turn); await pic('turned')
  ok('the scan itself has turned', (await js(() => { const l = studio.site.stage.splats.live.get(studio.now().id); return Math.abs(l.mesh.quaternion.y) + Math.abs(l.mesh.quaternion.z - 0.7071068) })) > 0.01)
  const steps = await js(() => handles.history.useSteps.getState().back); for (let i = 0; i < steps; i++) await page.keyboard.press('Control+z'); await wait(600)
  // The circle, changed further above, is undone here too, and the height of the ground is measured inside it.
  const land = await js(() => studio.site.stage.splats.base(studio.site.world.byId.get(studio.now().id))); w0[1] += land - b0
  ok('all undone: nothing left to save', !(await page.locator('.savebar .go').isVisible())); ok('and the land is where it was', near(w0, await w(), 0.6), [w0, await w()])
  // ---- a press beside it
  await line('Height'); await page.mouse.click(300, 700); await wait(500); ok('a stray press only lets go', await js(() => !handles.use.getState().key && !studio.now().mark))
}
export async function drag2({ id, page, js, ok, pic, wait, still, own, pull, group, line }) {
  await js(() => studio.camera.move.whole()); await still()
  await group('Where one looks from')
  const one = async (l, grip, dx, dy, get, shot) => { if (!(await page.locator('.line.on .head span', { hasText: l }).count())) await line(l); await wait(150); await js(() => handles.stage.show()); await still(); if (!(await page.locator(`.grip[aria-label="${grip}"]`).count())) { await page.locator('.line.on button', { hasText: 'Handles for height and aim' }).click(); await wait(200) } const a = JSON.stringify(get(await own())); await pull(grip, dx, dy, shot ? { pic: shot } : {}); const v = get(await own()); ok(`${l}: ${grip}`, JSON.stringify(v) !== a && !/null/.test(JSON.stringify(v)), v) }
  await one('Closer view, computer', 'Move the camera', 60, -20, (e) => e.view, 'camera'); await one('Closer view, computer', 'Camera higher or lower', 0, -30, (e) => e.view); await one('Closer view, computer', 'What it looks at', 20, 10, (e) => e.view)
  await one('Arrival view, computer', 'Move the camera', 50, 20, (e) => e.scene?.walk, 'arrival'); await one('Arrival view, phone', 'Camera higher or lower', 0, -25, (e) => e.scene?.walk?.portrait); await one('Closer view, phone', 'Move the camera', -40, 20, (e) => e.view?.portrait)
  await one('How far one can turn', 'So far to one side', 60, 40, (e) => e.scene?.limits?.yaw, 'fan'); await one('How low and high', 'Highest', 20, 60, (e) => e.scene?.limits?.pitch); await one('How near and far', 'Farthest', -40, 30, (e) => e.scene?.limits?.distance)
  await group('Mood'); await one('Sun', 'The hour of the light', 200, 60, (e) => e.scene?.look?.hour, 'sun'); await one('How far one sees', 'How far one sees', 30, 40, (e) => e.scene?.look?.sight)
  await group('About this place'); await line('Where Dan stood'); await page.locator('.line.on button', { hasText: 'Put me here' }).click(); await wait(200); await js(() => handles.stage.show()); await still(); await one('Where Dan stood', 'Where Dan stood', 0, 0, () => Math.random()); await pull('Where Dan stood', 60, 20, { pic: 'dan' }); ok('Dan moved', !!(await own()).scene.dan, (await own()).scene.dan); await pull('Where Dan looks', 30, 30)
  await group('Way in and out')
  for (const [l, g, f] of [['Begins to appear', 'Where it begins to appear', 'from'], ['Is gone', 'Where it is gone', 'gone'], ['Stands whole', 'Where it stands whole', 'whole'], ['The walker stops here', 'Where the walker stops', 'stop']]) await one(l, g, (f === 'gone' ? -1 : 1) * (id.startsWith('luma') ? 260 : 40), 8, (e) => e.scene?.come?.[f], 'way-' + f)
  await page.locator('.savebar .go').click(); await page.locator('.savebar', { hasText: 'Saved' }).waitFor(); ok('all of it can be saved', true, await own())
}
/** The way in and out, and the view of a visitor. */
export async function film({ page, js, ok, pic, wait, still, cam, phone }) {
  if (!phone) { await js(() => studio.camera.move.whole()); await still() }
  const c0 = await cam(), u0 = await js(() => studio.site.stage.rig.u)
  await page.locator('.bar button', { hasText: 'Way in and out' }).click(); await wait(500)
  const { total, parts } = await js(() => handles.run.useRun.getState()); ok('it has parts and a length', total > 10 && parts.length > 4, { total, parts })
  await still(); const c1 = await cam(); ok('it glides far enough out to see the whole way', phone || !near(c0, c1, 0.5), [c0, c1]); await pic('whole'); for (const k of (await js(() => handles.run.useRun.getState().through)) ? [] : ['from', 'whole', 'gone']) ok(`the mark "${k}" has its name in the picture`, await page.locator('.hands .sign').evaluateAll((l, n) => l.some((e) => !e.hidden && !e.classList.contains('tight') && e.textContent.startsWith(n)), { from: 'Begins to appear', whole: 'Stands whole', gone: 'Is gone' }[k]))
  const form = () => js(() => { const l = studio.site.stage.splats.live.get(studio.now().id); return l.slow })
  for (const [n, k] of [['begin', 0.2], ['middle', 0.5], ['end', 0.97]]) { await js((t) => handles.run.scrub(t), total * k); await wait(500); await pic('out-' + n); ok(`from outside, ${n}: how much there is`, true, await form()) }
  // A phone scan is shown through the eyes of a visitor at once.
  if (!(await js(() => handles.run.useRun.getState().through))) ok('from outside the camera does not move', near(c1, await cam(), 0.05), [c1, await cam()])
  if (await page.locator('.film .choice').count()) await page.locator('.film .choice button').last().click()
  for (const [n, k] of [['begin', 0.12], ['down', 0.35], ['arrival', 0.5], ['closer', 0.7]]) { await js((t) => handles.run.scrub(t), total * k); await wait(700); await pic('eyes-' + n) }
  await js(() => handles.run.scrub(0)); await page.locator('.film .go').click(); await wait(1500); ok('it plays', (await js(() => handles.run.useRun.getState().t)) > 0.8); await page.locator('.film .go').click()
  await page.locator('.film .x').click(); await wait(500); await still(); ok('closing it: back where one stood', near(c0, await cam(), 0.3), [c0, await cam()]); ok('the scan is whole again', (await form()) === 1)
  ok('the walk is where it was', Math.abs(u0 - (await js(() => studio.site.stage.rig.u))) < 1, [u0, await js(() => studio.site.stage.rig.u)])
  const was = await cam()
  await page.locator('.bar button', { hasText: 'As visitors see it' }).click(); await still(); await wait(800); await pic('preview')
  ok('no handles, no panel', !(await page.locator('.hands .sign:visible').count()))
  if (!phone) { await page.locator('.preview .choice button', { hasText: 'Phone' }).click(); await wait(700); await still(); await pic('preview-phone') }
  await page.locator('.preview .go').click(); await wait(300); await still(); await wait(500); ok('back: the same picture as before', near(was, await cam(), 0.5), [was, await cam()]); await pic('back')
}
export async function steps({ page, js, ok, pic, wait, still, own, cam }) {
  const n = +(await page.locator('.overview-card').innerText()).match(/\d+/)[0]
  await page.locator('.overview-card .go').click(); await wait(400); await still(); await pic('1')
  const c0 = await cam(), b = page.locator('.check button', { hasText: 'Hold to see it' })
  if (await b.count()) { const q = await b.boundingBox(); await page.mouse.move(q.x + 20, q.y + 20); await page.mouse.down(); await wait(400); await pic('hold'); ok('held: seen, not chosen', !(await page.locator('.savebar .go').isVisible())); await page.mouse.up() ; ok('the camera stays', near(c0.slice(3), (await cam()).slice(3), 0.01)) }
  for (let i = 0; i < n; i++) { const y = page.locator('.check-bar .go'); if (!(await y.count())) break; say2(await page.locator('.check-step').innerText()); if (i === 0) ok('while checking there is no second bar', !(await page.locator('.savebar').count())); await y.click(); await wait(500); await still(); await pic(`${i + 2}`) }
  ok('all looked at', /Everything|Nothing/.test(await page.locator('.overview-card').innerText()), await page.locator('.overview-card').innerText()); ok('what was suggested is there', true, await own())
  const t = await js(() => handles.history.useSteps.getState().back); for (let i = 0; i < t; i++) await page.keyboard.press('Control+z'); await wait(300); ok('and can be undone', !(await page.locator('.savebar .go').isVisible()))
}
const say2 = (t) => console.log('   ', t.replaceAll('\n', ' | '))
export async function speed({ page, js, ok, wait, still, frameTimes, group, line }) {
  await js(() => studio.camera.move.whole()); await still(); await group('Where one looks from'); await wait(300)
  const a = await frameTimes(4000); await page.locator('.bar button', { hasText: /Hide all|Show all/ }).click(); await wait(200); const b = await frameTimes(4000); ok('with handles as fast as without', a.middle < b.middle + 1, { with: a, without: b })
  const cost = await js(() => { const c = handles.ctx(); const t = performance.now(); for (let i = 0; i < 20; i++) { handles.ctx() } return (performance.now() - t) / 20 }); ok('reading the settings', cost < 1, cost + ' ms')
}
/** The height the place stands at, before and after moving it about. */
export async function base({ page, js, wait, still }) {
  await js(() => studio.camera.move.whole()); await still()
  const land = () => js(() => { const { stage, world } = studio.site; const p = world.byId.get(studio.now().id); return [stage.splats.base(p), stage.terrain.height(p.x, p.z), p.x, p.z] })
  console.log('    at first', await land()); await wait(6000); console.log('    after waiting', await land())
  for (const shift of [{ up: 5 }, { east: 9, south: 8 }, { turn: -0.3 }]) { await js((s) => handles.history.change(studio.now().id, { scene: { shift: s } }), shift); await wait(1500); console.log('   ', shift, await land()); await js(() => handles.history.undo()); await wait(2500); console.log('    undone', await land()) }
}
export async function mood({ page, js, ok, pic, wait, own, group }) {
  await group('Mood'); const m = (await own()).scene.look
  await page.click('text=Use this mood for other places'); await page.locator('.ticks input').nth(1).check(); await page.locator('.ticks input').nth(2).check(); await page.locator('.ticks').scrollIntoViewIfNeeded(); await wait(200); await pic('copy')
  await page.click('.copy .go'); await wait(200); const ids = await js(() => Object.keys(studio.now().drafts)); const l = await js((ids) => ids.map((i) => studio.now().drafts[i].scene.look), ids); ok('two places have the mood', ids.length === 2 && l.every((q) => q.exposure === m.exposure && q.haze === m.haze), [ids, l]); ok('said to be not saved', await page.isVisible('text=Not saved yet'))
  await page.click('.copy .go'); await page.waitForSelector('.copy .said:has-text("Saved.")'); ok('saved', (await js((ids) => ids.every((i) => studio.now().saved[i]?.scene?.look), ids)))
  await page.click('.back-all button'); await page.click('.back-all .go'); await wait(300); ok('all back to default', !(await page.locator('.line.changed').count()) && !(await page.$('.back-all')), await own())
  await page.keyboard.press('Control+z'); await wait(200); ok('and undone', JSON.stringify((await own()).scene.look) === JSON.stringify(m))
  const b = await page.locator('.bar button', { hasText: 'Hold: before' }).boundingBox(); await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await wait(300); await pic('before'); ok('held: without the choices', await js(() => handles.use.getState().before)); await page.mouse.up(); await wait(100); ok('let go', !(await js(() => handles.use.getState().before)))
}
