import { metres } from './look'

// What the night found out about a place, in words. Read from GET /ready (night/ready and night/identify), where any part may be missing.

export type Line = [name: string, value: string]
export interface About {
  /** One sentence for visitors. A draft, until Dan takes it over or writes another. */
  text?: string
  /** The few that say most. */
  short: Line[]
  sheets: [title: string, lines: Line[]][]
  count: number
}
type Any = Record<string, unknown>
const bag = (v: unknown): Any => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Any) : {})
const word = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const cap = (s: string) => s.replace(/^./, (x) => x.toUpperCase())
const share = (n: number) => `${Math.round(n * 100)}%`
const minutes = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ''}`)

export function about(raw: unknown): About {
  const { details, identify } = bag(raw)
  const all = bag(bag(details).details ?? details)
  const of = (k: string) => bag(all[k])
  const value = (k: string) => of(k).value
  const text = word(value('text'))
  const say = (k: string, how: (v: unknown, f: Any) => string | undefined = word) => {
    const f = of(k)
    if (f.value === undefined || f.value === null) return
    const s = how(f.value, f)
    return s && (f.sure === 'guess' ? `${s} (a guess)` : s)
  }
  const n = (k: string, how: (v: number, f: Any) => string) => say(k, (v, f) => { const x = num(v); return x === undefined ? undefined : how(x, f) })
  const sheet = (...lines: [string, string | undefined][]) => lines.filter((l): l is Line => !!l[1])

  const date = say('date', (v) => { const d = new Date(`${word(v)}T12:00:00Z`); return Number.isNaN(+d) ? undefined : new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) })
  const time = say('localTime')
  const light = say('light', (v) => word(v) && cap(word(v)!))
  const kind = say('kind', (v) => word(v) && cap(word(v)!))
  const from = n('fromPath', (v, f) => `${metres(v)}${word(f.side) ? ` to the ${f.side}` : ''}`)
  const along = n('alongWalk', (v) => `${Math.round(v)} km`)
  const names = (v: unknown) => (Array.isArray(v) ? v.map(bag).filter((x) => word(x.name)).slice(0, 3).map((x) => `${x.name}${num(x.metres) !== undefined ? `, ${metres(num(x.metres)!)}` : ''}`).join('; ') || undefined : undefined)
  const sea = (v: unknown) => {
    const w = bag(v)
    const river = bag(w.river)
    return [num(w.sea) !== undefined && `sea ${metres(num(w.sea)!)}`, word(river.name) && num(river.metres) !== undefined && `${river.name} ${metres(num(river.metres)!)}`].filter(Boolean).join('; ') || undefined
  }
  const land = (v: unknown) => Object.entries(bag(v)).filter(([, x]) => (num(x) ?? 0) >= 0.05).sort((a, b) => (b[1] as number) - (a[1] as number)).map(([k, x]) => `${k} ${share(x as number)}`).join(', ') || undefined

  // What was looked for in the splat itself, and what came of it.
  const [found, none] = [bag(bag(identify).suggest), bag(bag(identify).none)]
  const searched = (key: string, some: (v: unknown) => string) => (found[key] ? some(bag(found[key]).value) : none[key] ? (/^none/.test(String(none[key])) ? 'None found' : 'Could not be judged') : undefined)
  const many = (one: string) => (v: unknown) => { const k = Array.isArray(v) ? v.length : 1; return `${k} ${one}${k > 1 ? 's' : ''} found` }
  // Where water was drawn by hand before, the night only says so: "(water.json): sea, basin, switched off. Taking ...".
  const drawn = /water\.json\): (.+?)\. Taking/.exec(String(bag(bag(bag(identify).waiting)['scene.water']).why ?? ''))?.[1].split(', ')
  const kinds = [...new Set(drawn?.filter((x) => x !== 'switched off'))].join(', ')
  const off = drawn && drawn.filter((x) => x === 'switched off').length * 2 >= drawn.length
  const water = (one: string) => (drawn ? `${cap(kinds)}, ${off ? 'drawn but switched off' : 'in place'}` : searched('scene.water', many(one)))
  const quality = bag(bag(identify).quality)

  const sheets: About['sheets'] = [
    ['The place', sheet(
      ['What it is', kind], ['On the map', say('mapName')], ['Town', say('town')], ['Municipality', say('municipality')], ['Province', say('province')], ['Region', say('region')], ['Country', say('country')],
      ['Height', n('height', (v) => `${Math.round(v)} m above the sea`)], ['Nearby', say('nearby', names)], ['Water near it', say('water', sea)], ['Land around', say('ground', land)],
    )],
    ['On your walk', sheet(
      ['Filmed on', date], ['Time there', time], ['Day of the walk', n('day', String)], ['Along the way', along], ['From your path', from],
      ['You stood', say('danStood', (_, f) => word(f.where) && cap(word(f.where)!))],
      ['Light', light], ['Sun', say('sun', (v) => { const s = bag(v); const h = num(s.height); return h === undefined ? undefined : h < 0 ? 'Below the horizon' : `${Math.round(h)}° high${word(s.from) ? `, in the ${s.from}` : ''}` })],
    )],
    ['Found in the splat', sheet(
      ['Water', water('water area')], ['Loose pieces', searched('scene.clean.shapes', many('piece'))], ['Haze', searched('scene.look.haze', () => 'Found')],
      ['You', found['scene.dan'] ? (bag(found['scene.dan']).inTheScan === false ? 'Spot known, hardly visible' : 'Spot known') : undefined],
      ['Filmed from', n('around', (v) => (v >= 355 ? 'all sides' : `${Math.round(v)}° of 360°`))], ['Weak sides', Array.isArray(quality.weakSides) && quality.weakSides.length ? quality.weakSides.join(', ') : undefined],
      ['Filmed for', n('filmed', minutes)], ['Drone height', n('aboveGround', (v) => `${Math.round(v)} m above the ground`)],
    )],
  ]
  const full = sheets.filter(([, l]) => l.length)
  const town = say('town')
  return {
    text,
    short: sheet(['What it is', kind], ['Where', [town, say('region') === town ? undefined : say('region')].filter(Boolean).join(', ') || undefined], ['Filmed', date && `${date}${time ? `, ${time}` : ''}`], ['Light', light], ['Along the way', along], ['Water in it', water('area')]),
    sheets: full,
    count: full.reduce((k, [, l]) => k + l.length, 0),
  }
}
