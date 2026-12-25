import * as THREE from 'three'

// Dan, as a figure cut from card like the towns. Everything is made here in code: one skinned mesh, one draw call,
// one colour per facet. Faces +z, his left is +x, feet on y = 0, 1.78 m tall.
// This file knows no material: give it any that can skin (paint.ts for the site, paint-tsl.ts for nodes).
//
//   const dan = new Walker(card(GLSL, U)).dress(outfit('2024-08-20'));  shade = new Shade(dan.rods, GLSL, U)
//   every frame: dan.set(gaze(alive(walk(way, speed), time), drone), { pack: true });  shade.lay(sunInHisFrame, groundHeight)
//   Move his group along the route by the same `way`. rise(seat, risen(seat), t) gets him up (t back to 0: sits him down),
//   step(risen(seat), walk(0), t) puts his feet from there into the walk. fitted.json: his real poses at three places.

type V3 = readonly [number, number, number]

// ---------------------------------------------------------------- bones: name and where the joint is at rest
const REST = {
  hips: [0, 0.94, 0], spine: [0, 1.08, 0], chest: [0, 1.26, 0], neck: [0, 1.49, -0.012], head: [0, 1.565, 0.004],
  armL: [0.178, 1.435, -0.005], foreL: [0.178, 1.14, -0.005], handL: [0.178, 0.88, -0.005],
  armR: [-0.178, 1.435, -0.005], foreR: [-0.178, 1.14, -0.005], handR: [-0.178, 0.88, -0.005],
  thighL: [0.093, 0.92, 0], shinL: [0.093, 0.5, 0], footL: [0.093, 0.085, 0], toeL: [0.093, 0.03, 0.115],
  thighR: [-0.093, 0.92, 0], shinR: [-0.093, 0.5, 0], footR: [-0.093, 0.085, 0], toeR: [-0.093, 0.03, 0.115],
  // Things he may or may not have with him. Bones too, so that they need no draw call of their own.
  pack: [0, 1.2, -0.13], straps: [0, 1.26, 0], cap: [0, 1.565, 0.004], shades: [0, 1.565, 0.004], pad: [0, 1, 0.4], bottle: [0, 1, 0.6], vee: [0.178, 0.88, -0.005],
} satisfies Record<string, V3>
type Bone = keyof typeof REST
const NAMES = Object.keys(REST) as Bone[]
const THIGH = 0.42, SHIN = 0.415, ARM = 0.295, FORE = 0.26, ANKLE = 0.085, BALL = 0.115, HEEL = 0.072

// ---------------------------------------------------------------- colours, as they are seen on screen
export const PAINT = {
  skin: 0xbd8d73, lip: 0xa06a55, hair: 0x2f2723, beard: 0x87604e, white: 0xdcdee0, mustard: 0xc68f38, navy: 0x2b2c33, sky: 0x8697ad, stripe: 0xd4d6d8,
  shoe: 0x6a6768, sole: 0xd9d8d4, coral: 0xc07a64, sock: 0x2e2c2f, pack: 0x565c66, packDark: 0x3a3e47, packLight: 0x858c95, cap: 0xa3a19c, lens: 0x32423f, pad: 0x82868b, screen: 0x2c3a45, water: 0xb9bf62, clear: 0xb4bdc0, drone: 0xa3a6a6, droneDark: 0x55585b, blade: 0x8d9092,
}
type Paint = keyof typeof PAINT
/** Two parts change their colour with the day. */
const SHIRT = 'shirt', SHORTS = 'shorts', TRIM = 'trim'
type Slot = Paint | typeof SHIRT | typeof SHORTS | typeof TRIM
export interface Outfit { shirt: Paint; shorts: Paint; cap?: boolean; shades?: boolean }
/** By day of the walk, from the drone's photos. Places that differ from their day are named by their number. */
export const OUTFITS: Record<string, Outfit> = {
  '2024-08-06': { shirt: 'white', shorts: 'navy' }, '2024-08-07': { shirt: 'mustard', shorts: 'navy', cap: true }, '2024-08-08': { shirt: 'white', shorts: 'sky' },
  '2024-08-09': { shirt: 'mustard', shorts: 'sky' }, '2024-08-10': { shirt: 'white', shorts: 'sky' }, '2024-08-11': { shirt: 'mustard', shorts: 'navy' },
  '2024-08-12': { shirt: 'white', shorts: 'navy' }, '2024-08-13': { shirt: 'white', shorts: 'sky' }, '2024-08-19': { shirt: 'white', shorts: 'sky' },
  '2024-08-20': { shirt: 'mustard', shorts: 'sky' }, '2024-08-21': { shirt: 'white', shorts: 'sky', shades: true }, '2024-08-22': { shirt: 'white', shorts: 'navy' },
  '2024-08-24': { shirt: 'white', shorts: 'sky' }, '2024-08-26': { shirt: 'white', shorts: 'navy', shades: true },
  '0080': { shirt: 'mustard', shorts: 'sky', shades: true }, '0094': { shirt: 'mustard', shorts: 'sky' }, '0071': { shirt: 'mustard', shorts: 'navy', cap: true },
}
export function outfit(day: string, place = ''): Outfit {
  const days = Object.keys(OUTFITS).filter((k) => k.length > 4 && k <= day.slice(0, 10))
  return OUTFITS[place] ?? OUTFITS[days.at(-1) ?? '2024-08-06']
}

// ---------------------------------------------------------------- the shape
type Hold = Bone | [Bone, Bone, number]
interface Ring { c: V3; u: V3; v: V3; hold: Hold; paint?: Slot | ((side: number) => Slot); shade?: number }
const mirror = (s: Bone) => s.replace(/L$/, 'R') as Bone

