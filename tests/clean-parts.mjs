// Clean-up shapes with real events, for tests/handles.mjs: parts tidy, same, floaters, quick.
const button = (page, t) => page.locator('.studio button', { hasText: t })
const shown = (page, t) => page.locator('.seen button', { hasText: t })
const about = (js) => js(() => { const { count, arming, show, said } = clean.use.getState(); return { count, arming, show, said, key: handles.use.getState().key } })
const counted = async (page, js) => { await page.waitForTimeout(250); await page.waitForFunction(() => { const c = clean.use.getState().count, e = studio.now().drafts[studio.now().id]?.scene?.clean; return c && (c.each.length === (e?.shapes?.length ?? 0)) }, null, { polling: 100, timeout: 30000 }); await page.waitForTimeout(900); return (await about(js)).count }
/** Where on the picture something floats: the lonely point that lies highest above the place, in front. */
const floater = (js) => js(async () => {
  const { stage, cam } = studio.site, p = studio.site.world.byId.get(studio.now().id), l = stage.splats.live.get(p.id), V = cam.position.constructor
  if (!l.mesh.packedSplats) return { x: 400, y: 300 } // a light file: nothing to look through, so any spot in the clutter
  const score = await clean.ask({ what: 'score' }, p); l.mesh.updateWorldMatrix(true, false); const m = l.mesh.matrixWorld; cam.updateMatrixWorld()
  const found = []; const v = new V(), rect = studio.site.gl.domElement.getBoundingClientRect()
  l.mesh.packedSplats.forEachSplat((i, c, s, q, a) => { if (score[i] < 200 || a < 0.1) return; v.copy(c).applyMatrix4(m); const h = v.y; v.project(cam); if (Math.abs(v.x) > 0.55 || v.x > 0.3 || Math.abs(v.y) > 0.65 || v.z > 1) return; found.push({ h, i, ndc: v.clone(), size: Math.max(s.x, s.y, s.z), x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height }) })
  globalThis.why = [score?.length, l.mesh.packedSplats.numSplats, found.length, [...score].filter((q) => q >= 200).length]
  // Only what can be seen: the site hides points outside its circle, and near ones hide far ones.
  found.sort((a, b) => b.h - a.h); const back = studio.camera.scan.toPlace().invert()
  for (const f of found) { const at = studio.camera.scan.speck(f.ndc); if (at && Math.abs(at.applyMatrix4(back).project(cam).z - f.ndc.z) < 2e-3) return { ...f, ndc: undefined } }
})
const near = (a, b, d) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))) < d

