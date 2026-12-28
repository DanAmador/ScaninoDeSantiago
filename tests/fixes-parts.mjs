// What two reviews found, so that it does not come back. Run by handles.mjs.
const near = (a, b, d) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) < d
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Pulling the picture up for a long time, low over the roofs. How dense it is around the camera, and never through anything. */
export async function lowdown({ page, js, ok, pic, wait, still }) {
  const now = () => js(() => { const { scan } = studio.camera, e = studio.site.cam.position.clone().applyMatrix4(scan.toPlace()); return [scan.tight(e), scan.crowdAt(e), ...e.toArray()] })
  let worst = 0; const reset = async () => { if (!(await page.$('.views .all'))) await page.click('.views > button'); await page.click('.views button:text-is("Reset view")'); await wait(900); await still() }
  for (const [n, x, y, dx, dy] of [['low', 500, 470, 0, -330], ['low-side', 350, 420, 160, -330], ['round', 620, 560, -420, -200]]) {
    const start = await now(); await page.mouse.move(x, y); await page.mouse.down()
    for (let i = 1; i <= 30; i++) { await page.mouse.move(x + (dx * i) / 30, y + (dy * i) / 30); await wait(14); if (i % 5 === 0) worst = Math.max(worst, (await now())[0]) }
    await pic(n); await page.mouse.up(); await still(); const end = await now(); worst = Math.max(worst, end[0]); ok(`${n}: it moved, and stopped with room around it`, dist(start.slice(2), end.slice(2)) > 2 && end[0] <= 1.001, end); await reset()
  }
  ok('never closer to anything than one can still see', worst <= 1.001, worst)
}

export async function fixes({ page, js, ok, pic, wait, still, own, cam, pull, group, line }) {
  // ---- all settings in the picture
  await js(() => studio.camera.move.whole()); await still(); await pic('all-before')
  ok('no points without a name', (await page.locator('.hands .sign:visible').count()) === 0)
  await page.click('.every'); await wait(900); await still(); await pic('all')
  const names = await page.locator('.hands .sign:visible').evaluateAll((l) => l.map((e) => e.innerText.replaceAll('\n', ' '))); ok('all settings: named, with their values', names.length >= 6 && names.every(Boolean), names)
  await page.click('.every'); await wait(200); ok('and put away again', (await page.locator('.hands .sign:visible').count()) === 0)
  // ---- handles with words, and room between them
  await group('Where one looks from')
  for (const l of ['How low and high', 'How near and far', 'How far one can turn', 'Closer view, computer']) {
    await line(l); await js(() => handles.stage.show()); await wait(700); await still(); await wait(150)
    const g = await page.locator('.hands .grip:visible').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.innerText.trim(), e.classList.contains('said')] }))
    let least = 1e9; g.forEach((a, i) => g.slice(i + 1).forEach((b) => { least = Math.min(least, Math.hypot(a[0] - b[0], a[1] - b[1])) }))
    ok(`${l}: room between the handles`, g.length > 0 && (g.length < 2 || least >= 60), [Math.round(least), g.map((q) => q[2])]); await pic(l.toLowerCase().replaceAll(/[ ,]+/g, '-'))
    if (l.startsWith('Closer')) ok('a camera begins with two buttons', g.length === 2, g.map((q) => q[2]))
  }
  // ---- outside the picture: an arrow that leads there
  await js(() => { const b = studio.camera.move.body; b.az += 2.2; b.pitch = 0.9 }).catch(() => {}); await js(() => studio.camera.move.whole()); await still()
  await js(() => studio.camera.lookFrom([0, 2000, 2], [0, 1900, -300])); await wait(900); await still(); await wait(300)
  const away = page.locator('.hands .sign.on.away'); if (await away.count()) { await pic('away'); await away.click(); await wait(900); await still(); ok('a press on it leads to the handle', !(await page.locator('.hands .sign.on.away').count())) } else ok('the chosen name points to its handle from outside', false)
  // ---- "Use my view now" from far away
  await js(() => studio.camera.lookFrom([0, 900, 1500], [0, 0, 0])); await wait(900); await still(); await wait(500); const a = JSON.stringify(await own())
  await page.locator('.line.on button', { hasText: 'Use my view now' }).click(); ok('from far away it asks first', await page.isVisible('text=Use it anyway?'), await page.locator('.line.on .tell').innerText().catch(() => '')); ok('and nothing has changed', JSON.stringify(await own()) === a); await pic('far'); await page.locator('.line.on button', { hasText: /^No$/ }).click()
  // ---- a drag taken back with Ctrl+Z
  await group('How it is shown'); await line('Circle that is shown'); await js(() => handles.stage.show()); await wait(800); await still()
  const b = await page.locator('.grip[aria-label="Larger or smaller"]').boundingBox(), before = JSON.stringify(await own()), back = await js(() => handles.history.useSteps.getState().back)
  await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x - 40, b.y - 10, { steps: 5 }); await wait(120); await page.keyboard.press('Control+z'); await wait(80); await page.mouse.up(); await wait(100)
  ok('Ctrl+Z in the middle of a drag takes back only that', JSON.stringify(await own()) === before && (await js(() => handles.history.useSteps.getState().back)) === back)
  // ---- "Hold to see it" that is never let go
  await page.keyboard.press('Escape'); if (await page.locator('.overview-card .go').count()) {
    await page.locator('.overview-card .go').click(); await wait(900); await still(); const h = page.locator('.check button', { hasText: 'Hold to see it' })
    if (await h.count()) { const q = await h.boundingBox(); await page.mouse.move(q.x + 20, q.y + 20); await page.mouse.down(); await wait(200); await page.keyboard.press('Escape'); await page.evaluate(() => handles.use.setState({ tip: undefined })); await wait(200); await page.mouse.up(); await wait(200)
      ok('leaving while it is held: the picture is as it is set', await js(() => { const { id, drafts, saved } = studio.now(), p = studio.site.world.byId.get(id), e = drafts[id] ?? saved[id] ?? {}; return (p.scene?.clean?.reach ?? null) === (e.scene?.clean?.reach ?? p.studio?.base?.scene?.clean?.reach ?? null) })) }
  }
}