class Cutter {
  at: number[] = []; index: number[] = []; weight: number[] = []; slots: Slot[] = []; shade: number[] = []
  private flip = false
  constructor(private bones: string[]) {}
  private put(p: THREE.Vector3, hold: Hold) {
    const [a, b, w] = typeof hold === 'string' ? [hold, hold, 0] : hold
    const id = (n: Bone) => this.bones.indexOf(this.flip ? mirror(n) : n)
    this.at.push(this.flip ? -p.x : p.x, p.y, p.z); this.index.push(id(a), id(b), 0, 0); this.weight.push(1 - w, w, 0, 0)
  }
  /** One flat facet, turned so that it looks away from `from`. */
  face(p: THREE.Vector3[], hold: Hold[], slot: Slot, from: THREE.Vector3, shade = 1) {
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]))
    if (n.lengthSq() < 1e-14) return
    const out = n.dot(p[0].clone().add(p[1]).add(p[2]).divideScalar(3).sub(from)) > 0
    for (const i of out !== this.flip ? [0, 1, 2] : [0, 2, 1]) this.put(p[i], hold[i])
    this.slots.push(slot); this.shade.push(shade)
  }
  /** A skin over rings, closed at both ends. */
  loft(rings: Ring[], sides: number, turn = 0.5) {
    const mid = rings.map((r) => new THREE.Vector3(...r.c))
    const pts = rings.map((r, k) => Array.from({ length: sides }, (_, i) => {
      const a = ((i + turn) / sides) * 2 * Math.PI
      return mid[k].clone().addScaledVector(new THREE.Vector3(...r.u), Math.sin(a)).addScaledVector(new THREE.Vector3(...r.v), Math.cos(a))
    }))
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, [A, B] = [rings[k], rings[k + 1]]
      const s = typeof A.paint === 'function' ? A.paint(i) : A.paint!
      const m = mid[k].clone().add(mid[k + 1]).multiplyScalar(0.5)
      // A little unlike from facet to facet, as painted card is.
      const f = (A.shade ?? 1) * (0.975 + 0.05 * Math.abs(Math.sin(i * 12.9 + k * 78.2)))
      this.face([pts[k][i], pts[k][j], pts[k + 1][j]], [A.hold, A.hold, B.hold], s, m, f)
      this.face([pts[k][i], pts[k + 1][j], pts[k + 1][i]], [A.hold, B.hold, B.hold], s, m, f)
    }
    for (const [k, o] of [[0, 1], [rings.length - 1, rings.length - 2]]) {
      const r = rings[k], s = rings[Math.min(k, o)].paint!
      for (let i = 1; i + 1 < sides; i++) this.face([pts[k][0], pts[k][i], pts[k][i + 1]], [r.hold, r.hold, r.hold], typeof s === 'function' ? s(0) : s, mid[o], r.shade ?? 1)
    }
  }
  box(c: V3, half: V3, hold: Hold, paint: Slot, taper = 1, shade = 1) {
    const [x, y, z] = c, [a, b, d] = half, k = Math.SQRT2
    this.loft([{ c: [x, y - b, z], u: [a * k, 0, 0], v: [0, 0, d * k], hold, paint, shade }, { c: [x, y + b, z], u: [a * k * taper, 0, 0], v: [0, 0, d * k * taper], hold, shade }], 4)
  }
  /** The same once more on his other side. */
  both(make: () => void) { make(); this.flip = true; make(); this.flip = false }

  done(paint: (s: Slot) => number) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3))
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.index, 4))
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.weight, 4))
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.at.length), 3, true))
    g.computeVertexNormals()
    this.dye(g, paint)
    return g
  }
  dye(g: THREE.BufferGeometry, paint: (s: Slot) => number) {
    const a = g.getAttribute('color') as THREE.BufferAttribute, to = a.array as Uint8Array
    this.slots.forEach((s, i) => {
      const c = paint(s), k = this.shade[i], rgb = [c >> 16, (c >> 8) & 255, c & 255].map((v) => Math.min(255, v * k))
      for (let j = 0; j < 3; j++) to.set(rgb, i * 9 + j * 3)
    })
    a.needsUpdate = true
  }
}
/** Rings lying flat, for all that stands upright: height, half width, half depth, forward. */
const flat = (x: number, y: number, a: number, b: number, z: number, hold: Hold, paint?: Ring['paint'], shade?: number): Ring => ({ c: [x, y, z], u: [a, 0, 0], v: [0, 0, b], hold, paint, shade })
/** Rings standing up, for shoes. */
const upright = (x: number, y: number, z: number, a: number, b: number, hold: Hold, paint?: Ring['paint']): Ring => ({ c: [x, y, z], u: [a, 0, 0], v: [0, b, 0], hold, paint })

