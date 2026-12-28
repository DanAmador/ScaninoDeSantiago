// How long a frame takes on the way, for two builds one after the other.  bash gpu.sh node tests/smooth.mjs [phone] <url> <url>
import { start } from './browse.mjs'
const urls = process.argv.slice(2), phone = urls[0] === 'phone' && urls.shift()
if (!urls.length) { console.error('No address given, so nothing was measured: node tests/smooth.mjs [phone] <url> <url>'); process.exit(2) }
for (const url of urls) {
  const t = await start(url, 'tests/pictures/fixes', !!phone)
  for (const id of ['drone-0062', 'drone-0009', 'drone-0095']) {
    await t.page.goto('about:blank'); await t.page.goto(url + '#' + id)
    await t.page.waitForFunction((id) => window.camino?.get().ready && camino.get().active === id && !camino.rig.flight, id, { timeout: 40000 }); await t.wait(1500)
    await t.js((id) => { const { rig } = camino, v = rig.stops.find((v) => v.p.id === id); rig.u = rig.uGoal = v.u0 - 900; rig.put() }, id); await t.wait(2500)
    await t.rec(); for (let k = 0; k < 40; k++) { await t.js(() => { camino.rig.uGoal += 12 }); await t.wait(100) } const r = await t.took(); t.say(url, id, { mid: r.mid, p95: r.p95, worst: r.worst })
  }
  await t.br.close()
}
