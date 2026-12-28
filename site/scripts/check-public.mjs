// Makes sure that nothing of the studio, and nothing private, is in the public site. Part of "npm run build".
//   node scripts/check-public.mjs            looks through dist/
//   node scripts/check-public.mjs <folder>   looks there instead
//   node scripts/check-public.mjs --studio   the other way round: the mark must be found in .studio/, or this search is broken
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const own = process.argv.includes('--studio')
const root = path.resolve(site, process.argv.slice(2).find((a) => !a.startsWith('-')) ?? (own ? '.studio' : 'dist'))
/** The class that src/studio/index.tsx puts on the page. */
const MARK = 'camino-studio'
const TEXT = /\.(m?js|css|html|json|map|txt|svg|xml|webmanifest)$/i
// On this computer the paths stand with one or two backslashes, or with slashes.
const PRIVATE = [
  [/\/splat\?/, 'an address of the laptop'], [/[a-z]:(\/|\\{1,2})users(\/|\\)/i, 'a folder of this computer'],
  // Version numbers and drawings can look like 10.1.2.3, so those count only as the start of an address.
  [/(?<![\d.])192\.168\.\d+\.\d+(?![\d.])|\/\/(10\.\d+|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+(?![\d.])/, 'an address of the home network'],
]
/** Names of fields that only the owner's notes have. */
const SAID = /"(verdict|judged|solved|comments|seat)"\s*:/
/** Everything journey.json may tell visitors (docs/journey-format.md, docs/scene-settings.md). Something new is added here once
 *  it is clear that it is meant for them. */
const POSE = ['azimuth', 'pitch', 'distance', 'focus', 'turn']
const under = (at, names) => [at, ...names.map((n) => `${at}.${n}`)]
const KNOWN = new Set([
  'format', 'version', 'title',
  ...under('buildings', ['id', 'name', 'the', 'named', 'town', 'position', 'door', 'eaves', 'look', 'stops', 'outside', 'layout', 'when']), ...under('buildings.footprint', ['source', 'outline', 'courts', 'roof']), ...under('buildings.footprint.roof', ['rings', 'tops', 'planes']), ...under('buildings.door', ['at', 'faces']),
  ...under('stages', ['id', 'name', 'start', 'end', 'distance', 'coordinates', 'times']),
  ...under('paths', ['id', 'name', 'type', 'stages', 'stops']), ...under('paths.visits', ['hub', 'after', 'before', 'stops', 'id', 'name']),
  ...under('hubs', ['id', 'name', 'position']),
  ...under('places', ['id', 'name', 'stage', 'date', 'dateCertain', 'position', 'positionCertain', 'routeDistance', 'display', 'coverage', 'seconds', 'clips', 'transformCertain', 'inside']),
  ...under('places.assets', ['type', 'source', 'url']),
  ...under('places.transform', ['rotation', 'scale', 'offset']),
  ...under('places.fitted', ['by', 'within', 'lineup']),
  ...under('places.view', [...POSE, 'fixed']), ...under('places.view.portrait', [...POSE, 'fixed']),
  ...under('places.stand', ['across', 'tall', 'edge', 'focus', 'azimuth', 'pitch', 'distance', 'side', 'top', 'end', 'floor', 'front', 'foot', 'dan', 'alone', 'whole']), ...under('places.stand.wide', ['r', 'close', 'soft', 'top', 'over', 'core', 'even', 'aside', 'blur', 'sky', 'wood']),
  ...under('places.room', ['outline', 'turn', 'floor', 'top', 'cut', 'blur', 'wall', 'clear', 'away', 'colours', 'above', 'over', 'low', 'heart']),
  ...under('places.scene', ['setting', 'move', 'find', 'fog']), ...under('places.scene.sphere', ['c', 'r']), ...under('places.scene.me', ['at', 'from', 'sure']),
  ...under('places.scene.shift', ['east', 'south', 'up', 'turn', 'size']), ...under('places.scene.come', ['from', 'whole', 'gone', 'style', 'seconds', 'stop']),
  ...under('places.scene.walk', POSE), ...under('places.scene.walk.portrait', POSE), ...under('places.scene.dan', ['at', 'yaw']), ...under('places.scene.about', ['name', 'text']),
  ...under('places.scene.limits', ['yaw', 'pitch', 'distance']),
  ...under('places.scene.path', ['seconds', 'loop', 'in', 'via', 'out', 'look', 'metres', 'lens', 'blur', 'fog']), ...under('places.scene.path.keys', ['t', 'eye', 'look', 'fov']),
  ...under('places.scene.look', ['exposure', 'warmth', 'saturation', 'contrast', 'haze', 'vignette', 'sight', 'hour']),
  ...under('places.scene.clean', ['reach', 'haze', 'largest', 'middle', 'soft', 'ball']),
  ...under('places.scene.water', ['kind', 'outline', 'holes', 'open', 'level', 'flow', 'colour', 'clearness', 'waves', 'spouts', 'on', 'zones']), ...under('places.scene.water.zones', ['is', 'at', 'much']),
  ...under('places.scene.notes', ['at', 'title', 'text']), ...under('places.scene.notes.view', POSE),
])
const unknown = (v, at = '') =>
  Array.isArray(v) ? v.flatMap((x) => unknown(x, at))
  : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (KNOWN.has(at + k) ? unknown(x, `${at}${k}.`) : [at + k]))
  : []
