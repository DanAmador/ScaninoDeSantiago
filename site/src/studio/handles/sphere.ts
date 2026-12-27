import { toFree } from '../camera'
import { keepOnly, now, tell, useStudio } from '../state'
import { base, chosen, cuts, editable } from '../world'
import { change } from './history'
import type { Ctx } from './look'
import { setSphere, stateOf } from './parts'
import { useHandles } from './store'

// "Only inside the sphere" and "Everything", over the picture and with the key B.

// The way visitors get it is looked at for a moment only, and is not kept.
useStudio.subscribe((a, b) => { if (a.only !== b.only && !useHandles.getState().preview) keepOnly(a.only) })
// Whoever opens the sphere wants to see what it cuts.
useHandles.subscribe((a, b) => { if (a.key === 'sphere' && b.key !== 'sphere' && now().screen === 'place') onlyIn(true) })

/** From now on, also in the next scans. The picture stays where it is: with a sphere of Dan's the way in goes by its size. */
export function onlyIn(on: boolean) {
  const { camera, guest, id } = now()
  if (on === cuts(id!)) return
  if (camera === 'visitor' && !guest) toFree()
  tell({ only: on })
}
/** The worked-out sphere cuts the picture, but nobody has said yet that it should for visitors. */
export const offered = (id?: string) => !!id && cuts(id) && editable(id) && !now().blind && stateOf('sphere', chosen(id), base(id)).state !== 'yours'
/** The worked-out sphere becomes Dan's own, as if it had been dragged there: one step to undo, and saved with everything else. */
export function cutTo(c: Ctx) {
  change(c.id, setSphere(c, {}))
  if (now().only === false) tell({ only: undefined })
}
