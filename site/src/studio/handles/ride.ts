import { create } from 'zustand'
import { lookFrom } from '../camera'
import type { Stand } from '../move/body'
import { backTo, body, keep } from '../move/move'
import { now, useStudio } from '../state'
import { here, site } from '../frame'
import { after } from '../world'
import { hold } from './glass'
import { ctx } from './look'
import { sphere, track } from './parts'
import { ride, stepBack, type Track } from './simple'

// "Play" and the slider of the path: the camera of the studio goes along it, as scrolling moves it for visitors (simple.ts, ride()).

export const useRide = create<{ on: boolean; t: number; playing: boolean }>(() => ({ on: false, t: 0, playing: false }))
const say = useRide.setState
const is = useRide.getState
/** Seconds for once along it, where the path says nothing. */
const SECONDS = 9
let kept: { id: string; stand: Stand } | undefined
let way: { t: Track; mid: [number, number, number] } | undefined

/** Where the camera of the path is. For the panel, which goes to a dot, and for tests. */
export const at = (share: number): ReturnType<typeof ride> | undefined => way && ride(way.t, share, way.mid, stepBack(site.cam!.aspect < 0.8, now().id ? here()?.scene?.setting : undefined))
function begin() {
  const c = ctx()
  if (!c) return false
  way = { t: track(c), mid: sphere(c).c }
  if (is().on) return true
  kept = { id: c.id, stand: keep() }
  say({ on: true })
  const s = at(is().t)!
  lookFrom(s.eye.toArray(), s.look.toArray())
  return true
}
export function scrub(t: number) {
  if (begin()) say({ t, playing: false })
}
export function play() {
  const { playing, t } = is()
  if (playing) return say({ playing: false })
  if (t > 0.995) say({ t: 0 })
  if (begin()) say({ playing: true })
}
/** back: to where one stood before. Else one stays where the path has led. */
export function end(back = true) {
  if (!is().on) return
  say({ on: false, playing: false })
  hold()
  if (back && kept && kept.id === now().id && now().camera === 'free') backTo(kept.stand)
  kept = undefined
}
after.add((dt) => {
  const q = is()
  if (!q.on || !way) return
  if (now().camera !== 'free') return end(false)
  let { t } = q
  if (q.playing) {
    t = Math.min(1, t + Math.min(dt, 0.1) / (way.t.seconds ?? SECONDS))
    say({ t, playing: t < 1 })
  }
  const s = at(t)!
  // Drawn with the next picture: the camera has been placed already in this one.
  body.look(s.eye, s.look)
  hold(s, s.eye.distanceTo(s.look))
})
// Whoever takes hold of the picture goes on from there by hand.
addEventListener('pointerdown', (e) => { if (is().on && (e.target as Element).closest?.('.glass')) end(false) }, true)
addEventListener('wheel', (e) => { if (is().on && (e.target as Element).closest?.('.glass')) end(false) }, { capture: true, passive: true })
useStudio.subscribe((a, b) => { if (a.id !== b.id || a.screen !== b.screen) { end(false); say({ t: 0 }) } })
