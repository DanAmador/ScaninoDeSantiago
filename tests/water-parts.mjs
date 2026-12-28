// Parts for handles.mjs: water. The waters found at night are taken over and saved, a measured water is lifted by its handle.
const lines = (js) => js(() => [...document.querySelectorAll('.line .head')].map((e) => e.innerText.replace(/\s+/g, ' ')).filter((t) => /[Ww]ater|Flow|Waves|Clearness/.test(t)))
/** A river the night has found (drone-0084, drone-0071). */
export async function river({ page, js, ok, pic, wait, still, own, group, id, say }) {
  await js(() => studio.now().screen); await group('How it is shown'); await wait(500)
  const l = page.locator('.line .head', { has: page.locator('span:text-is("Water found")') })
  ok('the panel tells of the water found', await l.count() === 1, await lines(js))
  await l.click(); await wait(500); await pic('found')
  const take = page.locator('.line button:text-is("Take it"), .line button:text-is("Take over")').first(); ok('it can be taken over', await take.count() === 1)
  await take.click(); await wait(2500)
  const w = (await own()).scene?.water; ok('kept, and switched off', w?.length > 0 && w.every((x) => x.on === false), w?.map((x) => [x.kind, x.level, x.on, x.outline.length]))
  ok('saved', (await js((id) => studio.save(id), id)) === '')
  const back = await js(async (id) => (await (await fetch('./data/journey.json', { cache: 'no-store' })).json()).places.find((p) => p.id === id).scene?.water?.length ?? 0, id); ok('the server took it', back === w?.length, back)
  await js(() => { const { drafts, saved, id } = studio.now(), e = drafts[id] ?? saved[id]; studio.draft(id, { scene: { water: e.scene.water.map((x) => ({ ...x, on: true })) } }) }); await wait(3500); await still(); await pic('on')
  say(await lines(js)); ok('the water is drawn', await js((id) => { const m = studio.site.stage.waters?.listAll?.(id); return !m || m.some((x) => x.on !== false) }, id))
}
/** A water that was measured (luma-brunnen). */
export async function basin({ page, js, ok, pic, wait, still, own, group, line, pull }) {
  await group('How it is shown'); await wait(400); ok('its lines are there', (await lines(js)).length >= 5, await lines(js))
  await line('Water level'); await wait(700); await still(); await pic('level')
  await pull('Higher or lower', 0, -60, { pic: 'lifted' }); const w = (await own()).scene?.water; ok('lifted by its handle', w?.length >= 1, w?.map((x) => x.level))
  await line('Edge of the water'); await wait(700); await still(); await pic('edge')
}
