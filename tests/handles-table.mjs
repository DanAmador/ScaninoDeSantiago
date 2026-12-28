// Writes docs/handles.md: every number the site reads for a place, and where it is seen in the scene.   node tests/handles-table.mjs   (after handles-numbers.mjs)
import './no-browser.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), document: { baseURI: 'http://x/', querySelector: () => null, createElement: () => ({ getContext: () => ({}), style: {}, dataset: {} }) }, location: { hash: '', href: 'http://x/' }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {}, removeEventListener() {} })
globalThis.window ??= globalThis; if (!globalThis.navigator) globalThis.navigator = { userAgent: '', platform: '' }
const made = await import(pathToFileURL(here + '/data/handles.mjs'))
// The forty places for clean-up shapes are one line here.
const all = () => made.all().filter((i) => !/^(shape-|water)[1-9]/.test(i.key)).map((i) => (i.key === 'shape-0' ? { key: i.key, group: i.group, name: 'Ball, Box, Cylinder, Level (up to 40)', paths: i.paths, sign: i.sign } : i))
const GROUP = { simple: 'The five', where: 'Where was this?', stand: 'Where it stands', shown: 'How it is shown', clear: 'Clean up', look: 'Closer view', way: 'Way in and out', mood: 'Mood', about: 'About this place' }
const DEFAULT = { place: 'where it was measured', turn: '0', height: '0 m, its ground laid on the land', size: '1, its real size (phone scans)', soft: '15 % of the circle', setting: 'outdoor; indoor for the phone scans taken inside', largest: '3.6 m', grey: '0', closer: 'from the directions that were filmed', closerPhone: 'that of the computer, further away', around: 'all the way round', tilt: '2° to 77° down', range: 'from the edge of the thing itself to half as far again as the walk stands', sphere: 'as large as the scan is good, round its middle', path: 'past the scan, looking at the middle of the sphere', me: 'not known', water: 'the water that was measured (data/water.json)', from: 'the walk decides, from how near its camera is', whole: 'the walk decides', stop: 'the spot of the path nearest to it', gone: 'the walk decides', style: 'like a wave', swing: '9° to each side', seconds: 'as fast as one walks', exposure: '0', warmth: '0', saturation: '1', contrast: '1', fog: 'none', sight: '2.75 times the distance of the closer view', sun: 'when it was filmed, else when Dan walked past', name: 'from the list of places', text: 'none', dan: 'where the photos show Dan', find: 'in the game where Dan can be made out in the scan', photos: 'as measured', loose: 'off', 'shape-0': 'none', pieces: 'none found', waters: 'none found', water0line: 'measured', water0flow: 'measured', water0waves: 'by the kind of water', water0clear: 'by the kind of water' }
// What has no handle, and why. Nothing may be missing from both lists.
const OTHER = [
  ['scene.look.vignette', '0', 'nowhere', 'none: the site does not draw it yet'],
  ['scene.notes', 'none', 'nowhere', 'none: the site does not show them yet'],
  ['scene.path.keys.fov', '42° for all', 'nowhere', 'none: the site does not use it yet'],
  ['scene.path.seconds, keys, loop', 'none', 'after pressing the place', 'none: the older camera path goes on working where one was saved'],
  ['scene.path.metres', 'the walk decides', 'the walk', 'none: how many metres of scrolling the path takes'],
  ['scene.checked', 'none', 'which of the five were found right', 'none: only for the studio, never published'],
  ['position, transform, fitted', 'measured', 'the scan itself', 'Middle, Direction, Height and Size are laid on top; the measured numbers are never changed'],
  ['display, assets, status', 'from the list of versions', 'the scan itself', 'none: the list of versions and Keep / Redo / Leave out decide'],
  ['date, captured', 'from the photos', 'Facts', 'Sun changes the light only, not the date'],
  ['scene.water: holes, open sides, colour, spouts, sand and surf', 'measured', 'the water itself', 'none: from the suggestions or data/water.json'],
]
const want = 'shift.east shift.south shift.up shift.turn shift.size come.from come.whole come.gone come.style come.seconds come.stop walk walk.portrait dan find about.name about.text checked setting move look.exposure look.warmth look.saturation look.contrast look.haze look.sight look.hour look.vignette clean.reach clean.middle clean.soft clean.haze clean.largest clean.loose clean.shapes water limits.yaw limits.pitch limits.distance sphere me fog path path.keys.fov path.metres notes'.split(' ').map((w) => 'scene.' + w).concat('view', 'view.portrait', 'view.turn')
const have = [...all().flatMap((i) => i.paths), ...OTHER.map((o) => o[0])]
const missing = want.filter((w) => !have.some((h) => h === w || h.startsWith(w + '.') || w.startsWith(h + '.') || (w === 'view' && h.startsWith('view'))))
const none = all().filter((i) => !DEFAULT[i.key] || !i.sign).map((i) => i.key)
const row = (r) => `| ${r.join(' | ')} |`
const text = `# Every setting and its handle

Made by \`node tests/handles-table.mjs\` from \`site/src/studio/handles/table.ts\`. The names are the same in the panel and in the scene.

| Group | Name | Kept in | Default | In the scene |
|---|---|---|---|---|
${all().map((i) => row([GROUP[i.group], i.name, i.paths.map((p) => `\`${p}\``).join(', ') || 'measured', DEFAULT[i.key], i.sign])).join('\n')}

## Without a handle

| Kept in | Default | Where it shows | Handle |
|---|---|---|---|
${OTHER.map(row).join('\n')}
`
fs.writeFileSync(here + '/../docs/handles.md', text)
console.log(missing.length || none.length ? 'MISSING ' + [...missing, ...none] : `all good: ${all().length} settings, ${OTHER.length} without a handle`)
process.exit(missing.length || none.length ? 1 : 0)
