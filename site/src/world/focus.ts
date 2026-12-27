import { PHONE } from '../config'
import { quality } from '../quality'
import type { Rig } from './rig'
import { U } from './shared'

/** How soft a film view gets at the most, far behind the subject: this share of the height of the picture (the width of a Gauss curve). */
const SOFT = 0.0035
let much = 0
/** The same measure for a picture beside the big one (the studio's small one). */
export const softly = (blur: number) => blur * much * SOFT

/** Tells the shaders where the picture is sharp (soft() in shared.ts). On phones and light devices nothing gets soft: large points
 *  cost them the most. What lies right before the lens goes there too, which only makes it lighter. */
export function focused({ dist, half, blur, film }: Rig['focus'], dt: number) {
  const to = PHONE || quality() === 'light' ? 0 : 1
  much += Math.max(-dt / 0.6, Math.min(dt / 0.6, to - much))
  U.uFocus.value.set(dist, half, softly(blur), film)
}