/** Placing, moving, turning, sizing; red and gone; on and off; copy; undo; save. */
export async function tidy({ phone, page, js, ok, pic, wait, still, own, cam, pull, group, line, mid }) {
  await js(() => studio.camera.move.whole()); await still(); const c0 = await cam()
  await group('Clean up'); await wait(200); await pic('1-group')
  const spot = await floater(js); ok('something floats here', !!spot, spot ?? (await js(() => globalThis.why)))
  const list = async () => (await own()).scene?.clean?.shapes ?? []
  await button(page, 'Box').click(); await wait(100); ok('it asks for a press', await page.locator('.arming').isVisible()); await pic('2-press')
  await page.keyboard.press('Escape'); await wait(80); ok('Escape: no shape', !(await page.locator('.arming').count()) && !(await list()).length)
  await button(page, 'Box').click(); await page.mouse.click(spot.x, spot.y); await page.waitForFunction(() => handles.use.getState().key === 'shape-0', null, { timeout: 9000 }); const s0 = (await list())[0]; ok('a box around it, and chosen', s0.kind === 'box', s0)
  ok('the camera stays', near(c0, await cam(), 1e-3)); const n0 = await counted(page, js); ok('it says how many points go', n0.each[0] > 0 && n0.all === n0.each[0], n0); ok('nothing sticks out of the panel', await js(() => [...document.querySelectorAll('.panel, .panel *')].every((e) => !e.getClientRects().length || e.getBoundingClientRect().right <= innerWidth + 1))); await pic('3-red')
  await pull('Move it', 30, 10); let s = (await list())[0]; ok('moved along the ground', near([s.at[1]], [s0.at[1]], 0.01) && !near(s.at, s0.at, 0.05), s.at)
  await pull('Higher or lower', 0, -30); s = (await list())[0]; ok('higher', s.at[1] > s0.at[1] + 0.05, s.at)
  const before = s.size; await pull('Wider or narrower', 0, 0); await pull('Taller or lower', 0, -40); s = (await list())[0]; ok('taller', s.size[1] > before[1], s.size)
  await pull('Turn it', 40, 10); s = (await list())[0]; ok('turned', Math.abs(s.turn?.[0] ?? 0) > 0.02, s.turn)
  await pull('Lean it', 45, 25, { pic: '4-lean' }); s = (await list())[0]; ok('leaning', Math.abs(s.turn?.[1] ?? 0) + Math.abs(s.turn?.[2] ?? 0) > 0.05, s.turn)
  await pull('Move it', 60, 0, { esc: true }); ok('Escape during a drag: as before', near((await list())[0].at, s.at, 1e-6)); ok('the camera stays', near(c0, await cam(), 1e-3))
  await shown(page, 'Gone').click(); await wait(200); await pic('5-gone'); await shown(page, 'Red').click()
  await button(page, 'Keep only what is inside').click(); const k = await counted(page, js); await wait(300); ok('keep only what is inside: the rest goes', k.all > k.n * 0.5, k); await pic('6-keep'); await button(page, 'Remove what is inside').click()
  await page.locator('.pair.three button').first().click(); const off = await counted(page, js); ok('off: nothing goes', off.all === 0, off); await page.locator('.pair.three button').first().click()
  await page.locator('.pair.three button', { hasText: 'Copy' }).click(); await wait(200); ok('a copy beside it, chosen', (await list()).length === 2 && (await about(js)).key === 'shape-1'); await pic('7-copy')
  await page.locator('.pair.three button', { hasText: 'Remove' }).click(); await wait(200); ok('removed again', (await list()).length === 1)
  await page.keyboard.press('Control+z'); await wait(200); ok('undo brings it back', (await list()).length === 2); await page.keyboard.press('Control+z'); await wait(200)
  for (const [n, kind] of [['Ball', 'ball'], ['Cylinder', 'cylinder'], ['Level', 'plane']]) { await button(page, n).first().click(); await page.mouse.click(spot.x - 60 + (phone ? 0 : { ball: 0, cylinder: 260, plane: 130 }[kind]), spot.y + (phone ? 90 : 260)); await page.waitForFunction((l) => handles.use.getState().key === 'shape-' + l, (await list()).length, { timeout: 9000 }).catch(() => {}); const l = (await list()).at(-1); await counted(page, js); ok(`${n}: placed`, l.kind === kind, [l, (await about(js)).said]); await pic('8-' + kind) }
  ok('the camera stays', near(c0, await cam(), 1e-3)); const last = await list()
  await page.locator('.savebar .go').click(); await page.locator('.savebar', { hasText: 'Saved' }).waitFor(); await page.reload(); await page.waitForFunction(() => window.studio?.site.stage?.splats.live.get(studio.now().id)?.ready && studio.get().ready, null, { timeout: 60000, polling: 200 }); ok('saved, and there after a reload', JSON.stringify(await list()) === JSON.stringify(last)); await wait(500); await pic('9-reload')
}

