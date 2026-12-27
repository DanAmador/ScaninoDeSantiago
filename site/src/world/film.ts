import type { Glass } from './track'

/** The film camera at the scans: a lens that opens and closes along the way, and a soft picture before and behind what it looks at. Only
 *  numbers, nothing is drawn here. A path asks for it with `lens` and `blur` (docs/scene-settings.md); without them nothing is different.
 *
 *  An angle is no measure of a picture: from 42 to 52 degrees things shrink by a fifth, from 72 to 82 by a sixth. So a lens is always
 *  counted by how much smaller it draws (the logarithm of its tangent), as distances are. Then the size of what is looked at is just the
 *  difference of the two, and it changes evenly wherever they do. */

/** The upright angle in degrees that everything is seen with where nobody asks for another. */
export const USUAL = 42
/** What a path may ask for, and the widest that an upright screen, which is wider close by, makes of it. */
export const LENS: [number, number] = [20, 90]
const MOST = 96
const half = (angle: number) => Math.tan((angle * Math.PI) / 360)
export const open = (angle: number) => Math.log(half(angle))
export const angle = (open: number) => (Math.atan(Math.exp(open)) * 360) / Math.PI
/** From one lens to another. */
export const between = (a: number, b: number, k: number) => (a === b ? a : angle(open(a) + (open(b) - open(a)) * k))
/** What a screen that is usually seen with `usual` makes of the lens a path asks for. */
export const seenBy = (usual: number, own: number) => (own === USUAL ? usual : Math.min(MOST, angle(open(usual) + open(own) - open(USUAL))))

/** One value for the whole path, or one for each of its points, like `look`. Nothing, if the path says nothing. `fog` only goes with them. */
export function each(p: { lens?: number | number[]; blur?: number | number[]; fog?: number | number[] }, n: number): Glass[] | undefined {
  if (p.lens === undefined && !p.blur) return
  const of = (v: number | number[] | undefined, usual: number, i: number) => (Array.isArray(v) ? v[Math.min(i, v.length - 1)] : v) ?? usual
  return Array.from({ length: n }, (_, i) => ({ lens: of(p.lens, USUAL, i), blur: of(p.blur, 0, i), ...(p.fog && { fog: of(p.fog, 0, i) }) }))
}

/** From value to value, never past any of them, and at rest at both ends: so a lens opens once and closes once, and does not breathe. */
export function eased(ts: number[], v: number[]) {
  const n = v.length - 1
  const slope = v.slice(1).map((q, i) => (q - v[i]) / (ts[i + 1] - ts[i]))
  const speed = v.map((_, i) => (i === 0 || i === n || slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])))
  return (t: number) => {
    if (t <= 0) return v[0]
    if (t >= 1) return v[n]
    let i = 0
    while (i < n - 1 && t > ts[i + 1]) i++
    const h = ts[i + 1] - ts[i]
    const u = (t - ts[i]) / h
    const [u2, u3] = [u * u, u * u * u]
    return v[i] * (2 * u3 - 3 * u2 + 1) + speed[i] * h * (u3 - 2 * u2 + u) + v[i + 1] * (3 * u2 - 2 * u3) + speed[i + 1] * h * (u3 - u2)
  }
}
