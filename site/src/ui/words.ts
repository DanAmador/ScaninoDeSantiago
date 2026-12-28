import { timeZoneAt } from '../config'
import { type BuildingNode, type PlaceNode, type VisitNode, type World, apart, besides, chaptersOf } from '../journey'
import { overOf } from '../world/inside'

export const day = (t: number | string, tz: string, long = true) =>
  new Intl.DateTimeFormat('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: tz }).format(new Date(t))
export const clock = (t: number, tz: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(t))

export const chapter = (world: World, i: number) => {
  const s = world.route.stages[i]
  const n = world.names[s.id]
  return n?.from && n.to ? (n.from === n.to ? n.to : `${n.from} to ${n.to}`) : s.name
}
/** Where the path first comes to the town it leads to: the day, the metre, and the kilometres walked by the end of that day. */
export const arrivalOf = ({ words, names, route }: World) => {
  const place = words.arrival?.title && words.arrival.place
  const stage = place ? route.stages.findIndex((s) => names[s.id]?.to === place) : -1
  const town = stage < 0 ? undefined : names[route.stages[stage].id].along.find(([, n]) => n === place)
  if (!town) return
  const last = (route.first[stage + 1] ?? route.s.length) - 1
  return { stage, s: route.s[Math.min(route.first[stage] + town[0], last)], km: route.km[last] }
}
/** The town or village you are passing. */
export const nearby = (world: World, stage: number, index: number) => {
  const along = world.names[world.route.stages[stage].id]?.along ?? []
  const i = index - world.route.first[stage]
  let name = along[0]?.[1]
  for (const [k, n] of along) if (k <= i) name = n
  return name ?? world.route.stages[stage].name
}

const total = ({ route }: World) => Math.round(route.km[route.km.length - 1])
/** What the day line says about a spot of the walk, and the strip to who hears it: the day, or, on another date in a town where paths meet, that date and
 *  the town. stop: the scan somebody stands at. No kilometres where nobody has walked any. */
export function whereOf(world: World, stage: number, km: number, visit?: VisitNode, stop?: PlaceNode) {
  // On a flight the scan it left is still open for a while: where the walk is counts.
  const p = stop?.visit === visit ? stop : undefined
  const v = visit
  const own = !!p && apart(world, p)
  const sides = besides(world, stage, v, own)
  const s = world.route.stages[stage]
  if (!v || !(v.back || own)) return {
    ...sides, walked: true, title: `Day ${stage + 1} of ${world.route.stages.length}`, date: day(s.start, timeZoneAt(s.coordinates[0][1]), false), leads: chapter(world, stage),
    said: `Day ${stage + 1}, ${Math.round(km)} of ${total(world)} km`,
  }
  const at = p ?? v.places[0]
  const leads = v.name ?? `In ${v.town.name}`
  return { ...sides, walked: false, date: undefined, title: day(at.when, timeZoneAt(at.position[1]), false), leads, said: v.back ? `${leads}, after ${total(world)} km` : `${leads}, ${Math.round(km)} of ${total(world)} km` }
}
/** The dates of a visit, as the title and the days have them. */
export const datesOf = ({ places }: VisitNode, long = true) => {
  const all = [...new Set(places.map((p) => day(p.when, timeZoneAt(p.position[1]), long)))]
  return all.length > 1 ? `${all[0]} to ${all[all.length - 1]}` : all[0]
}
/** A day, or a chapter behind the last one, by its number: see besides(). */
export const chapterAt = (world: World, i: number) => {
  const v = chaptersOf(world)[i - world.route.stages.length]
  return v ? { name: v.name ?? v.town.name } : { name: `Day ${i + 1}`, day: i + 1 }
}

/** What a building is called: by its name, which is only there once it is confirmed, or by the village. */
export const houseOf = (b: BuildingNode) => b.name ?? (b.town ? `Indoors, ${b.town}` : 'Indoors')

/** Everything that is said about a scan having been made inside of a building. Nothing for one from outside, or on a walk without buildings. */
export function insideOf(p: PlaceNode) {
  const b = p.of
  if (!b) return
  const many = b.rooms.length
  const line = b.name ? `Inside ${b.the ? 'the ' : ''}${b.name}` : houseOf(b)
  const room = many > 1 ? `Room ${p.nth! + 1} of ${many}` : undefined
  // A house of its own is drawn around it, see house.ts: whose it was and what it looked like is not known.
  const alone = !room && !!overOf(p)
  return {
    line,
    room,
    /** For who hears the page: "inside the Museo do Pobo Galego, room 2 of 5". */
    said: [line, room].filter(Boolean).join(', ').replace(/^I/, 'i').replace(', Room', ', room'),
    /** The same in short, for phones, where the note has no space. */
    brief: room && b.layout !== 'known' ? 'Rooms in the order they were scanned, not where they really are.' : alone ? 'The house around it is made up.' : undefined,
    note: room && b.layout !== 'known'
      ? 'Scanned by phone. The rooms stand in the order they were scanned, not where they really are. Size and direction are estimated.'
      : `Scanned by phone. Size and direction are estimated${alone ? ', and the house around it is made up' : ''}.${p.positionCertain === false ? ' Its place on the map is a guess.' : ''}`,
  }
}
/** The name of a scan with that of its building, for the title of the page and of what is shared. */
export const titled = (p: PlaceNode) => (p.of?.name ? `${p.name}, ${p.of.name}` : p.name)

/** A row of scans in which the rooms of one building stand together as one. */
export const grouped = (row: PlaceNode[]) => {
  const out: { house?: BuildingNode; places: PlaceNode[] }[] = []
  for (const p of row) {
    const house = p.of && p.of.rooms.length > 1 ? p.of : undefined
    const last = out[out.length - 1]
    if (house && last?.house === house) last.places.push(p)
    else out.push({ house, places: [p] })
  }
  return out
}
/** "5 rooms, Tue 27 Aug" */
export const roomsOf = (b: BuildingNode) => {
  const days = [...new Set(b.rooms.map((p) => day(p.when, timeZoneAt(p.position[1]), false)))]
  return `${b.rooms.length} rooms, ${days.length > 1 ? `${days[0]} to ${days[days.length - 1]}` : days[0]}`
}