/** A second device saves while this one has changes of its own. */
export async function devices({ page, js, ok, wait, own, id }) {
  const post = (value) => js(async ([id, value]) => { const all = await (await fetch('/scenes')).json(); const s = all.places[id]?.scene ?? {}; const r = await fetch('/scenes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, scene: { ...s, ...value } }) }); return r.ok ? '' : await r.text() }, [id, value])
  const ball = (x) => ({ kind: 'ball', at: [x, 5, 0], size: [3, 3, 3] }), set = (l) => js((shapes) => handles.history.change(studio.now().id, { scene: { clean: { shapes } } }), l)
  const there = () => js(async (id) => { const all = await (await fetch('/scenes')).json(); return all.places[id] }, id)
  await set([ball(1)]); await page.locator('.savebar .go').click(); await page.locator('.savebar', { hasText: 'Saved' }).waitFor()
  await set([ball(1), ball(2)]); const wrong = await post({ clean: { ...(await there()).scene.clean, shapes: [ball(1), ball(9)] } }); ok('the other device saves', !wrong, wrong)
  await page.locator('.savebar .go').click(); await page.locator('.savebar', { hasText: 'Saved' }).waitFor(); await wait(300)
  const l = (await there()).scene.clean.shapes.map((s) => s.at[0]).sort(); ok('both shapes are kept', JSON.stringify(l) === '[1,2,9]', l)
  await post({ clean: { ...(await there()).scene.clean, shapes: [ball(1), ball(2), ball(9), ball(7)] } }); await js(() => dispatchEvent(new Event('focus'))); await wait(700)
  ok('back in this window: what was saved elsewhere is here', (await own()).scene.clean.shapes.some((s) => s.at[0] === 7)); ok('and nothing is said to be unsaved', !(await page.locator('.savebar .go').isVisible()))
}

/** Two fingers on the bars, on the panel, one finger on each: the page never grows. */
export async function pinch({ page, js, ok, pic, wait, still, group }) {
  const t = await page.context().newCDPSession(page), send = (type, pts) => t.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) }), zoom = () => js(() => visualViewport.scale)
  const at = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b && [b.x + b.width / 2, b.y + b.height / 2] }
  const [bar, panel, tools] = [await at('.studio .bar'), await at('.panel'), await at('.tools')]
  for (const [n, a, b] of [['the bar', bar, bar], ['the panel', panel, panel], ['the buttons above', tools, tools], ['picture and panel', [195, 300], panel], ['bar and picture', bar, [195, 250]]]) {
    if (!a || !b) continue
    const p = (k) => [[a[0] - 20 - k, a[1] - k / 4], [b[0] + 20 + k, b[1] + k / 4]]; await send('touchStart', p(0).slice(0, 1)); await send('touchStart', p(0)); for (let k = 5; k < 110; k += 7) { await send('touchMove', p(k)); await wait(12) } await send('touchEnd', []); await wait(250)
    ok(`pinch on ${n}: the page stays`, (await zoom()) === 1, await zoom())
  }
  await still(); const y0 = await js(() => document.querySelector('.panel').scrollTop); await send('touchStart', [[195, 760]]); for (let k = 0; k < 200; k += 10) { await send('touchMove', [[195, 760 - k]]); await wait(12) } await send('touchEnd', []); await wait(400); ok('one finger still scrolls the panel', (await js(() => document.querySelector('.panel').scrollTop)) > y0 + 50)
  await pic('after')
}
