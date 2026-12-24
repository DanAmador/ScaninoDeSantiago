// Checks src/world/sun.ts. Reference sunrise, sunset and solar noon: api.sunrise-sunset.org, read 2026-12-24.
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/world/sun.ts')
const js = buildSync({ entryPoints: [file], write: false, format: 'esm' }).outputFiles[0].text
const { sunAtTime, sunVector } = await import('data:text/javascript,' + encodeURIComponent(js))

const cases = [
  { name: 'Porto', lat: 41.1496, lon: -8.611, rise: '2024-08-06T05:35:33Z', noon: '2024-08-06T12:40:17Z', set: '2024-08-06T19:45:02Z' },
  { name: 'Santiago', lat: 42.8782, lon: -8.5448, rise: '2024-08-17T05:43:08Z', noon: '2024-08-17T12:38:08Z', set: '2024-08-17T19:33:09Z' },
]
for (const c of cases) {
  const el = (t) => sunAtTime(t, c.lat, c.lon).elevation
  // Rise and set are when the centre stands 0.833 degrees below the horizon (disc radius plus refraction).
  const cross = (guess) => {
    const up = Math.sign(el(guess + 6e5) - el(guess - 6e5))
    let a = guess - 36e5
    let b = guess + 36e5
    while (b - a > 100) {
      const m = (a + b) / 2
      if ((el(m) + 0.833) * up > 0) b = m
      else a = m
    }
    return a
  }
  for (const k of ['rise', 'set']) {
    const want = Date.parse(c[k])
    const off = (cross(want) - want) / 1000
    console.log(c.name, k, new Date(cross(want)).toISOString(), `${off.toFixed(0)} s from reference`)
    assert(Math.abs(off) < 90, `${c.name} ${k}`)
  }
  const day = Date.parse(c.noon.slice(0, 10))
  let best = 0
  for (let t = day; t < day + 864e5; t += 5000) if (el(t) > el(best || day)) best = t
  const s = sunAtTime(best, c.lat, c.lon)
  console.log(c.name, 'noon', new Date(best).toISOString(), 'elevation', s.elevation.toFixed(3), '90 - lat + decl', (90 - c.lat + s.declination).toFixed(3), 'azimuth', s.azimuth.toFixed(2))
  assert(Math.abs(s.elevation - (90 - c.lat + s.declination)) < 0.01)
  assert(Math.abs(best - Date.parse(c.noon)) < 60000)
  assert(Math.abs(s.azimuth - 180) < 0.3)
  const morning = sunVector(sunAtTime(Date.parse(c.rise), c.lat, c.lon))
  const evening = sunVector(sunAtTime(Date.parse(c.set), c.lat, c.lon))
  assert(morning[0] > 0.8 && morning[2] < 0, 'August sun rises north of east')
  assert(evening[0] < -0.8 && evening[2] < 0, 'and sets north of west')
}
console.log('sun ok')