function cut() {
  const c = new Cutter(NAMES)
  // T-shirt, loose at the hem
  c.loft([
    flat(0, 0.888, 0.2, 0.15, 0.008, 'hips', SHIRT, 0.93), flat(0, 0.96, 0.19, 0.147, 0.014, ['hips', 'spine', 0.3], SHIRT), flat(0, 1.07, 0.181, 0.142, 0.02, 'spine', SHIRT), flat(0, 1.19, 0.181, 0.136, 0.016, ['spine', 'chest', 0.6], SHIRT),
    flat(0, 1.31, 0.189, 0.128, 0.006, 'chest', SHIRT), flat(0, 1.4, 0.185, 0.112, -0.004, 'chest', SHIRT), flat(0, 1.455, 0.142, 0.092, -0.012, 'chest', SHIRT), flat(0, 1.492, 0.085, 0.07, -0.014, 'chest', SHIRT), flat(0, 1.508, 0.062, 0.06, -0.01, 'chest'),
  ], 12)
  c.loft([flat(0, 1.45, 0.058, 0.058, -0.012, 'chest', 'skin', 0.86), flat(0, 1.51, 0.053, 0.056, -0.008, 'neck', 'skin', 0.86), flat(0, 1.585, 0.05, 0.054, -0.002, 'head')], 8)
  // Seat of the shorts
  c.loft([flat(0, 0.96, 0.17, 0.128, 0, 'hips', SHORTS), flat(0, 0.87, 0.176, 0.132, -0.002, 'hips', SHORTS), flat(0, 0.815, 0.1, 0.095, -0.004, 'hips')], 10)
  // Head: one shape, hair, beard and skin only as colours of its facets. Side 0 looks ahead.
  const face = (front: Slot, side: Slot, back: Slot = 'hair', wide = 2) => (i: number) => { const d = Math.min(i, 12 - i); return d < wide ? front : d < 4 ? side : back }
  c.loft([
    flat(0, 1.546, 0.036, 0.034, 0.05, 'head', 'beard', 0.92), flat(0, 1.558, 0.053, 0.062, 0.03, 'head', face('beard', 'beard', 'skin')), flat(0, 1.592, 0.069, 0.086, 0.011, 'head', face('beard', 'beard', 'skin')),
    flat(0, 1.618, 0.074, 0.094, 0.006, 'head', face('skin', 'beard')), flat(0, 1.645, 0.077, 0.097, 0.003, 'head', face('skin', 'skin')), flat(0, 1.712, 0.078, 0.098, 0, 'head', face('skin', 'hair')), flat(0, 1.735, 0.074, 0.092, -0.003, 'head', 'hair'), flat(0, 1.755, 0.06, 0.076, -0.006, 'head'),
  ], 12, 0)
  c.loft([flat(0, 1.703, 0.0795, 0.094, -0.009, 'head', 'hair', 0.9), flat(0, 1.728, 0.0815, 0.1, -0.001, 'head', 'hair', 1), flat(0, 1.757, 0.072, 0.094, 0.001, 'head', 'hair', 1.08), flat(0, 1.776, 0.045, 0.062, 0.003, 'head', 'hair', 1.12), flat(0, 1.782, 0.015, 0.02, 0.003, 'head')], 12, 0)
  c.loft([flat(0, 1.622, 0.017, 0.012, 0.099, 'head', 'skin', 1.03), flat(0, 1.628, 0.017, 0.022, 0.1, 'head', 'skin', 1.06), flat(0, 1.678, 0.008, 0.008, 0.093, 'head')], 4)
  c.box([0, 1.6, 0.093], [0.021, 0.0035, 0.006], 'head', 'lip')
  c.both(() => {
    c.box([0.082, 1.655, -0.006], [0.008, 0.026, 0.015], 'head', 'skin', 1.1, 0.93)
    c.box([0.03, 1.667, 0.089], [0.007, 0.0065, 0.006], 'head', 'hair')
    c.box([0.031, 1.689, 0.092], [0.015, 0.0035, 0.005], 'head', 'hair')
    // Sleeve: comes out of the shoulder sideways and turns down; then arm and hand
    const x = 0.178, sleeve = (cx: number, cy: number, u: [number, number], d: number, hold: Hold, shade = 1): Ring => ({ c: [cx, cy, -0.006], u: [u[0], u[1], 0], v: [0, 0, d], hold, paint: SHIRT, shade })
    c.loft([sleeve(0.09, 1.405, [0.012, 0.074], 0.084, 'chest'), sleeve(0.142, 1.396, [0.036, 0.068], 0.083, ['chest', 'armL', 0.25]), sleeve(0.176, 1.368, [0.056, 0.05], 0.08, ['chest', 'armL', 0.75]), sleeve(0.188, 1.31, [0.064, 0.016], 0.077, 'armL'), sleeve(0.187, 1.215, [0.066, 0], 0.077, 'armL', 0.8), flat(x, 1.212, 0.04, 0.042, -0.005, 'armL')], 8)
    c.loft([flat(x, 1.27, 0.046, 0.05, -0.005, 'armL', 'skin', 0.93), flat(x, 1.19, 0.043, 0.047, -0.005, 'armL', 'skin'), flat(x, 1.14, 0.04, 0.044, -0.005, ['armL', 'foreL', 0.5], 'skin'), flat(x, 1.085, 0.043, 0.045, -0.004, 'foreL', 'skin'), flat(x, 0.98, 0.034, 0.036, -0.005, 'foreL', 'skin'), flat(x, 0.885, 0.025, 0.029, -0.005, ['foreL', 'handL', 0.5], 'skin'),
      flat(x, 0.845, 0.022, 0.04, 0, 'handL', 'skin', 1.04), flat(x - 0.004, 0.79, 0.02, 0.042, 0.002, 'handL', 'skin', 1.04), flat(x - 0.014, 0.73, 0.013, 0.033, 0, 'handL')], 8)
    c.loft([flat(x - 0.004, 0.85, 0.012, 0.014, 0.034, 'handL', 'skin'), flat(x - 0.01, 0.8, 0.012, 0.013, 0.056, 'handL', 'skin'), flat(x - 0.018, 0.765, 0.008, 0.009, 0.056, 'handL')], 5)
    // Shorts with their stripe on the outside, leg, sock
    const h = 0.093, side = (i: number): Slot => (i === 2 ? TRIM : SHORTS)
    c.loft([flat(h - 0.004, 0.92, 0.088, 0.118, 0.002, ['hips', 'thighL', 0.35], SHORTS), flat(h + 0.002, 0.865, 0.104, 0.126, 0, ['hips', 'thighL', 0.65], side), flat(h + 0.006, 0.79, 0.106, 0.12, 0.002, 'thighL', side), flat(h + 0.008, 0.615, 0.106, 0.112, 0.004, 'thighL', SHORTS, 0.72), flat(h, 0.612, 0.062, 0.066, 0, 'thighL')], 10)
    c.loft([flat(h, 0.68, 0.074, 0.08, 0.004, 'thighL', 'skin', 0.9), flat(h, 0.56, 0.062, 0.067, 0.004, 'thighL', 'skin'), flat(h, 0.5, 0.055, 0.062, 0.004, ['thighL', 'shinL', 0.5], 'skin', 1.03), flat(h, 0.44, 0.053, 0.057, -0.003, 'shinL', 'skin'), flat(h, 0.35, 0.056, 0.062, -0.013, 'shinL', 'skin'), flat(h, 0.22, 0.041, 0.045, -0.006, 'shinL', 'skin'), flat(h, 0.135, 0.034, 0.04, -0.002, 'shinL', 'sock'), flat(h, 0.075, 0.034, 0.042, 0, ['shinL', 'footL', 0.5])], 8)
    // Shoe: a white sole under grey cloth, coral at the heel
    c.loft([upright(h, 0.075, -0.074, 0.028, 0.042, 'footL', 'coral'), upright(h, 0.075, -0.045, 0.041, 0.056, 'footL', 'shoe'), upright(h, 0.072, 0.03, 0.045, 0.058, 'footL', 'shoe'), upright(h, 0.055, 0.105, 0.052, 0.043, ['footL', 'toeL', 0.5], 'shoe'), upright(h, 0.045, 0.165, 0.045, 0.03, 'toeL', 'shoe'), upright(h, 0.042, 0.198, 0.022, 0.018, 'toeL')], 8)
    const sole = (z: number, w: number, y: number, hold: Hold): Ring => ({ c: [h, y, z], u: [w, 0, 0], v: [0, 0.021, 0], hold, paint: 'sole' })
    c.loft([sole(-0.088, 0.032, 0.03, 'footL'), sole(-0.055, 0.05, 0.022, 'footL'), sole(0.03, 0.052, 0.021, 'footL'), sole(0.115, 0.061, 0.02, ['footL', 'toeL', 0.5]), sole(0.175, 0.052, 0.024, 'toeL'), sole(0.212, 0.026, 0.034, 'toeL')], 4)
  })
  // Backpack as he carried it: tall, a lid on top, lighter mesh at the sides. Sits on the hips, higher than his shoulders.
  c.loft([flat(0, 0.93, 0.125, 0.075, -0.235, 'pack', 'packDark'), flat(0, 0.98, 0.155, 0.11, -0.25, 'pack', 'pack'), flat(0, 1.2, 0.165, 0.125, -0.255, 'pack', (i) => (i === 2 || i === 7 ? 'packLight' : 'pack')), flat(0, 1.42, 0.155, 0.11, -0.245, 'pack', 'packDark'), flat(0, 1.45, 0.15, 0.105, -0.24, 'pack', 'pack', 1.1), flat(0, 1.545, 0.135, 0.1, -0.23, 'pack', 'pack', 1.15), flat(0, 1.575, 0.09, 0.06, -0.225, 'pack')], 10)
  c.loft([flat(0, 1.0, 0.105, 0.035, -0.355, 'pack', 'packDark'), flat(0, 1.05, 0.115, 0.05, -0.365, 'pack', 'packDark', 1.1), flat(0, 1.27, 0.105, 0.045, -0.365, 'pack', 'packLight'), flat(0, 1.31, 0.09, 0.02, -0.345, 'pack')], 8)
  c.both(() => {
    const s = (y: number, x: number, z: number, w = 0.024): Ring => ({ c: [x, y, z], u: [w, 0, w / 4], v: [0, 0.004, 0.01], hold: 'straps', paint: 'packDark' })
    c.loft([s(1.4, 0.088, -0.13), s(1.497, 0.092, -0.07), s(1.492, 0.1, 0.045), s(1.4, 0.108, 0.106), s(1.27, 0.122, 0.121), s(1.16, 0.15, 0.09, 0.016), s(1.1, 0.178, 0.01, 0.01), s(1.06, 0.165, -0.1, 0.01)], 4)
    const belt = (x: number, z: number, u: V3, h: number): Ring => ({ c: [x, 0.965, z], u, v: [0, h, 0], hold: 'straps', paint: 'packDark' })
    c.loft([belt(0.16, -0.135, [0.01, 0, 0.01], 0.03), belt(0.203, -0.03, [0.012, 0, 0], 0.038), belt(0.178, 0.088, [0.01, 0, 0.008], 0.036), belt(0.09, 0.152, [0.004, 0, 0.01], 0.022), belt(0, 0.17, [0, 0, 0.007], 0.014)], 4)
  })
  c.box([0, 1.345, 0.129], [0.1, 0.006, 0.004], 'straps', 'packDark')
  // Cap
  c.loft([flat(0, 1.698, 0.092, 0.112, 0, 'cap', 'cap', 0.95), flat(0, 1.745, 0.091, 0.111, 0, 'cap', 'cap'), flat(0, 1.782, 0.074, 0.092, 0, 'cap', 'cap', 1.05), flat(0, 1.803, 0.035, 0.045, 0, 'cap')], 10)
  c.loft([upright(0, 1.707, 0.085, 0.078, 0.007, 'cap', 'cap'), upright(0, 1.703, 0.14, 0.07, 0.006, 'cap', 'cap'), upright(0, 1.692, 0.182, 0.035, 0.004, 'cap')], 6)
  c.both(() => { c.box([0.035, 1.665, 0.099], [0.024, 0.015, 0.004], 'shades', 'lens', 1.06); c.loft([upright(0.061, 1.674, 0.1, 0.003, 0.005, 'shades', 'lens'), upright(0.083, 1.672, 0.005, 0.003, 0.004, 'shades')], 4) })
  c.box([0, 1.673, 0.102], [0.012, 0.003, 0.003], 'shades', 'lens')
  // Controller with its folded sticks, bottle, and two fingers for a greeting
  c.box([0, 1, 0.4], [0.088, 0.052, 0.014], 'pad', 'pad'); c.box([0, 1, 0.417], [0.062, 0.04, 0.003], 'pad', 'screen'); c.both(() => c.box([0.074, 1.02, 0.42], [0.006, 0.006, 0.008], 'pad', 'packDark'))
  c.loft([flat(0, 0.9, 0.028, 0.028, 0.6, 'bottle', 'water'), flat(0, 0.905, 0.034, 0.034, 0.6, 'bottle', 'water'), flat(0, 0.99, 0.034, 0.034, 0.6, 'bottle', 'clear'), flat(0, 1.065, 0.032, 0.032, 0.6, 'bottle', 'clear'), flat(0, 1.095, 0.013, 0.013, 0.6, 'bottle', 'white'), flat(0, 1.115, 0.013, 0.013, 0.6, 'bottle')], 8)
  for (const d of [-1, 1]) c.loft([flat(0.17, 0.775, 0.009, 0.01, 0.014 * d, 'vee', 'skin'), flat(0.168, 0.73, 0.009, 0.009, 0.014 * d + 0.012 * d, 'vee', 'skin'), flat(0.168, 0.685, 0.007, 0.007, 0.014 * d + 0.026 * d, 'vee')], 5)
  return c
}

