import type { Setup } from './setup'
import { SOFT } from './setup'
import { smooth } from './way'

// Which part of a drone scan is ever drawn. The page and the step that makes the light files (scripts/shown.mjs, called by
// pipeline/compress.py) both ask here, so that no point is sent that nobody can see, and none is missing.

/** The patch of a scan with its cover ending `reach` metres from the middle: points, ground and houses then end together. */
export function trimmed(data: Uint8Array, { n, cell }: { n: number; cell: number }, { reach, soft = SOFT, middle = [0, 0] }: NonNullable<Setup['clean']> = {}) {
  if (!reach) return data
  const out = data.slice()
  for (let j = 0, k = 3; j < n; j++)
    for (let i = 0; i < n; i++, k += 4) out[k] *= smooth(reach, reach * (1 - soft), Math.hypot((i + 0.5 - n / 2) * cell - middle[0], (j + 0.5 - n / 2) * cell - middle[1]))
  return out
}

/** Lowers the ground a scan lends to the land wherever there is water, or old foam would stand out of the new sea.
 *  at: the field of its waters, see water/field.ts. */
export function sunk(data: Uint8Array, { n, cell }: { n: number; cell: number }, at: (x: number, z: number) => [number, number, number, number]) {
  const out = data.slice()
  // Its cover ends some way before the water, so the outermost rocks were missing. Where it is near, it now runs out to the sea.
  const near = (i: number, j: number) => {
    let most = 0
    for (let b = Math.max(0, j - 10); b <= Math.min(n - 1, j + 10); b++) for (let a = Math.max(0, i - 10); a <= Math.min(n - 1, i + 10); a++) if ((a - i) ** 2 + (b - j) ** 2 < 105) most = Math.max(most, data[(b * n + a) * 4 + 3])
    return most
  }
  const view = new DataView(out.buffer)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [shore, , level, sea] = at((i + 0.5 - n / 2) * cell, (j + 0.5 - n / 2) * cell)
    const k = (n * n * 2 + j * n + i) * 2
    if (sea) {
      // The land lies half a metre lower than told, see fit() in terrain.ts: this makes the sea exactly flat.
      const flat = Math.round((level + 0.5) * 100)
      if (shore > 0) view.setInt16(k, flat, true)
      else if (shore > -60) view.setInt16(k, Math.max(view.getInt16(k, true), flat + Math.round(Math.min(90, -shore * 6))), true)
      const belt = smooth(-50, -30, shore) * smooth(22, 10, shore)
      if (belt > 0) {
        const a = (j * n + i) * 4 + 3
        out[a] = Math.max(out[a], Math.round(near(i, j) * belt))
      }
      continue
    }
    if (shore > 0) view.setInt16(k, Math.min(view.getInt16(k, true), Math.round((level - 0.4 - Math.min(2, shore * 0.1)) * 100)), true)
  }
  return out
}

/** Can a point ever be seen? cover: 0 to 1, where it lies. big: its largest side in metres. most: from which size on none is
 *  shown. The same sum as `ragged` in splats.ts with the luckiest number a point can draw, in clear air. */
export const drawable = (cover: number, big: number, most: number) => big < most && cover + 0.2 - 0.35 * smooth(0.3, 1.6, big) > 0.5