/** Point by point: what the graphics card hides is what the build step takes away. The site's own effects are left out, they hide points too. */
export async function same({ page, js, ok, wait, id }) {
  const got = await js(async () => {
    const { stage, gl, world } = studio.site, p = world.byId.get(studio.now().id)
    const next = (n = 6) => new Promise((d) => { const f = () => (n-- ? requestAnimationFrame(f) : d()); f() })
    const set = async (clean_) => { p.scene = { ...p.scene, clean: clean_ }; await next(12) }
    // The original, as when floaters are looked for, and nothing but the clean-up.
    const ready = async () => { for (let i = 0; i < 600; i++) { await next(2); const l = stage.splats.live.get(p.id); if (l?.ready && l.mesh?.parent) return l } }
    if (p.splat.source !== 'run') { const was = stage.splats.live.get(p.id).mesh; p.splat = { ...p.splat, source: 'run' }; stage.splats.renew(p.id); for (let i = 0; i < 600 && stage.splats.live.get(p.id)?.mesh === was; i++) await next(2) }
    const l = await ready(); l.fx.modifier = undefined
    const read = () => {
      const d = stage.splats.spark.display, map = d.mapping.find((m) => m.node === l.mesh), g = gl.getContext(), t = gl.properties.get(d.target.texture).__webglTexture, fb = g.createFramebuffer(), out = new Uint8Array(map.count)
      const was = g.getParameter(g.READ_FRAMEBUFFER_BINDING); g.bindFramebuffer(g.READ_FRAMEBUFFER, fb); const b = new Uint32Array(2048 * 2048 * 4)
      for (let a = 0, k = -1; a < map.count; a++) { const i = map.base + a, z = i >> 22; if (z !== k) { g.framebufferTextureLayer(g.READ_FRAMEBUFFER, g.COLOR_ATTACHMENT0, t, 0, z); g.readPixels(0, 0, 2048, 2048, g.RGBA_INTEGER, g.UNSIGNED_INT, b); k = z } out[a] = b[(i & 4194303) * 4] >>> 24 }
      g.bindFramebuffer(g.READ_FRAMEBUFFER, was); g.deleteFramebuffer(fb); return out
    }
    const size = studio.camera.move.scope?.().size ?? 60, r = (a, b) => a + rand() * (b - a); let s = 11; const rand = () => (s = (s * 48271) % 2147483647) / 2147483647
    const k = (p.transform.scale ?? 1), S = p.id.startsWith('luma') ? 4 : 60
    const any = (kind, keep) => ({ kind, at: [r(-S, S), r(-S / 6, S / 2), r(-S, S)], ...(kind !== 'plane' && { size: [r(.1, .6) * S, r(.1, .6) * S, r(.1, .6) * S] }), turn: [r(-3, 3), r(-1.2, 1.2), r(-1.2, 1.2)], ...(keep && { keep: true }) })
    const K = ['ball', 'box', 'cylinder', 'plane']
    const lists = { ball: { shapes: [any('ball')] }, box: { shapes: [any('box')] }, cylinder: { shapes: [any('cylinder')] }, below: { shapes: [{ ...any('plane'), at: [0, -S / 10, 0] }] }, 'keep two': { shapes: [any('box', true), any('ball', true)] }, 'twelve together': { shapes: [...Array(12)].map((_, i) => any(K[i % 3], false)) }, 'forty, some keep': { shapes: [...Array(40)].map((_, i) => ({ ...any(K[i % 3], i % 5 === 0), ...(i % 7 === 0 && { off: true }) })) }, 'floaters 40%': { loose: 0.4 }, 'floaters and shapes': { loose: 0.7, shapes: [any('box'), any('cylinder')] } }
    await set({ shapes: [{ ...any('box'), off: true }], loose: 0.0001 }); await new Promise((d) => setTimeout(d, 2500))
    const out = []; let base
    for (const [name, c] of Object.entries(lists)) {
      const all = { loose: 0.0001, ...c }
      await set({ loose: 0.0001 }); base = read()
      await set(all); await new Promise((d) => setTimeout(d, 150)); const seen = read()
      const told = await clean.ask({ what: 'gone', shapes: all.shapes ?? [], loose: all.loose }, p)
      let wrong = 0, gone = 0, looked = 0
      for (let i = 0; i < seen.length; i++) { if (base[i] < 1) continue; looked++; gone += told[i]; if ((seen[i] === 0) !== !!told[i]) wrong++ }
      out.push([name, { points: seen.length, told: told.length, looked, gone, wrong }])
    }
    return out
  })
  for (const [n, v] of got) ok(`${id}, ${n}: the same points`, v.wrong === 0 && v.points === v.told && v.gone > 0, v)
}

/** "Find floaters" as Dan would use it, and the picture before and after. */
export async function floaters({ page, js, ok, pic, wait, still, group, line, own }) {
  const strength = +(process.env.STRENGTH ?? 0.4)
  const views = process.env.VIEW === 'open' ? ['open'] : ['open', 'whole']
  await group('Clean up'); await line('Find floaters'); await wait(300)
  for (const v of views) {
    if (v === 'whole') { await js(() => studio.camera.move.whole()); await still() }
    await js(() => handles.use.setState({ hidden: true })); await js((id) => studio.now(), 0); await wait(600); await pic(v + '-before'); await js(() => handles.use.setState({ hidden: false }))
    if (v === 'open') {
      const at = page.locator('.line.on input[type=range]'); await at.fill(String(strength)); await wait(1200)
      await page.waitForFunction(() => studio.site.stage.splats.live.get(studio.now().id)?.ready && clean.use.getState().count?.loose > 0, null, { timeout: 40000 }); await wait(1500); await still()
      const { count } = await about(js); ok('found', count.loose > 0 && count.loose < count.n * 0.12, count)
    }
    await pic(v + '-red'); await shown(page, 'Gone').click(); await wait(500); await pic(v + '-gone'); await shown(page, 'Red').click()
    if (v !== views.at(-1)) { await js(() => { const { id, drafts } = studio.now(); globalThis.kept = drafts[id] }) }
  }
}

