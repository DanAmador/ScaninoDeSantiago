// Does scripts/check-public.mjs notice what must not be published?   node tests/check-public.mjs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/scripts/check-public.mjs')
const place = { id: 'a', assets: [{ type: 'splat', url: 'splats/a.spz' }] }
const cases = [
  ['a clean site', {}, 0],
  ['the mark in a script', { 'assets/x.js': 'document.body.classList.add("camino-studio")' }, 1],
  ['a file of the studio', { 'assets/studio-abc.css': 'a{}' }, 1],
  ['an address of the laptop', { 'assets/x.js': 'fetch("../splat?id=1")' }, 1],
  ['a Windows path in a script', { 'assets/x.js': String.raw`"C:\\Users\\me"` }, 1],
  ['a path with slashes', { 'data/names.json': '"c:/users/me"' }, 1],
  ['the comments', { 'data/comments.json': '{}' }, 1],
  ['the private journey', { 'data/journey.json': JSON.stringify({ places: [{ ...place, studio: { base: {} } }] }) }, 1],
  ['a comment on a place', { 'data/journey.json': JSON.stringify({ places: [{ ...place, comments: [{ text: 'blurred' }] }] }) }, 1],
  ['a remark in the settings', { 'data/journey.json': JSON.stringify({ places: [{ ...place, scene: { look: { haze: 1 }, remark: 'x' } }] }) }, 1],
  ['where the scan stood', { 'data/journey.json': JSON.stringify({ places: [{ ...place, seat: { position: [1, 2] } }] }) }, 1],
  ['everything that may be saved', { 'data/journey.json': JSON.stringify({ places: [{ ...place, view: { azimuth: 1, fixed: true, portrait: { distance: 3, fixed: true } }, scene: { setting: 'indoor', path: { seconds: 5, keys: [{ t: 0, eye: [1, 2, 3], look: [0, 0, 0] }] }, notes: [{ at: [0, 0, 0], title: 'a', view: { pitch: 1 } }] } }] }) }, 0],
  ['a first opinion about the scans', { 'data/first-opinions.json': '[]' }, 1],
  ['the comments under another name', { 'data/notes.json': JSON.stringify({ 'drone-1': { verdict: 'keep', comments: [] } }) }, 1],
  ['the laptop in the home network', { 'assets/x.js': 'fetch("http://192.168.2.60:5230")' }, 1],
  ...['rawRequest', 'splats', 'picks', 'waiting', 'scenes'].map((n) => [`${n}.json`, { [`data/${n}.json`]: '{}' }, 1]),
  ['a file nobody knows', { 'data/walk.json': '{}' }, 1],
  ['a scan and its ground', { 'splats/drone-0001.rad': 'RAD0', 'data/patches/drone-0001.bin': 'x' }, 0],
  ['another home network', { 'assets/x.js': 'fetch("http://10.0.0.7/")' }, 1],
  ['a number that is no address', { 'assets/x.js': 'v="10.1.2.3"' }, 0],
  ...[
    ['a building nobody has named', { id: 'house-a', stops: ['a'], position: [1, 2] }, 0],
    ['a name that was taken back, in the id', { id: 'cafe-secreto', stops: ['a'], position: [1, 2] }, 1],
    ['the house it might have been', { id: 'house-a', stops: ['a'], position: [1.001, 2] }, 1],
    ['a name nobody has confirmed', { id: 'house-a', name: 'Bar', stops: ['a'], position: [1, 2] }, 1],
  ].map(([what, b, want]) => [what, { 'data/journey.json': JSON.stringify({ places: [{ ...place, position: [1, 2, 3] }], buildings: [{ named: false, ...b }] }) }, want]),
  ...[[{}, 1], [{ 'data/shells/a.webp': 'x' }, 0]].map(([more, want]) => [`a room ${want ? 'without' : 'with'} its colours`, { ...more, 'data/journey.json': JSON.stringify({ places: [{ ...place, room: { colours: 'shells/a.webp' } }] }) }, want]),
  ['a scan on the laptop', { 'data/journey.json': JSON.stringify({ places: [{ id: 'a', assets: [{ type: 'splat', url: 'http://laptop:5230/camino/splats/a' }] }] }) }, 1],
]
// Every setting the server can store, as the build passes it on: none may be unknown to the check, or publishing stops one day.
const every = spawnSync('python', ['-B', path.join(path.dirname(fileURLToPath(import.meta.url)), 'public-fields.py')], { encoding: 'utf8' })
if (every.status) throw new Error(every.stderr)
cases.push(['every setting there is', { 'data/journey.json': JSON.stringify({ places: [{ ...place, ...JSON.parse(every.stdout) }] }) }, 0])
let bad = 0
for (const [what, files, want] of cases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'public-'))
  for (const [f, text] of Object.entries({ 'index.html': '<p>', 'data/journey.json': JSON.stringify({ places: [place] }), ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  const got = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  if (got.status !== want) bad++
  console.log(got.status === want ? 'ok  ' : 'FAIL', what, (got.stderr || got.stdout).trim().split('\n').pop().trim())
  fs.rmSync(dir, { recursive: true })
}
process.exit(bad ? 1 : 0)