// ---------------------------------------------------------------- poses: 34 numbers, so that any two can be mixed
/** hip: x y z, turn, tilt forward, lean to his left · back: bend, side, twist · head: nod, look to his left, cock
 *  · feet, left then right: ankle x y z, turn outwards, heel up, knee outwards · hands, left then right: wrist x y z as seen
 *  from the shoulders' middle (turning with the chest), elbow outwards, palm turned */
export type Pose = number[]
export const P = { hip: 0, back: 6, head: 9, footL: 12, footR: 18, handL: 24, handR: 29, size: 34 } as const
const pose = (hip: number[], back: number[], head: number[], fl: number[], fr: number[], hl: number[], hr: number[]): Pose => [...hip, ...back, ...head, ...fl, ...fr, ...hl, ...hr]
const HANG = [0.225, -0.52, 0.07, 0.1, 0]
const PADS = [0.095, -0.31, 0.24, 0.3, 0.9]
const STRAP = [0.125, -0.13, 0.175, 0.2, 1.3]
const right = (h: number[]) => [-h[0], ...h.slice(1)]
export const POSES = {
  stand: pose([0, 0.915, 0, 0, 0.02, 0], [0.03, 0, 0], [0, 0, 0], [0.12, ANKLE, 0.02, 0.18, 0, 0], [-0.12, ANKLE, -0.02, 0.18, 0, 0], HANG, right(HANG)),
  /** Controller in both hands, eyes on the drone: add gaze(). */
  fly: pose([0.01, 0.915, 0, 0, 0, 0], [0.03, 0, 0], [0, 0, 0], [0.13, ANKLE, 0.03, 0.22, 0, 0], [-0.12, ANKLE, -0.03, 0.2, 0, 0], PADS, right(PADS)),
  bench: pose([0, 0.53, -0.4, 0, -0.05, 0], [0.32, 0, 0], [0.45, 0, 0], [0.15, ANKLE, 0.03, 0.15, 0, 0.1], [-0.13, ANKLE, -0.03, 0.15, 0, 0.1], [0.1, -0.29, 0.24, 0.25, 0.9], [-0.1, -0.29, 0.24, 0.25, 0.9]),
  ground: pose([0, 0.105, -0.42, 0, -0.35, 0], [0.62, 0, 0], [0.25, 0, 0], [0.16, ANKLE, 0.2, 0.1, -0.1, 0.2], [-0.14, ANKLE, 0.02, 0.1, -0.05, 0.2], [0.09, -0.3, 0.33, 0.4, 0.9], [-0.09, -0.3, 0.33, 0.4, 0.9]),
} satisfies Record<string, Pose>
export const mix = (a: Pose, b: Pose, t: number): Pose => a.map((v, i) => v + (b[i] - v) * t)
const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (6 * x - 15) + 10) }