/** Buildings that were given their id by hand in pipeline/buildings.json, so not after anything that was said in the review page. */
const list = path.join(site, '../pipeline/buildings.json')
const HAND = new Set(fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')).buildings.map((b) => b.id) : [])
const NOTES = /^(comments|first-opinions|opinions|grades|scenes|waiting|picks|splats|rawRequest|overrides|anchors|state|result)[\w-]*\.json/i
/** Everything the site is made of. A file that is not in this list was not meant to be here. */
const FILES = [
  /^(index\.html|404\.html|share\.jpg|\.nojekyll|robots\.txt|CNAME|favicon\.(ico|svg|png))$/, /^assets\/[\w.-]+\.(js|css|woff2?|wasm)$/, /^splats\/[^/]+\.(rad|spz)$/i,
  /^data\/(coast|journey|landcover|names|palette|splat-info|terrain|towns|water|words)\.json$/, /^data\/(landcover\.bin|opening-(tall|wide)\.webp)$/, /^data\/(coast|patches|terrain|towns|water)\/[\w-]+\.bin$/, /^data\/(shells|stills|water)\/[\w-]+\.webp$/,
]

const all = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? all(path.join(d, f.name)) : [path.join(d, f.name)]))
const files = fs.existsSync(root) ? all(root) : []
if (!files.length) {
  console.error(`Nothing to check: ${root} is empty.`)
  process.exit(1)
}
const wrong = []
let marked = 0
for (const f of files) {
  const name = path.relative(root, f).replaceAll('\\', '/')
  // Scans are large and have no words in them.
  const data = /\.(rad|spz)$/i.test(name) ? Buffer.alloc(0) : fs.readFileSync(f)
  if (data.includes(MARK)) marked++
  if (own) continue
  if (/studio/i.test(name)) wrong.push(`${name}: a file of the studio`)
  if (data.includes(MARK)) wrong.push(`${name}: contains the studio`)
  if (NOTES.test(path.basename(name))) wrong.push(`${name}: private notes`)
  else if (!FILES.some((q) => q.test(name))) wrong.push(`${name}: not known to belong to the site (list FILES in scripts/check-public.mjs)`)
  if (TEXT.test(name)) for (const [what, why] of PRIVATE) if (what.test(data.toString('utf8'))) wrong.push(`${name}: ${why}`)
  if (/\.json$/i.test(name) && SAID.test(data.toString('utf8'))) wrong.push(`${name}: private notes`)
  if (name === 'data/journey.json') {
    const all = JSON.parse(data.toString('utf8'))
    const { places } = all
    for (const k of new Set(unknown(all))) wrong.push(`${name}: "${k}" is not known to be meant for visitors (list KNOWN in scripts/check-public.mjs)`)
    // What Dan has not confirmed is not said, and an outline on the map would say as much as a name.
    // Neither is it by the id, which is in the links and can be made from a name, or by a house on the map.
    for (const b of all.buildings ?? []) if (!b.named) {
      const at = b.stops.map((id) => places.find((p) => p.id === id)?.position ?? [NaN, NaN])
      const middle = [0, 1].every((i) => Math.abs(at.reduce((s, q) => s + q[i], 0) / at.length - b.position[i]) < 1e-6)
      const plain = HAND.has(b.id) || b.stops.some((id) => [b.id, b.id.replace(/-\d+$/, '')].includes(`house-${id}`))
      if ('name' in b || 'footprint' in b || !middle || !plain) wrong.push(`${name}: ${b.id} says where a scan was made, but nobody has confirmed that`)
    }
    for (const p of places) {
      if ('studio' in p) wrong.push(`${name}: ${p.id} has notes of the studio`)
      if (p.room && !fs.existsSync(path.join(root, 'data', p.room.colours))) wrong.push(`${name}: the walls of ${p.id} have no colours (${p.room.colours})`)
      if (p.assets.some((a) => /^https?:/i.test(a.url) || 'way' in a)) wrong.push(`${name}: ${p.id} points at a scan on the laptop`)
    }
  }
}
if (own && !marked) wrong.push(`"${MARK}" was not found in .studio. Either this is not the studio, or the check no longer sees it.`)
if (wrong.length) {
  console.error((own ? 'The studio build is not right:\n  ' : 'NOT READY TO PUBLISH. This is private or belongs to the studio:\n  ') + wrong.slice(0, 20).join('\n  ') + (wrong.length > 20 ? `\n  and ${wrong.length - 20} more` : ''))
  process.exit(1)
}
console.log(own ? `The studio is there (${marked} files).` : `Public site checked: ${files.length} files, nothing private.`)
