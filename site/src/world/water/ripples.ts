import * as THREE from 'three'
import { PHONE } from '../../config'
import type { wind } from './wind'

/** The waves, see wind.ts. Until they are worked out: water that is evenly rough. */
export function ripples(done: (t: THREE.Texture) => void) {
  const flat = new THREE.DataTexture(new Uint16Array([0, 0, 0, 0x3c00]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  flat.needsUpdate = true
  // The tests that only count have no workers, and draw nothing.
  if (typeof Worker === 'undefined') return flat as THREE.Texture
  const worker = new Worker(new URL('./ripples.worker.ts', import.meta.url), { type: 'module' })
  worker.onerror = () => (console.warn('no waves'), worker.terminate())
  worker.onmessage = ({ data: levels }: MessageEvent<ReturnType<typeof wind>>) => {
    worker.terminate()
    const n = levels[0].width
    const t = new THREE.DataTexture(levels[0].data, n, n, THREE.RGBAFormat, THREE.HalfFloatType)
    t.mipmaps = levels as never
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.anisotropy = 4
    t.needsUpdate = true
    flat.dispose()
    done(t)
  }
  worker.postMessage(PHONE ? 128 : 256)
  return flat as THREE.Texture
}

/** The same square is laid over itself in four sizes, twice each, turned and moving on their own: size in metres, turn, and
 *  how fast waves of that size run. No two sizes share a multiple, so no pattern comes back. */
const LAYERS = [[611, 0.32], [523, -0.41], [149, 0.71], [127, -0.18], [31.7, 0.12], [27.1, -0.83], [6.3, 0.55], [5.3, -0.37]].map(([size, turn]) => ({ size, turn, speed: Math.sqrt((9.81 * size) / 8 / (2 * Math.PI)) }))
/** Where each layer lies now: worked out here, because far from the origin and late in the day a shader counts too coarsely.
 *  `x`, `z`: the drawing origin in metres. `scale`: 1 at sea, smaller for small water. `wind`: where the waves run. */
export function lay(out: THREE.Vector4[], x: number, z: number, time: number, scale = 1, wind = 0, flow: [number, number] = [0, 0], pace = 1) {
  const px = x - Math.sin(flow[1]) * flow[0] * time
  const pz = z - Math.cos(flow[1]) * flow[0] * time
  LAYERS.forEach(({ size, turn, speed }, k) => {
    const l = size * scale
    const [c, s] = [Math.cos(turn + wind) / l, Math.sin(turn + wind) / l]
    const [u, v] = [c * px + s * pz - (speed * Math.sqrt(scale) * pace * time) / l, -s * px + c * pz]
    out[k].set(c, s, u - Math.floor(u), v - Math.floor(v))
  })
}