/** The same man standing up from a seat, his feet where they are. */
export function risen(seat: Pose, as: Pose = POSES.stand): Pose {
  const p = as.slice(), [l, r] = [P.footL, P.footR]
  for (const f of [l, r]) for (let i = 0; i < 6; i++) p[f + i] = seat[f + i]
  p[l + 4] = p[r + 4] = 0
  const low = Math.min(seat[l + 1], seat[r + 1])
  const wide = Math.hypot(seat[l] - seat[r], seat[l + 2] - seat[r + 2]) / 2
  p[0] = (seat[l] + seat[r]) / 2; p[2] = (seat[l + 2] + seat[r + 2]) / 2 + 0.02
  p[1] = low + Math.sqrt(0.828 ** 2 - Math.max(0, wide - 0.09) ** 2)
  p[3] = seat[3]
  return p
}
/** Between a seat (0) and standing over the same feet (1). The weight goes over the feet first, then the legs push. */
export function rise(seat: Pose, up: Pose, t: number): Pose {
  const p = mix(seat, up, ease(t))
  // Feet and hands first, and the bow that nobody can get up without.
  const over = ease(t * 1.35), bow = Math.sin(Math.PI * ease(Math.min(1, t * 1.12)))
  p[0] = seat[0] + (up[0] - seat[0]) * over; p[2] = seat[2] + (up[2] - seat[2]) * over
  p[1] = seat[1] + (up[1] - seat[1]) * ease(t * 1.2 - 0.2)
  p[4] += 0.42 * bow; p[6] += 0.22 * bow; p[9] -= 0.4 * bow
  return p
}
/** From one stance to another by stepping: each foot is lifted once, and only if it has to go somewhere. */
export function step(a: Pose, b: Pose, t: number): Pose {
  const p = mix(a, b, ease(t))
  for (const [f, from] of [[P.footL, 0.05], [P.footR, 0.5]] as const) {
    const k = ease((t - from) / 0.45), far = Math.hypot(b[f] - a[f], b[f + 2] - a[f + 2])
    for (let i = 0; i < 6; i++) p[f + i] = a[f + i] + (b[f + i] - a[f + i]) * k
    p[f + 1] += Math.sin(Math.PI * k) * Math.min(0.09, far * 0.4); p[f + 4] += Math.sin(Math.PI * k) * Math.min(0.35, far)
  }
  return p
}

