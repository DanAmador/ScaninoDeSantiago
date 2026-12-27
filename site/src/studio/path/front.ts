import * as THREE from 'three'
import { create } from 'zustand'
import { smooth } from '../../world/way'
import { live, site } from '../frame'
import { useRun } from '../handles/run'
import { body, jumps } from '../move/move'
import * as scan from '../move/scan'
import { now, useStudio } from '../state'
import { usePeek } from './second'

// Some scans can only be looked at from close by: around the way of the visitors stand the walls of the room, trees, or the blur of what
// the phone hardly saw. The whole path is seen from further off, and there all that stood in front. So in the opening view what is nearer
// than the path is not drawn, as on the walk (stand.front). Whoever goes closer than that has it all again.

interface Front {
  id: string
  /** What is looked at, and how far around it everything stays. */
  at: THREE.Vector3
  room: number
}
export const useFront = create<{ on?: Front }>(() => ({}))
export const leaveOut = (on?: Front) => { if (on || useFront.getState().on) useFront.setState({ on }) }
/** Metres before the eye that stay free at this moment. */
function free(): number {
  const { on } = useFront.getState()
  if (!on || usePeek.getState().big || useRun.getState().on) return 0
  return Math.max(0, body.at.distanceTo(on.at) - on.room)
}
useStudio.subscribe((s) => {
  const { on } = useFront.getState()
  // Whoever compares versions, looks for floaters or at the raw file wants to see everything.
  if (on && (s.id !== on.id || s.screen !== 'place' || s.camera !== 'free' || s.raw || s.blind || s.judging)) leaveOut()
})
jumps.add(() => leaveOut())
let was = ''
/** What was changed for it, to be put back. */
const blurs = new Map<THREE.Vector3, THREE.Vector3>()
/** Right after the scans have got their numbers for this picture. */
function wear() {
  const near = free()
  const { on } = useFront.getState()
  if (on && !near && !body.moving && !usePeek.getState().big && !useRun.getState().on) leaveOut()
  scan.front.near = near
  const l = live()
  const mesh = l?.mesh
  let top = 1
  if (near && l) {
    l.fx.nearCut.value = near / 1.2 / l.foot.scale
    // Around a phone scan this only works as on the walk, where also steps aside what stands before the subject.
    if (l.wide) {
      Object.assign(l.fx.wide.value, { y: 0, z: l.wide.low, w: l.wide.aside })
      if (l.place.scene?.setting === 'indoor') {
        // Whoever stands as high as the ceiling looks along it, and it is a blur before all the rest: then the room is open above.
        const h = body.at.y - scan.height(l.place, on!.at.x, on!.at.z)
        const lid = Math.max(1.1 * (l.place.stand?.tall ?? 0), 0.7 * l.wide.low)
        top = Math.min(1, lid / l.wide.low) + (1 - Math.min(1, lid / l.wide.low)) * (1 - smooth(0.65, 0.85, h / l.wide.low))
        l.fx.wide.value.z *= top
        l.fx.top.value = Math.min(l.fx.top.value, l.wide.low * top)
      }
      const { value } = l.fx.blur
      if (value.y > scan.BLUR[1]) {
        blurs.set(value, value.clone())
        Object.assign(value, { x: scan.BLUR[0], y: scan.BLUR[1] })
      }
    }
  }
  for (const [value, had] of blurs) if (!near || value !== l?.fx.blur.value) {
    value.copy(had)
    blurs.delete(value)
  }
  const key = near ? `${now().id}|${near.toFixed(2)}|${top.toFixed(2)}` : ''
  if (key !== was && mesh) mesh.updateVersion()
  was = key
}
let hung: typeof site.stage
/** Asked every frame, does something once for each stage. */
export function hang() {
  const { stage } = site
  if (!stage || stage === hung) return
  hung = stage
  const { splats } = stage
  const update = splats.update.bind(splats)
  splats.update = (...a) => {
    update(...a)
    wear()
  }
}
