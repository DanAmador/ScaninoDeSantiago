import type { VisitNode, World } from '../journey'
import { chaptersOf } from '../journey'

/** The height strip: which spot of the walk lies where on it. The path has nearly all of it. Behind it, after a gap, comes a piece for what lies behind the
 *  end of the path, when the walk has come back to a town: there the scans stand evenly. Everything on the strip asks here, both ways. */
const GAP = 4
const PIECE = { share: 0.06, least: 24, most: 48 }

export interface Strip {
  /** Share of the width that the path takes, and at which the piece behind it begins (1: there is none). */
  path: number
  piece: number
  /** What the piece stands for. */
  visit?: VisitNode
  /** Share of the width at a metre of the walk, and back. */
  at: (s: number) => number
  from: (x: number) => number
  /** Even steps for the slider, on which every scan can be reached: metres on the path, STEP for each scan behind it. Always whole steps: the browser
   *  rounds others, and what it then says about its own rounding would take the walk back to where it was. */
  most: number
  step: (s: number) => number
  back: (v: number) => number
}
export const STEP = 100

export function stripOf(world: World, width: number): Strip {
  const { length } = world.route
  const visit = chaptersOf(world)[0]
  const n = visit?.of ?? 0
  const size = Math.min(PIECE.most, Math.max(PIECE.least, PIECE.share * width))
  const [path, piece] = visit ? [1 - (size + GAP) / width, 1 - size / width] : [1, 1]
  const whole = Math.ceil(length / STEP) * STEP
  return {
    path, piece, visit,
    at: (s) => (s <= length || !visit ? Math.min(1, s / length) * path : piece + Math.min(1, (s - length) / (n + 1)) * (1 - piece)),
    from: (x) => (x < piece || !visit ? Math.min(1, Math.max(0, x / path)) * length : length + Math.min(n, ((x - piece) / (1 - piece)) * (n + 1))),
    most: whole + n * STEP,
    step: (s) => (s <= length ? Math.round(s / STEP) * STEP : whole + Math.round(s - length) * STEP),
    back: (v) => (v <= length ? v : Math.min(length + n, length + Math.max(0, v - whole) / STEP)),
  }
}