/** Metres that he gets on in two steps. */
export const stride = (speed: number) => 0.68 + 0.5 * Math.min(1.6, speed)
export type Arms = 'swing' | 'pad' | 'straps'
/** Walking, after `way` metres. Driven by the way and not by the time, so the foot on the ground stays where it is, whatever the speed.
 *  Move the figure by exactly the same way. */
export function walk(way: number, speed = 1.25, arms: Arms = 'swing', S = stride(speed)): Pose {
  const p = POSES.stand.slice(), DUTY = 0.62, go = Math.min(1, speed / 1.25)
  const beat = (way / S) % 1
  let low = 0
  for (const [f, off, x] of [[P.footL, 0, 0.085], [P.footR, 0.5, -0.085]] as const) {
    const u = (((beat + off) % 1) + 1) % 1
    let z: number, y = 0, heel: number
    if (u < DUTY) {
      const s = u / DUTY
      z = S * (DUTY / 2 - u)
      // Lands on the heel, rolls, and leaves over the ball.
      heel = -0.3 * go * (1 - ease(s / 0.18)) + 0.62 * (0.4 + 0.6 * go) * ease((s - 0.6) / 0.4)
    } else {
      const s = (u - DUTY) / (1 - DUTY), T = 1 - DUTY
      // Same speed as the ground at both ends of the swing.
      const h = s * s * (3 - 2 * s), m = (s - 3 * s * s + 2 * s ** 3)
      z = -S * DUTY / 2 + S * DUTY * h - S * T * m
      y = 0.045 * (0.5 + 0.5 * go) * Math.sin(Math.PI * s) ** 2
      heel = 0.62 * (0.4 + 0.6 * go) * (1 - ease(s / 0.7)) - 0.3 * go * ease((s - 0.55) / 0.45)
    }
    // Turned about the heel or the ball, whichever touches.
    const about = heel > 0 ? BALL : -HEEL, sn = Math.sin(heel), cs = Math.cos(heel)
    z -= 0.055 * go
    p[f] = x; p[f + 1] = y + ANKLE * cs + about * sn; p[f + 2] = z + 0.02 + about - about * cs + ANKLE * sn
    p[f + 3] = 0.2; p[f + 4] = heel; p[f + 5] = 0
    // The hip may be no higher than this leg reaches; a soft limit, or his knees would snap.
    low += Math.exp(-150 * (p[f + 1] + Math.sqrt(0.83 ** 2 - p[f + 2] ** 2) - 0.9))
  }
  const w = beat * 2 * Math.PI
  p[0] = 0.018 * Math.sin(w + 0.35); p[1] = 0.9 - Math.log(low + Math.exp(-150 * 0.022)) / 150; p[2] = 0
  p[3] = -0.09 * go * Math.cos(w); p[4] = 0.03 + 0.03 * go; p[5] = 0.03 * go * Math.sin(w)
  p[6] = 0.05; p[7] = -0.03 * go * Math.sin(w); p[8] = 0.16 * go * Math.cos(w); p[10] = -(p[3] + p[8])
  const arm = arms === 'pad' ? PADS : arms === 'straps' ? STRAP : null
  for (const [h, s] of [[P.handL, 1], [P.handR, -1]] as const) {
    const a = arm ?? [0.225, -0.5 + 0.03 * Math.cos(w * 2), 0.06 - s * 0.2 * go * Math.cos(w + 0.15), 0.12, 0]
    p[h] = s * a[0]; for (let i = 1; i < 5; i++) p[h + i] = a[i]
  }
  return p
}
/** Breath and small shifts of weight, so that he is never a statue. */
export function alive(p: Pose, time: number, much = 1): Pose {
  const q = p.slice(), b = Math.sin(time * 1.5), s = Math.sin(time * 0.31) + 0.5 * Math.sin(time * 0.83)
  q[6] += 0.012 * b * much; q[1] += 0.0015 * b * much; q[9] -= 0.01 * b * much
  q[10] += 0.05 * s * much; q[8] += 0.012 * s * much
  return q
}
/** Turns head, and a little the back, towards a point (in his own frame), as far as a neck goes. */
export function gaze(p: Pose, at: THREE.Vector3, much = 1): Pose {
  const q = p.slice(), d = at.clone().sub(new THREE.Vector3(p[0], p[1] + 0.68, p[2]))
  const side = THREE.MathUtils.euclideanModulo(Math.atan2(d.x, d.z) - p[3] - p[8] + Math.PI, 2 * Math.PI) - Math.PI
  const up = Math.atan2(d.y, Math.hypot(d.x, d.z))
  const yaw = THREE.MathUtils.clamp(side, -1.5, 1.5)
  q[8] += yaw * 0.25 * much; q[10] = THREE.MathUtils.lerp(p[10], yaw * 0.75, much)
  q[9] = THREE.MathUtils.lerp(p[9], THREE.MathUtils.clamp(-up - p[4] - p[6], -0.75, 0.6), much); q[6] -= Math.max(0, up - 0.5) * 0.2 * much
  return q
}

