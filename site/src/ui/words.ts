import type { World } from '../journey'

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
