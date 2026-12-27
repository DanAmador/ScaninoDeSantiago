import { type SplatMesh, dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { SOFT } from './setup'
import { smooth } from './way'

// The sphere of a scan as a real ball: what lies outside of it is not drawn, on all sides and also above and below. Nothing but this
// asks for it, so the scan as it was trained can wear it too. It comes before all else that changes the points, and so judges them
// where they lie in the file.

/** Share of the radius over which its points end, and how far their blurs may reach past it. */
const [EDGE, PAST] = [0.05, 0.03]

export function ballCut() {
  /** Its middle in splat space and its radius in units of the scan. 0: nothing is cut. */
  const ball = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 0))
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, ball: 'vec4' },
      outTypes: { gsplat: dyno.Gsplat },
      statements: ({ inputs: i, outputs: o }) =>
        dyno.unindentLines(`
          ${o.gsplat} = ${i.gsplat};
          if (${i.ball}.w > 0.0) {
            vec3 off = ${i.gsplat}.center - ${i.ball}.xyz, s = ${i.gsplat}.scales;
            float d = length(off), r = ${i.ball}.w;
            // How far the point reaches outwards and to the sides: twice its size, where it is nearly faded out.
            vec3 n = off / max(d, 1e-6), u = -${i.gsplat}.quaternion.xyz;
            n += 2.0 * cross(u, cross(u, n) + ${i.gsplat}.quaternion.w * n);
            float out_ = length(s * n), side = max(dot(s, s) - out_ * out_, 0.0);
            float far = sqrt((d + 2.0 * out_) * (d + 2.0 * out_) + 4.0 * side);
            // One that would stick out is made smaller until it fits, so that walls and ground keep their points up to the edge. What would
            // hardly be left of goes.
            float fit = clamp((r * ${(1 + PAST).toFixed(3)} - d) / max(far - d, 1e-6), 0.0, 1.0);
            ${o.gsplat}.scales = s * fit;
            // Not all end at the same line, or it would look chopped.
            float rnd = fract(sin(float(${i.gsplat}.index & 65535) * 12.9898) * 43758.5453);
            ${o.gsplat}.rgba.a = ${i.gsplat}.rgba.a * smoothstep(0.08, 0.3, fit) * (1.0 - smoothstep(r * ${(1 - EDGE).toFixed(3)}, r, d + (rnd - 0.5) * ${EDGE.toFixed(3)} * r));
          }
        `),
    })
    return { gsplat: d.apply({ gsplat, ball }).gsplat }
  }) as NonNullable<SplatMesh['objectModifiers']>[0]
  return { modifier, ball }
}
/** The ground of a scan where the ball meets it, height by height: a ball that hangs above it leaves a small circle. The land takes over
 *  a little further out, so that the ball never stands beside its own ground. data: colours and cover, then heights in cm. */
export function met(data: Uint8Array, { n, cell }: { n: number; cell: number }, { c, r }: { c: number[]; r: number }, [x, z] = [0, 0]) {
  const out = data.slice()
  const view = new DataView(data.buffer, data.byteOffset)
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const round = Math.sqrt(Math.max(0, r ** 2 - (view.getInt16((n * n * 2 + k) * 2, true) / 100 - c[1]) ** 2))
      out[k * 4 + 3] *= round && smooth(round / (1 - SOFT), round, Math.hypot(x + (i + 0.5 - n / 2) * cell - c[0], z + (j + 0.5 - n / 2) * cell - c[2]))
    }
  return out
}
/** Does the ball take what lies at this spot of the file? For whoever asks what a finger points at. */
export const outside = ({ x, y, z, w }: THREE.Vector4, a: number, b: number, c: number) => w > 0 && (a - x) ** 2 + (b - y) ** 2 + (c - z) ** 2 > w * w