// ---------------------------------------------------------------- from a pose to bones
type At = { p: THREE.Vector3; q: THREE.Quaternion }
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0)
const vec = (a: ArrayLike<number>, i = 0) => new THREE.Vector3(a[i], a[i + 1], a[i + 2])
const turned = (pitch: number, yaw: number, roll: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, -roll, 'YXZ'))
/** A bone that points from a to b (at rest they all point down), its front as near to `front` as can be. */
function along(a: THREE.Vector3, b: THREE.Vector3, front: THREE.Vector3) {
  const y = a.clone().sub(b).normalize(), x = y.clone().cross(front)
  if (x.lengthSq() < 1e-9) x.copy(X)
  x.normalize()
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)))
}
/** Two bones that reach from a to b, bent towards `to`. Returns the joint between them, and the end if b is out of reach. */
function reach(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, to: THREE.Vector3) {
  const d = b.clone().sub(a), l = Math.min(d.length(), (l1 + l2) * 0.9995)
  d.normalize()
  const side = to.clone().addScaledVector(d, -to.dot(d)).normalize()
  const x = (l * l + l1 * l1 - l2 * l2) / (2 * l)
  return { joint: a.clone().addScaledVector(d, x).addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - x * x))), end: a.clone().addScaledVector(d, l), side }
}

export function solve(pose: Pose): Record<Bone, At> {
  const o = {} as Record<Bone, At>
  const hang = (n: Bone, from: Bone, q: THREE.Quaternion) => (o[n] = { p: vec(REST[n]).sub(vec(REST[from])).applyQuaternion(o[from].q).add(o[from].p), q })
  const [x, y, z, turn, tilt, lean, bend, side, twist, nod, look, cock] = pose
  o.hips = { p: new THREE.Vector3(x, y + 0.02, z), q: turned(tilt, turn, lean) }
  const half = turned(bend / 2, twist / 2, side / 2)
  hang('spine', 'hips', o.hips.q.clone().multiply(half)); hang('chest', 'spine', o.spine.q.clone().multiply(half))
  hang('neck', 'chest', o.chest.q.clone().multiply(turned(nod * 0.45, look * 0.4, cock * 0.4))); hang('head', 'neck', o.chest.q.clone().multiply(turned(nod, look, cock)))
  const C = o.chest.q, mid = vec([0, 1.435, -0.005]).sub(vec(REST.chest)).applyQuaternion(C).add(o.chest.p)
  for (const [s, L] of [[1, 'L'], [-1, 'R']] as const) {
    // Leg
    const f = s > 0 ? P.footL : P.footR, [out, heel, knee] = pose.slice(f + 3)
    hang(`thigh${L}`, 'hips', o.hips.q)
    const hip = o[`thigh${L}`].p, ankle = vec(pose, f)
    const ahead = new THREE.Vector3(0, 0.55, 1).applyAxisAngle(Y, turn + s * (out * 0.6 + knee))
    const leg = reach(hip, ankle, THIGH, SHIN, ahead)
    o[`thigh${L}`].q = along(hip, leg.joint, leg.side)
    o[`shin${L}`] = { p: leg.joint, q: along(leg.joint, leg.end, leg.side) }
    const yaw = new THREE.Quaternion().setFromAxisAngle(Y, turn + s * out)
    o[`foot${L}`] = { p: leg.end, q: yaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, heel)) }
    // On tiptoe the toes stay flat.
    hang(`toe${L}`, `foot${L}`, yaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, Math.min(heel, 0))))
    // Arm
    const h = s > 0 ? P.handL : P.handR
    hang(`arm${L}`, 'chest', C)
    const sh = o[`arm${L}`].p, wrist = vec(pose, h).applyQuaternion(C).add(mid), d = wrist.clone().sub(sh).normalize()
    const down = new THREE.Vector3(s * 0.12, -1, -0.45).applyQuaternion(C).applyAxisAngle(d, s * pose[h + 3])
    const arm = reach(sh, wrist, ARM, FORE, down), front = arm.side.clone().negate()
    o[`arm${L}`].q = along(sh, arm.joint, front)
    const fore = along(arm.joint, arm.end, front)
    o[`fore${L}`] = { p: arm.joint, q: fore }
    o[`hand${L}`] = { p: arm.end, q: fore.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, -s * pose[h + 4])) }
  }
  // Things
  o.cap = o.shades = o.head; o.straps = o.chest; o.vee = o.handL
  hang('pack', 'chest', C)
  const palm = (h: At, down = 0.075) => new THREE.Vector3(0, -down, 0).applyQuaternion(h.q).add(h.p)
  const [a, b] = [palm(o.handL), palm(o.handR)], across = a.clone().sub(b).normalize(), centre = a.clone().add(b).multiplyScalar(0.5)
  const eyes = new THREE.Vector3(0, 0.1, 0.1).applyQuaternion(o.head.q).add(o.head.p).sub(centre).normalize()
  const up = eyes.clone().cross(across).normalize()
  o.pad = { p: centre, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, across.clone().cross(up))) }
  const hold = palm(o.handR, 0.07)
  o.bottle = { p: hold, q: turned(0, turn, 0) }
  return o
}

// ---------------------------------------------------------------- the figure
export interface Has { pack?: boolean | { at: V3; turn?: number; tilt?: number }; pad?: boolean; bottle?: boolean | V3; vee?: boolean }
export class Walker {
  readonly mesh: THREE.SkinnedMesh
  readonly bones: THREE.Bone[]
  /** Limbs as rods for the soft shadow: from, to, radius. In his own frame. */
  readonly rods = Array.from({ length: 24 }, () => new THREE.Vector4())
  private static shape?: { cutter: Cutter }
  private cutter: Cutter
  private wear: Outfit = { shirt: 'white', shorts: 'navy' }
  has: Has = {}
  pose: Pose = POSES.stand