/** Forty shapes, and how long a frame takes. */
export async function quick({ page, js, ok, wait, still, frameTimes, group, line }) {
  await js(() => studio.camera.move.whole()); await still(); await group('Clean up')
  const put = (n) => js((n) => { const S = 40, r = (i, k) => Math.sin(i * 12.9 + k * 78.2) * S; handles.history.change(studio.now().id, { scene: { clean: { shapes: n ? [...Array(n)].map((_, i) => ({ kind: ['ball', 'box', 'cylinder'][i % 3], at: [r(i, 1), Math.abs(r(i, 2)) / 2, r(i, 3)], size: [4, 4, 4], turn: [i, 0.2, 0.1] })) : null } } }, '') }, n)
  const turn = () => js(() => { let n = 0; const id = setInterval(() => { studio.site.cam.rotation; if (n++ > 200) clearInterval(id) }, 16) })
  await turn(); const a = await frameTimes(3000); await put(40); await wait(1500); const b = await frameTimes(3000)
  ok('forty shapes: as fast as without', b.middle < a.middle + 1.5, { without: a, with: b })
  await line('Ball 1'); await wait(400); await js(() => handles.stage.show()); await still()
  const c = await js(() => { const { cam, gl } = studio.site, v = cam.position.clone(), t = []; for (let i = 0; i < 80; i++) { v.set(Math.sin(i) * 0.6, Math.cos(i * 1.7) * 0.5, 0); const t0 = performance.now(); studio.camera.scan.spot(v); t.push(performance.now() - t0) } t.sort((x, y) => x - y); return { middle: t[40], most: t[79] } })
  ok('picking with forty shapes', c.middle < 10, c)
}

const HAND = {
  // Pressed at this spot of the picture, then made this wide and tall.
  'drone-0001': [['Cylinder', 560, 790, [45, 25, 45]], ['Ball', 250, 640, [28, 28, 28]]],
  'drone-0103': [['Cylinder', 545, 800, [70, 40, 70]], ['Box', 500, 640, [70, 9, 12]]],
  // The clutter above the roof.
  'luma-brunnen': [{ kind: 'plane', at: [-0.7, 3.75, 0], keep: true }],
}
/** Shapes by hand on a real scan: before, red, gone. The settings stay in the copy, for the build step. */
export async function shapes({ page, js, ok, pic, wait, still, group, own, id }) {
  await js(() => studio.camera.move.whole()); await still(); await group('Clean up'); await wait(300)
  await js(() => handles.use.setState({ hidden: true })); await wait(400); await pic('whole-before'); await js(() => handles.use.setState({ hidden: false }))
  let n = 0
  for (const h of HAND[id]) {
    if (Array.isArray(h)) {
      const [name, x, y, size] = h
      await button(page, name).first().click(); await page.mouse.click(x, y); await page.waitForFunction((n) => handles.use.getState().key === 'shape-' + n, n, { timeout: 9000 })
      const list = (await own()).scene.clean.shapes; list[n].size = size; await js((shapes) => handles.history.change(studio.now().id, { scene: { clean: { shapes } } }, ''), list)
    } else { await js((h) => handles.history.change(studio.now().id, { scene: { clean: { shapes: [h] } } }, ''), h); await js((n) => handles.use.setState({ key: 'shape-' + n, group: 'clear' }), n) }
    n++; await wait(300); await pic(`whole-red-${n}`)
  }
  const c = await counted(page, js); ok('counted', c.all > 0, c)
  await page.keyboard.press('Escape'); await js(() => handles.use.setState({ hidden: true })); await wait(500); await pic('whole-gone'); await js(() => handles.use.setState({ hidden: false }))
  await page.locator('.savebar .go').click(); await page.locator('.savebar', { hasText: 'Saved' }).waitFor(); ok('saved', true, (await own()).scene.clean)
}

