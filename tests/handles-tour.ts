import { get, set } from 'site/src/store'
import { site } from 'site/src/studio/frame'
import { shoot } from 'site/src/studio/handles/run'
import { make } from './rig-page'

/** The film of the studio beside the real walk past the same place, both from the same spot of the path. */
export async function splice(id: string, aspect: number, change?: (w: any) => void) {
  const a = await make(change, aspect)
  const { rig, world } = a
  const p = world.byId.get(id)!
  site.world = world
  site.stage = { rig, splats: { foot: rig.foot, base: rig.base }, terrain: { height: a.ground } } as any
  a.step(0.0001) // it learns the shape of the screen
  const foot = rig.foot(p)
  const film = shoot({ id, p, world, e: { view: p.view, scene: p.scene }, b: {}, own: {}, foot, drone: true, size: 50, high: () => 0 } as any)
  if (!film.length) return
  // The walk, playing by itself from the first picture of the film.
  set({ mode: 'path', playing: true, active: undefined, ready: true })
  rig.u = rig.uGoal = film[0].u
  rig['now'] = rig.way.look(rig.u)
  rig['flight'] = undefined
  rig.pose = { ...film[0].pose }
  let worst = 0, where = 0, n = 0; const list: any[] = []
  // The first picture is where both begin.
  for (const f of film.slice(1)) {
    if (f.mode === 'place' || f.part.startsWith('Back') || f.part.startsWith('Pressed')) break
    a.step(1 / 30)
    const q = rig.pose
    const off = Math.hypot(q.x - f.pose.x, q.z - f.pose.z) / f.pose.dist + Math.abs(Math.log(q.dist / f.pose.dist)) + Math.abs(q.pitch - f.pose.pitch) + Math.abs(Math.atan2(Math.sin(q.az - f.pose.az), Math.cos(q.az - f.pose.az)))
    if (off > worst) [worst, where] = [off, n]
    if (off > 0.01 && list.length < 5) list.push([n, f.part, +f.u.toFixed(2), +rig.u.toFixed(2), +(q.x - f.pose.x).toFixed(3), +(q.dist - f.pose.dist).toFixed(3), +(q.az - f.pose.az).toFixed(3), +(q.pitch - f.pose.pitch).toFixed(3), f.pose.dist | 0])
    n++
  }
  return { list, worst, where, n, total: film.length / 30, parts: [...new Set(film.map((f) => f.part))], form: film.map((f) => f.form), first: film[0].ds, last: film.at(-1)!.ds, u0: rig.stopOf(p)!.u0, mode: get().mode }
}