  constructor(material: THREE.Material) {
    this.cutter = (Walker.shape ??= { cutter: cut() }).cutter
    const g = this.cutter.done(this.colour)
    this.mesh = new THREE.SkinnedMesh(g, material)
    this.bones = NAMES.map((n) => Object.assign(new THREE.Bone(), { name: n }))
    this.mesh.add(...this.bones)
    this.mesh.bind(new THREE.Skeleton(this.bones, NAMES.map((n) => new THREE.Matrix4().makeTranslation(...(REST[n].map((v) => -v) as [number, number, number])))), new THREE.Matrix4())
    // Large enough for every pose and for a backpack beside him.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.7)
    g.boundingSphere = this.mesh.boundingSphere
    this.set(this.pose)
  }
  private colour = (s: Slot) => PAINT[s === SHIRT ? this.wear.shirt : s === SHORTS ? this.wear.shorts : s === TRIM ? (this.wear.shorts === 'navy' ? 'stripe' : this.wear.shorts) : s]
  dress(o: Outfit) {
    this.wear = o
    this.cutter.dye(this.mesh.geometry, this.colour)
    return this.set(this.pose)
  }
  set(pose: Pose, has = this.has) {
    this.pose = pose; this.has = has
    const o = solve(pose)
    const show: Partial<Record<Bone, boolean>> = { cap: !!this.wear.cap, shades: !!this.wear.shades, pack: !!has.pack, straps: has.pack === true, pad: !!has.pad, bottle: !!has.bottle, vee: !!has.vee }
    if (typeof has.pack === 'object') o.pack = { p: new THREE.Vector3(...has.pack.at).add(new THREE.Vector3(0, 0.27, 0)), q: turned(has.pack.tilt ?? 0, has.pack.turn ?? 0, 0) }
    if (Array.isArray(has.bottle)) o.bottle = { p: new THREE.Vector3(...has.bottle).add(new THREE.Vector3(0, 0.1, 0)), q: new THREE.Quaternion() }
    NAMES.forEach((n, i) => {
      const b = this.bones[i]
      b.position.copy(o[n].p); b.quaternion.copy(o[n].q); b.scale.setScalar(show[n] === false ? 0 : 1)
    })
    const R = this.rods, at = (n: Bone) => o[n].p
    const rod = (i: number, a: THREE.Vector3, b: THREE.Vector3, r: number) => { R[i * 2].set(a.x, a.y, a.z, r); R[i * 2 + 1].set(b.x, b.y, b.z, r) }
    const tip = (n: Bone, d: V3) => new THREE.Vector3(...d).applyQuaternion(o[n].q).add(o[n].p)
    rod(0, at('hips'), at('spine'), 0.15); rod(1, at('spine'), tip('chest', [0, 0.1, 0]), 0.155); rod(2, tip('head', [0, 0.06, 0]), tip('head', [0, 0.13, 0]), 0.092)
    let i = 3
    for (const L of ['L', 'R'] as const) {
      rod(i++, at(`arm${L}`), at(`fore${L}`), 0.055); rod(i++, at(`fore${L}`), tip(`hand${L}`, [0, -0.1, 0]), 0.036)
      rod(i++, at(`thigh${L}`), at(`shin${L}`), 0.082); rod(i++, at(`shin${L}`), at(`foot${L}`), 0.046)
    }
    if (has.pack) rod(11, tip('pack', [0, -0.12, -0.12]), tip('pack', [0, 0.24, -0.1]), 0.15)
    else R[22].w = R[23].w = 0
    return this
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose() }
}

// ---------------------------------------------------------------- the drone, 25 cm across, its own small mesh in the same material
export class Drone {
  readonly mesh: THREE.SkinnedMesh
  private props: THREE.Bone[]
  constructor(material: THREE.Material) {
    const at: V3[] = [[0.095, 0.03, 0.085], [-0.095, 0.03, 0.085], [0.1, 0.022, -0.075], [-0.1, 0.022, -0.075]]
    const names = ['body', 'p0', 'p1', 'p2', 'p3'], c = new Cutter(names), body = 'body' as Bone
    c.loft([upright(0, 0, -0.075, 0.026, 0.015, body, 'droneDark'), upright(0, 0.002, -0.05, 0.034, 0.02, body, 'drone'), upright(0, 0.004, 0.03, 0.036, 0.022, body, 'drone'), upright(0, 0, 0.068, 0.026, 0.017, body, 'droneDark'), upright(0, -0.002, 0.078, 0.02, 0.013, body)], 6)
    c.box([0, -0.012, 0.085], [0.014, 0.012, 0.012], body, 'droneDark'); c.box([0, -0.012, 0.099], [0.007, 0.007, 0.003], body, 'lens')
    at.forEach(([x, y, z], i) => {
      const s = Math.sign(x), b = Math.sign(z)
      c.loft([{ c: [s * 0.028, 0.002, b * 0.045], u: [0, 0, 0.012], v: [0, 0.008, 0], hold: body, paint: 'drone' }, { c: [x, y - 0.02, z], u: [0, 0, 0.007], v: [0, 0.006, 0], hold: body }], 4)
      c.box([x, y - 0.018, z], [0.01, 0.016, 0.01], body, 'droneDark')
      c.box([x, y, z], [0.058, 0.0012, 0.006], names[i + 1] as Bone, 'blade')
    })
    this.mesh = new THREE.SkinnedMesh(c.done((s) => PAINT[s as Paint]), material)
    const bones = names.map(() => new THREE.Bone())
    this.mesh.add(...bones); this.props = bones.slice(1)
    at.forEach((p, i) => this.props[i].position.set(...p))
    this.mesh.bind(new THREE.Skeleton(bones, [new THREE.Matrix4(), ...at.map((p) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]))]), new THREE.Matrix4())
    this.mesh.geometry.boundingSphere = this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.25)
  }
  /** Hovers with small corrections, as they do. Call after placing `mesh`. */
  spin(time: number) {
    this.props.forEach((b, i) => (b.rotation.y = (i % 3 ? -1 : 1) * time * 47 + i))
    this.mesh.rotation.x = 0.03 * Math.sin(time * 1.1); this.mesh.rotation.z = 0.04 * Math.sin(time * 0.8 + 1)
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose() }
}