/** What visitors get: the light file that was cleaned, in the same views as the pictures of the part shapes. */
export async function visitor({ page, js, ok, pic, wait, still }) {
  const from = await js(() => { const p = studio.site.world.byId.get(studio.now().id); return { source: p.splat.source, cleaned: !!p.studio.cleaned, shapes: p.scene?.clean?.shapes?.length ?? 0 } })
  ok('where the points come from', process.env.WANT ? from.source === process.env.WANT : true, from)
  await wait(2500); await pic('open'); await js(() => handles.use.setState({ hidden: true })); await js(() => studio.camera.move.whole()); await still(); await wait(2500); await pic('whole')
}

/** With fingers: a tap places it, one finger moves it. Touch events sent through Chrome. */
export async function finger({ page, js, ok, pic, wait, still, own, cam, group, mid }) {
  await js(() => studio.camera.move.whole()); await still(); const c0 = await cam(); await group('Clean up'); const spot = await floater(js)
  await button(page, 'Ball').first().tap(); await page.touchscreen.tap(spot.x, spot.y); await page.waitForFunction(() => handles.use.getState().key === 'shape-0', null, { timeout: 9000 }); await wait(400); const a = (await own()).scene.clean.shapes[0]; ok('a tap places it', a.kind === 'ball', a)
  const t = await page.context().newCDPSession(page), send = (type, x, y) => t.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const drag = async (name, dx, dy) => { const [x, y] = await mid(`.grip[aria-label="${name}"]`); await send('touchStart', x, y); for (let i = 1; i <= 6; i++) { await send('touchMove', x + (dx * i) / 6, y + (dy * i) / 6); await wait(20) } await send('touchEnd'); await wait(200) }
  await drag('Larger or smaller', 25, 0); const b = (await own()).scene.clean.shapes[0]; ok('one finger makes it larger', b.size[0] > a.size[0], b.size)
  await drag('Move it', 20, 30); const d = (await own()).scene.clean.shapes[0]; ok('and moves it', !near(d.at, b.at, 0.5), d.at); ok('the camera stays', near(c0, await cam(), 1e-3)); await wait(900); await pic('done')
  // Also from a point of another setting, which is only pressed, never pulled.
  await page.keyboard.press('Escape'); await group('Clean up'); await wait(300); const dot = await js(() => { const b = [...document.querySelectorAll('.hands .sign')].map((e) => e.getBoundingClientRect()).find((b) => b.width && b.y > 130 && b.y < 380 && b.x > 30 && b.x < 300); return b && [b.x + b.width / 2, b.y + b.height / 2] }); ok('there is a point to begin at', !!dot, dot)
  if (dot) { const f = await cam(); await send('touchStart', ...dot); for (let i = 1; i < 9; i++) { await send('touchMove', dot[0] + i * 8, dot[1]); await wait(20) } await send('touchEnd'); await wait(700); ok('pulling on it turns the picture', !near(f, await cam(), 1e-2)); ok('and chooses nothing', !(await about(js)).key); await page.touchscreen.tap(...(await js(() => { const b = [...document.querySelectorAll('.hands .sign')].map((e) => e.getBoundingClientRect()).find((b) => b.width && b.y > 130 && b.y < 380 && b.x > 30 && b.x < 300); return [b.x + b.width / 2, b.y + b.height / 2] }))); await wait(200); ok('a tap chooses it', !!(await about(js)).key); c0.splice(0, 7, ...(await cam())) }
  const [x, y] = [60, 380]; await send('touchStart', x, y); await send('touchMove', x + 40, y); await send('touchMove', x + 80, y); await send('touchEnd'); await wait(300); ok('a finger beside it turns the picture and changes nothing', near(d.at, (await own()).scene.clean.shapes[0].at, 1e-6) && !near(c0, await cam(), 1e-3))
}

/** Every frame worked out anew, as while a shape is dragged: none, twelve, forty shapes. */
export async function anew({ page, js, ok, wait, still, frameTimes }) {
  await js(() => studio.camera.move.whole()); await still(); const out = {}
  await js(() => { const go = () => { studio.site.stage.splats.live.get(studio.now().id).mesh.updateVersion(); requestAnimationFrame(go) }; go() })
  for (const n of [0, 12, 40]) { await js((n) => handles.history.change(studio.now().id, { scene: { clean: { shapes: n ? [...Array(n)].map((_, i) => ({ kind: ['ball', 'box', 'cylinder'][i % 3], at: [i * 3 - 60, 10, i], size: [4, 4, 4] })) : null } } }, ''), n); await wait(900); out[n] = await frameTimes(2500) }
  ok('while something changes in every frame', out[40].middle < out[0].middle + 6, out)
}
