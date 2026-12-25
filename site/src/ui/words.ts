import type { World } from '../journey'

export const day = (t: number | string, tz: string, long = true) =>
  new Intl.DateTimeFormat('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: tz }).format(new Date(t))
export const clock = (t: number, tz: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(t))

export const chapter = (world: World, i: number) => {
  const s = world.route.stages[i]
  const n = world.names[s.id]
  return n?.from && n.to ? (n.from === n.to ? n.to : `${n.from} to ${n.to}`) : s.name
}
/** The town or village you are passing. */
export const nearby = (world: World, stage: number, index: number) => {
  const along = world.names[world.route.stages[stage].id]?.along ?? []
  const i = index - world.route.first[stage]
  let name = along[0]?.[1]
  for (const [k, n] of along) if (k <= i) name = n
  return name ?? world.route.stages[stage].name
}
