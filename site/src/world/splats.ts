import { type PagedSplatsFetcher, SparkRenderer, SplatAccumulator, SplatFileType, SplatMesh, PagedSplats, dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { HttpError, ask, file, final, later, patient } from '../net'
import { ballCut, met } from './ball'
import { type Near, blockOf, near as nearIn } from './block'
import type { Hall } from './hall'
import { inflate } from './inflate'
import type { Terrain } from './terrain'
import { DATA_BASE, DEFAULT_METRES_PER_UNIT, DEFAULT_ROTATION, MAX_LIVE, MAX_PREVIEWS, REDUCED_MOTION, PHONE, SPLAT_BLOCKS, SPLAT_BUDGET, splatUrl } from '../config'
import type { PlaceNode, Route, SplatInfo, Vec3 } from '../journey'
import { get, set } from '../store'
import { GRADED, ballOf, coming, fogOf, gradeOf, graded, largest, roundOf, said, takes, wayOf } from './setup'
import { carried, spun, turnPatch, turned, unspun } from './shift'
import { GLSL, HOLE, PLACE_SLOTS, U, near as beside } from './shared'
import { overOf } from './inside'
import { type Room, WALL, along as inAxes, roomOf } from './room'
import { Rooms } from './rooms'
import { REACH, seen } from './seats'
import { gaps, pieceOf } from './shapes'
import { trimmed } from './shown'
import { things } from './track'
import { lerp, smooth } from './way'
import { waters } from './water/waters'
import { type Shown, disc, narrowed, rimmed, shownOf } from './wide'

/** Everything needed to stand one capture on the land, in metres. */
export interface Footing {
  scale: number
  rotation: THREE.Quaternion
  offset: THREE.Vector3
  radius: number
  eye: number
  entry: number
  /** Clearest direction to arrive from, if one was found (camera azimuth). */
  az?: number
  /** In splat space: the middle of the part that is shown, on its ground, which way is up, and the radius of that part. */
  origin: THREE.Vector3
  up: THREE.Vector3
  unitRadius: number
  color: THREE.Vector3
  /** Placed by its transform: true size and position from any distance, and joined to the land. */
  metric: boolean
}

export function footing(place: PlaceNode, info?: SplatInfo): Footing {
  const t = turned(place.transform, place.scene?.shift)
  const scale = t?.scale ?? DEFAULT_METRES_PER_UNIT
  const metric = !!t && place.transformCertain !== false
  const upright = new THREE.Quaternion(...(info?.upright ?? [0, 0, 0, 1])).normalize()
  const back = upright.clone().invert()
  const rotation = t?.rotation ? new THREE.Quaternion(...t.rotation).normalize() : new THREE.Quaternion(...DEFAULT_ROTATION).multiply(upright)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation.clone().invert())
  const piece = pieceOf(place, info)
  const unitRadius = (metric ? info?.radius ?? 60 : piece.edge) / scale
  const origin = metric
    ? new THREE.Vector3(0, info?.ground ?? 0, 0).sub(new THREE.Vector3(...(t.offset ?? [0, 0, 0]))).divideScalar(scale).applyQuaternion(rotation.clone().invert())
    : t?.offset ? new THREE.Vector3(piece.x, 0, piece.z).sub(new THREE.Vector3(...t.offset)).divideScalar(scale).applyQuaternion(rotation.clone().invert())
    : info ? new THREE.Vector3(info.center[0], info.ground, info.center[2]).applyQuaternion(back) : new THREE.Vector3()
  const offset = t?.offset ? new THREE.Vector3(...t.offset) : origin.clone().applyQuaternion(rotation).multiplyScalar(-scale)
  const eye = metric ? 6 : scale * (info ? Math.min(2, Math.max(0.5, info.ground - info.center[1])) : 1)
  const dir = info?.entry && new THREE.Vector3(...info.entry.dir).applyQuaternion(back).applyQuaternion(rotation)
  return {
    metric,
    az: dir ? Math.atan2(dir.x, dir.z) : undefined,
    scale,
    rotation,
    offset,
    radius: unitRadius * scale,
    eye,
    entry: carried(place.view, place.scene?.shift)?.distance ?? scale * (info?.entry?.dist ?? Math.min(6.5, Math.max(2.6, unitRadius * 0.95))),
    origin,
    up,
    unitRadius,
    color: new THREE.Vector3(...(info?.groundColor ?? [0.36, 0.34, 0.3])),
  }
}

/** What the scans need to know about the walk. Filled in by the rig. */
export const walk: {
  route?: Route
  /** True while scrolling along the path, where the way you have come decides how far a scan has risen. */
  on: boolean
  /** Route metres. */
  s: number
  /** 0 before a scan is entered, 1 after it has been left. */
  through: (p: PlaceNode) => number
} = { on: false, s: 0, through: () => 0 }

/** How far a scan has risen out of the land, from where the eye is alone: the same place on the walk always looks the same,
 *  whichever way you came. Its size never changes. `full`: distance from which it is looked at. */
export function risen(full: number, dist: number, aside: number) {
  return 1 - smooth(Math.log(2.4), Math.log(11), Math.log(Math.hypot(dist, 1.5 * aside) / full))
}

/** A room, or an alley the path leads through: from outside there are only its torn backs, so nothing of it is seen from there. */
export function shut(p: PlaceNode) {
  if (roomOf(p)) return true
  const { edge = 0, focus, wide } = p.stand ?? {}
  if (p.scene?.setting === 'indoor' && !wide?.core) return true
  const way = focus && !wide?.r && wayOf(p.scene)
  return !!way && way.eyes.some((e) => Math.hypot(e[0] - focus[0], e[2] - focus[2]) < edge)
}

/** The things a path looks at in turn, metres from the place, and how much room each of them has. Nothing, where it has but one, unless that stands
 *  outside of the subject of the scan (piece): of what lies there a part steps aside, and the thing itself has to stay whole. */
export function several(p: PlaceNode, piece: { x: number; z: number; edge: number }): { at: Vec3[]; room: number } | undefined {
  const looks = wayOf(p.scene)?.looks
  const l = looks && things(looks)
  if (!l || (l.length > 1 && l.length === looks.length)) return
  const at = l.map((q) => q.at)
  if (at.length === 1) {
    const off = Math.hypot(at[0][0] - piece.x, at[0][2] - piece.z)
    return off > piece.edge ? { at, room: Math.min(2, Math.max(0.4, 0.25 * off)) } : undefined
  }
  const next = Math.min(...at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[2] - b[2]))).filter((d) => d > 0.5))
  // All in one spot, only higher and lower: that is one thing.
  return Number.isFinite(next) ? { at, room: Math.min(2, Math.max(0.4, 0.25 * next)) } : undefined
}

/** How far a room is there, from how far off the eye is: it opens as the camera comes in. */
export function entered(p: PlaceNode, full: number, dist: number, x: number, z: number) {
  // A room with walls of its own may be seen from a little further off, unless it was only filmed from one side.
  // One whose front is left out on the way in (`away`) opens last of all: from further off that front is a smear.
  const r = roomOf(p), [from, to] = r && r.over !== false ? [1.5, 2.3] : r?.away ? [1.15, 1.35] : [1.18, 1.65]
  return 1 - smooth(Math.log(from), Math.log(to), Math.log(Math.hypot(dist, 1.5 * beyond(p, x, z)) / full))
}

/** Metres from a spot on the map to the nearest one that the path of a scan looks at. */
export function beyond(p: PlaceNode, x: number, z: number) {
  const way = wayOf(p.scene)
  const mid = roundOf(p.scene)?.c ?? p.stand?.focus ?? [0, 0, 0]
  const looks = way?.looks ?? [mid]
  return Math.min(...looks.map((q) => Math.hypot(p.x + q[0] - x, p.z + q[2] - z)))
}

/** How far the picture belongs to a phone scan that stands in a drone scan: 0 the drone scan is there, 1 the phone scan. The change comes
 *  while the camera is still high, because from low down a drone scan is a blur, and is over before the way along the phone scan begins.
 *  full, house: from how far each of the two is looked at. */
export function handed(full: number, house: number, dist: number, aside: number) {
  const low = Math.max(1.6 * full, 0.36 * house)
  return 1 - smooth(Math.log(low), Math.log(Math.max(1.5 * low, 0.75 * house)), Math.log(Math.hypot(dist, 1.5 * aside)))
}

/** For every cell of a metric capture's patch: height of its ground, and where the path runs across it. */
function survey(p: PlaceNode, data: Uint8Array, n: number, cell: number, wide?: { x: number; z: number; /** Goes where the distance to the path would be. */ cover: Uint8Array }) {
  const out = new Uint16Array(n * n * 4)
  const half = THREE.DataUtils.toHalfFloat
  const view = new DataView(data.buffer, data.byteOffset)
  const r = walk.route
  const reach = (n * cell) / 2 + 60
  const seg: number[] = []
  if (r)
    for (let i = r.index(Math.max(0, p.pass - 1200)); i < r.s.length - 1 && r.s[i] < p.pass + 1200; i++)
      if (Math.hypot(r.x[i] - p.x, r.z[i] - p.z) < reach * 1.5) seg.push(i)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = p.x + (wide?.x ?? 0) + (i + 0.5 - n / 2) * cell
      const z = p.z + (wide?.z ?? 0) + (j + 0.5 - n / 2) * cell
      let best = 1e9
      let side = 1
      let along = 0
      for (const k of seg) {
        const dx = r!.x[k + 1] - r!.x[k]
        const dz = r!.z[k + 1] - r!.z[k]
        const l2 = dx * dx + dz * dz || 1e-6
        const t = Math.min(1, Math.max(0, ((x - r!.x[k]) * dx + (z - r!.z[k]) * dz) / l2))
        const ex = x - r!.x[k] - dx * t
        const ez = z - r!.z[k] - dz * t
        const d = ex * ex + ez * ez
        if (d >= best) continue
        best = d
        side = Math.sign(dx * ez - dz * ex) || 1
        along = r!.s[k] + (r!.s[k + 1] - r!.s[k]) * t - p.pass
      }
      const d = Math.min(2000, Math.sqrt(best))
      // The side matters: between two cells the line runs through zero, however coarse they are.
      out.set([view.getInt16((n * n * 2 + j * n + i) * 2, true) / 100, d * side, along, wide ? wide.cover[(j * n + i) * 4 + 3] / 255 : d].map((v) => half(v)), (j * n + i) * 4)
    }
  const tex = new THREE.DataTexture(out, n, n, THREE.RGBAFormat, THREE.HalfFloatType)
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

const pixel = (type: 'byte' | 'half') => {
  const t = type === 'byte' ? new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1) : new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  t.needsUpdate = true
  return t as THREE.Texture
}

/** Numbers between 0 and 1 for a point, always the same ones. */
const HASH = `vec3 caminoHash(int i) {
    vec3 p = fract(vec3(float(i & 65535), float((i >> 8) & 65535), float((i * 7919) & 65535)) * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }`
type Names = Record<string, string>
/** What stands between the camera and the subject of a scan makes way. Takes `at`, `hgt`, `m`, `out_`, `stands`, `rnd` and `alpha`. */
const ASIDE = (i: Names) => `            if (${i.wide}.w > 0.0) {
              // What stands between the camera and the subject, and would hide it or be a blur in front of the picture, steps aside. Its
              // ground stays, and so does what is seen below the foot of the subject.
              // With several things to look at it is the one of this moment, on the same ground.
              bool turned = ${i.subject}.w > 0.0;
              vec3 mid_ = turned ? ${i.subject}.xyz - dot(${i.subject}.xyz - ${i.origin}, ${i.up}) * ${i.up} : ${i.origin};
              float R_ = turned ? ${i.subject}.w : ${i.R};
              vec3 to = -(${i.eye} - mid_);
              float tall = dot(${i.eye} - mid_, ${i.up});
              to += tall * ${i.up};
              float far_ = max(length(to), 1e-4);
              to /= far_;
              vec3 off = at - ${i.eye};
              float ahead_ = dot(off, to);
              float side = length(off - dot(off, ${i.up}) * ${i.up} - ahead_ * to);
              // Higher up a thing takes less room than at its foot: the crown of a tree beside a statue is not the statue.
              float slim = turned ? mix(1.0, 0.48, smoothstep(1.2, 2.2, hgt * m)) : 1.0;
              // Beside the subject everything goes that is nearer than it: large and close, it would be a blur at the side of the picture.
              float front = far_ - mix(1.05 * slim, 0.25, smoothstep(1.0, 1.7, side / R_) * (1.0 - ${i.wide}.y)) * R_;
              float line = max(tall, 0.0) * clamp(1.0 - ahead_ / max(front, 0.01), 0.0, 1.0) * 0.55;
              float before = 1.0 - smoothstep(front - 0.12 * far_, front + 0.55 * R_ * slim, ahead_);
              float hides = smoothstep(0.0, 0.3, hgt * m - line * m);
              // Whoever stands in the scan sees it all, but for a way to the subject.
              float cone = 0.8 * R_ * clamp(ahead_ / far_, 0.0, 1.0) + 0.3 / m;
              hides *= mix(1.0, 1.0 - smoothstep(cone, 1.5 * cone, side), ${i.wide}.y);
              float close_ = 1.0 - smoothstep(mix(0.72, 0.22, ${i.wide}.y), mix(0.96, 0.42, ${i.wide}.y), length(off) / (turned ? max(far_ - 0.4 * R_, 0.3 * far_) : far_));
              float gone = max(before * hides, close_);
              if (${i.whole}.w > 0.0) {
                vec3 from_ = at - ${i.whole}.xyz;
                gone *= smoothstep(0.9, 1.0, length(from_ - dot(from_, ${i.up}) * ${i.up}) * m / ${i.whole}.w);
              }
              float clear_ = out_;
              if (turned) {
                vec3 from_ = at - mid_;
                // The subject of the scan stays whole as well, also where a thing looked at is only a part of it.
                clear_ = min(out_, smoothstep(0.7, 1.1, length(from_ - dot(from_, ${i.up}) * ${i.up}) / (R_ * slim)));
                for (int k = 0; k < 4; k++) if (${i.kept}[k].w > 0.0) {
                  from_ = at - ${i.kept}[k].xyz;
                  clear_ = min(clear_, smoothstep(0.7, 1.1, length(from_ - dot(from_, ${i.up}) * ${i.up}) / (${i.kept}[k].w * slim)));
                }
              }
              gone = max(gone, 1.0 - smoothstep(0.7, 1.5, length(off) * m)) * stands * clear_ * ${i.wide}.w;
              alpha *= 1.0 - smoothstep(rnd.z * 0.8, rnd.z * 0.8 + 0.2, gone);
              // Chosen for this scan: metres before the eye that stay free of anything that stands, its subject included.
              if (${i.nearCut} > 0.0) alpha *= mix(1.0, smoothstep(${i.nearCut} * 0.75, ${i.nearCut} * 1.2, length(off)), stands * (1.0 - ${i.wide}.y));
            }`
/** Dan himself, as far as he is somewhere else now. */
const SITTER = (i: Names) => `          if (${i.sitter}.w > 0.0 && ${i.present} < 1.0) {
            vec3 off = (at - ${i.sitter}.xyz) * ${i.seat}.x;
            float up_ = dot(off, ${i.up});
            float him = (1.0 - smoothstep(${i.sitter}.w * 0.85, ${i.sitter}.w, length(off - up_ * ${i.up}))) * smoothstep(-0.72, -0.62, up_) * (1.0 - smoothstep(0.85, 0.95, up_));
            alpha *= 1.0 - him * (1.0 - ${i.present});
          }`

/** A scan surfaces from the land like a memory. Its points first lie on the ground in the colour of the
 *  ground; then a wave runs outwards from the path, and behind it they rise to where they belong and
 *  take on the colours of the photograph. Everything follows from `t`, so it runs backwards just as well. */
function emergence(f: Footing, patch?: { size: number; /** The surroundings of a phone scan: the middle of its patch. */ at?: number[] }, room?: Room) {
  /** Ground colour and cover of a metric capture; its points end where the cover does. */
  const mask = dyno.dynoSampler2D(pixel('byte'))
  const field = dyno.dynoSampler2D(pixel('half'))
  /** Rows turn splat space into metres east and south of the place, as a 0..1 position in the mask. */
  const back = f.rotation.clone().invert()
  let size = patch?.size ?? 1
  const [mx, mz] = patch?.at ?? [0, 0]
  const uAxis = dyno.dynoVec3(new THREE.Vector3(1, 0, 0).applyQuaternion(back).multiplyScalar(f.scale / size))
  const vAxis = dyno.dynoVec3(new THREE.Vector3(0, 0, 1).applyQuaternion(back).multiplyScalar(f.scale / size))
  const uv0 = dyno.dynoVec3(new THREE.Vector3((f.offset.x - mx) / size + 0.5, (f.offset.z - mz) / size + 0.5, patch && !patch.at ? 1 : 0))
  /** The path as a straight line through a small capture: metres beside it, and along it. */
  const across = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 1e3))
  const along = dyno.dynoVec4(new THREE.Vector4())
  /** x: how far the light has come, y: its strength, z: its width in metres, w: direction the wave leans to. */
  const flow = dyno.dynoVec4(new THREE.Vector4(0, 0, 1, 1))
  const glow = dyno.dynoVec3(new THREE.Vector3(1, 0.62, 0.28))
  /** x: metres per unit, y: height of the origin, z: depth of the hollow the land makes for the scan. */
  const seat = dyno.dynoVec3(new THREE.Vector3(f.scale, f.offset.y, 0))
  const land = dyno.dynoVec3(f.color.clone())
  const tint = dyno.dynoVec3(new THREE.Vector3(1, 1, 1))
  const slope = dyno.dynoVec3(new THREE.Vector3())
  const lean = dyno.dynoFloat(0)
  const t = dyno.dynoFloat(0)
  const crop = dyno.dynoFloat(1)
  /** 1: the light of the land lies on the photograph, 0: its own. */
  const dusk = dyno.dynoFloat(1)
  const nearCut = dyno.dynoFloat(0)
  /** Above this height nothing is shown: what the phone saw past its subject. */
  const top = dyno.dynoFloat(1e6)
  const floor = dyno.dynoFloat(-1e6)
  /** From this height on pale points are sky that sticks to the subject. */
  const sift = dyno.dynoFloat(1e6)
  const move = dyno.dynoFloat(REDUCED_MOTION ? 0 : 1)
  /** How misty it was, and the colour of that mist. */
  const mist = dyno.dynoFloat(0)
  const veil = dyno.dynoVec3(new THREE.Vector3())
  const eye = dyno.dynoVec3(new THREE.Vector3(0, 0, 1e6))
  const origin = dyno.dynoVec3(f.origin.clone())
  const up = dyno.dynoVec3(f.up.clone())
  const radius = dyno.dynoFloat(f.unitRadius)
  /** What was chosen for this place, see setup.ts. bulk: sizes between which large points fade out, wash: how much grey haze goes. */
  const look = dyno.dynoVec4(new THREE.Vector4(1, 0, 1, 1))
  /** 1: towards its rim the photograph turns into the paint of the land. */
  const melt = dyno.dynoFloat(0)
  /** Dan himself, where the drone saw him sit: middle in splat space and size in metres, and how much of him shows. */
  const sitter = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 0))
  const present = dyno.dynoFloat(1)
  const bulk = dyno.dynoVec2(new THREE.Vector2(1.6, 3.6))
  const wash = dyno.dynoFloat(0)
  /** A phone scan shown wider than its subject, see wide.ts. x: 1 if so, y: how far it has opened for whoever looks closer, z: metres
   *  above its ground up to which it is shown, w: how far things step out of the way of the camera now. */
  const wide = dyno.dynoVec4(new THREE.Vector4(0, 0, 1e6, 0))
  /** Somebody who sits there, or another thing that is seen whole or not at all: middle in splat space, and metres around it that never step out
   *  of the way of the camera. */
  const whole = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 0))
  /** Where the path looks at several things: the one looked at now in splat space, and how much room it has. Its room is 0: the scan is all about
   *  its own middle. kept: those things, at most four, as columns. None of them steps out of the way of another. */
  const subject = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 0))
  const kept = dyno.dynoMat4(new THREE.Matrix4().multiplyScalar(0))
  /** Its surroundings in the light of its subject, and the sizes in metres between which their points are blurs. z: how strictly sky is looked for. */
  const tone = dyno.dynoVec3(new THREE.Vector3(1, 1, 1))
  const blur = dyno.dynoVec3(new THREE.Vector3(0.6, 1.4, 1))
  /** Share of its radius to which it is shown while its surroundings come. */
  const grow = dyno.dynoFloat(1e4)
  /** A drone scan beside a phone scan that is visited leaves a gap for it: its middle in splat space, and metres. */
  const gap = dyno.dynoVec4(new THREE.Vector4(0, 0, 0, 0))
  const walls = room && inRoom(room, { t, dusk, eye, origin, up, radius, tint, nearCut, seat, look, sitter, present, wide, whole, subject, kept })
  const modifier = walls?.modifier ?? dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, t: 'float', crop: 'float', dusk: 'float', move: 'float', eye: 'vec3', origin: 'vec3', up: 'vec3', R: 'float', tint: 'vec3', slope: 'vec3', lean: 'float', nearCut: 'float', top: 'float', floor_: 'float', sift: 'float', mist: 'float', veil: 'vec3', mask: 'sampler2D', field: 'sampler2D', uAxis: 'vec3', vAxis: 'vec3', uv0: 'vec3', across: 'vec4', along: 'vec4', flow: 'vec4', glow: 'vec3', seat: 'vec3', land: 'vec3', look: 'vec4', bulk: 'vec2', wash: 'float', melt: 'float', sitter: 'vec4', present: 'float', wide: 'vec4', whole: 'vec4', subject: 'vec4', kept: 'mat4', tone: 'vec3', blur: 'vec3', grow: 'float', gap: 'vec4' },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [
        GRADED,
        HASH,
      ],
      statements: ({ inputs: i, outputs: o }) =>
        dyno.unindentLines(`
          ${o.gsplat} = ${i.gsplat};
          vec3 rnd = caminoHash(${i.gsplat}.index);
          vec3 at = ${i.gsplat}.center;
          vec3 rel = at - ${i.origin};
          float hgt = dot(rel, ${i.up});
          vec3 lat = rel - hgt * ${i.up};
          float rr = length(lat) / ${i.R};
          float metres = ${i.R} * ${i.seat}.x;
          bool metric = ${i.uv0}.z > 0.5, broad = ${i.wide}.x > 0.5;
          vec3 c = ${i.gsplat}.rgba.rgb;
          if (broad) {
            float there = smoothstep(0.9, 1.8, rr);
            c *= mix(vec3(1.0), ${i.tone}, there);
            // In deep shade leaves come out bluer than they are green. As far as the whole of it was too blue, that goes.
            float over = max(c.b - 0.80 * c.g, 0.0) * there * clamp((${i.tone}.r / ${i.tone}.b - 1.0) * 7.0, 0.0, 1.0);
            c += vec3(0.30, 0.10, -0.85) * over;
          }
          c = graded(c, ${i.look});
          float lum = dot(c, vec3(0.3, 0.55, 0.15));

          // Where this point would lie on the ground, how far it stands above it, and how near the path it is.
          vec2 uv = vec2(0.0);
          float cover = 1.0, above, beside, ahead;
          vec3 ground = ${i.land} * (0.74 + 0.52 * lum);
          if (metric || broad) {
            uv = vec2(dot(at, ${i.uAxis}), dot(at, ${i.vAxis})) + ${i.uv0}.xy;
            vec4 own = texture(${i.mask}, clamp(uv, 0.0, 1.0));
            vec4 path = texture(${i.field}, clamp(uv, 0.0, 1.0));
            cover = own.a;
            ground = graded(own.rgb, ${i.look}) * ${i.tint} * (0.88 + 0.24 * lum);
            above = dot(at, ${i.up}) - (path.x + 0.15 - ${i.seat}.y) / ${i.seat}.x;
            beside = max(abs(path.y), path.w - 3.0);
            ahead = path.z;
            if (broad) {
              // Here the last number of the field is the cover for whoever looks closer.
              cover = min(mix(own.a, path.w, ${i.wide}.y), 1.0 - smoothstep(0.72, 1.02, rr / ${i.grow}));
              above = dot(at, ${i.up}) - (path.x + 0.04 - ${i.seat}.y) / ${i.seat}.x;
              beside = abs(path.y);
            }
          } else {
            above = hgt;
            beside = abs(dot(at, ${i.across}.xyz) + ${i.across}.w);
            ahead = dot(at, ${i.along}.xyz) + ${i.along}.w;
          }

          float wave = clamp((0.78 * beside + 0.22 * (ahead * ${i.flow}.w + metres)) / metres * 0.66, 0.0, 1.0);
          float start = 0.42 * wave + 0.10 * rnd.x;
          float seen = smoothstep(start, start + 0.14, ${i.t});
          float a = smoothstep(start + 0.08, start + 0.48, ${i.t});
          // What stands tall follows a little behind the ground it stands on.
          float k = mix(a, a * a, clamp(above / ${i.R}, 0.0, 1.0));
          a = mix(1.0, a, ${i.move});
          k = mix(1.0, k, ${i.move});

          // Small captures lean with the hillside they stand on.
          float hill = metric || broad ? 0.0 : dot(rel, ${i.slope}) * mix(1.0, ${i.lean}, k);
          ${o.gsplat}.center = at + (hill - above * (1.0 - k)) * ${i.up};
          // Long blurred points at the trimmed edge would stick out of a small scene like blades.
          float cap = metric ? mix(0.010, 0.07, smoothstep(0.55, 0.98, cover)) : mix(0.09, 0.022, smoothstep(0.45, 1.0, rr));
          vec3 full = min(${i.gsplat}.scales, vec3(cap * ${i.R}));
          if (broad) full = min(${i.gsplat}.scales, vec3(mix(0.09 * ${i.R}, mix(0.16, 0.6, smoothstep(0.3, 0.9, cover)) / ${i.seat}.x, smoothstep(0.7, 1.2, rr))));
          ${o.gsplat}.scales = mix(min(full, vec3(0.025 * ${i.R})) * 0.8, full, k);

          vec3 evening = mix(vec3(lum), c, 0.92) * ${i.tint};
          c = mix(c, evening, ${i.dusk});
          c = mix(ground, c, smoothstep(0.20, 0.95, a));
          // The crest of the wave carries a little of the light of the path.
          c += ${i.glow} * 0.16 * pow(4.0 * a * (1.0 - a), 2.0) * ${i.dusk};
          // And the path itself runs on over the ground of the scan.
          float low = metric ? 1.0 - smoothstep(0.8, 3.0, abs(above) * k * ${i.seat}.x) : 1.0 - smoothstep(0.05, 0.14, abs(hgt) * k / ${i.R});
          if (broad) low = 1.0 - smoothstep(0.2, 0.7, abs(above) * k * ${i.seat}.x);
          float w = beside / ${i.flow}.z;
          float lit = (exp(-w * w) * 0.8 + exp(-w * 0.55) * 0.2) * low;
          lit *= mix(0.35, 1.0, smoothstep(${i.flow}.x + 0.12 * metres, ${i.flow}.x - 0.12 * metres, ahead));
          lit *= ${i.flow}.y;
          c = c * mix(vec3(1.0), vec3(1.12, 0.92, 0.70), lit) + ${i.glow} * lit * 0.42;
          ${o.gsplat}.rgba.rgb = c;

          float alpha = ${i.gsplat}.rgba.a * mix(${i.t}, seen, ${i.move});
          // A small capture is a piece of ground with what stands on it. It ends in clumps and then in single dabs.
          float q = max(length(lat), hgt * 0.45) / (${i.R} * ${i.crop});
          if (!broad) alpha *= 1.0 - smoothstep(0.80, 0.98, q + (rnd.y - 0.5) * 0.42);
          // What stands between the eye and the subject stays out of the way.
          if (${i.nearCut} > 0.0 && !broad) alpha *= smoothstep(${i.nearCut} * 0.75, ${i.nearCut} * 1.2, distance(${o.gsplat}.center, ${i.eye}));
          if (broad) {
            // One piece of ground with all that stands on it. Everything here is in metres.
            float m = ${i.seat}.x, up_m = above * m, big = max(${i.gsplat}.scales.x, max(${i.gsplat}.scales.y, ${i.gsplat}.scales.z)) * m;
            float out_ = smoothstep(0.9, 1.4, rr), stands = smoothstep(0.12, 0.5, up_m);
            float hue = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
            // It breaks up at its rim in clumps, then in single dabs, over land of the same colour. Its ground dips under that land.
            float ragged = cover + (rnd.x - 0.5) * 0.44;
            alpha *= smoothstep(0.36, 0.60, ragged);
            float outer = 1.0 - smoothstep(0.45, 0.95, cover);
            ${o.gsplat}.rgba.rgb = mix(${o.gsplat}.rgba.rgb, ground, outer * mix(0.85, 0.25, stands));
            ${o.gsplat}.center -= ${i.up} * outer * (1.0 - stands) * 0.10 / m;
            // Neither the sky nor what lies under the floor; and no blurs, which are what the phone hardly saw.
            float roof = mix(${i.wide}.z, ${i.top}, smoothstep(1.0, 1.5, rr));
            alpha *= (1.0 - smoothstep(0.86 * roof, roof, up_m + (rnd.y - 0.5) * 0.1 * roof)) * mix(1.0, smoothstep(-0.7, -0.3, up_m), out_) * max(smoothstep(${i.floor_} - 0.06, ${i.floor_} + 0.03, hgt * m), out_ * ${i.wide}.y);
            alpha *= 1.0 - out_ * smoothstep(${i.blur}.x, ${i.blur}.y, big);
            float pale = smoothstep(0.55, 0.75, lum) * (1.0 - smoothstep(0.10, 0.24, hue));
            // White walls are pale too, but firm: sky is large and high up, or hangs at the rim.
            alpha *= 1.0 - ${i.blur}.z * out_ * pale * smoothstep(2.0, 5.0, up_m) * max(smoothstep(0.35, 0.8, big), smoothstep(0.35, 0.85, outer));
${ASIDE(i)}
          } else if (!metric) {
            alpha *= smoothstep(-0.16, -0.05, hgt / ${i.R}) * (1.0 - smoothstep(0.88 * ${i.top}, ${i.top}, hgt * ${i.seat}.x)) * smoothstep(${i.floor_} - 0.06, ${i.floor_} + 0.03, hgt * ${i.seat}.x);
            // Towards the rim its ground turns into the paint of the land and its dabs grow to the size of those there. What
            // is pale up there is sky and distance that the phone saw past its subject.
            float outer = smoothstep(0.50, 0.92, q), flat_ = 1.0 - smoothstep(0.03, 0.16, hgt / ${i.R});
            float pale = smoothstep(0.42, 0.66, lum) * (1.0 - smoothstep(0.12, 0.26, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b))));
            ${o.gsplat}.rgba.rgb = mix(${o.gsplat}.rgba.rgb, ground, outer * mix(0.45, 0.94, flat_));
            ${o.gsplat}.scales = mix(${o.gsplat}.scales, clamp(${o.gsplat}.scales, vec3(0.006 * ${i.R}), vec3(0.03 * ${i.R})), outer);
            alpha *= 1.0 - outer * (1.0 - flat_) * mix(0.35, 0.95, pale);
            // On a slope or a step the ground dips under the land instead of ending in the air.
            ${o.gsplat}.center -= ${i.up} * flat_ * smoothstep(0.62, 1.0, q) * 0.05 * ${i.R};
          }
          if (metric) {
            // The edge breaks up in clumps, then single points, over ground of the same colour.
            float big = max(${i.gsplat}.scales.x, max(${i.gsplat}.scales.y, ${i.gsplat}.scales.z));
            // Points that can never pass this are not in the light files: drawable() in shown.ts repeats this sum.
            // In mist, large blurred points there are roofs and roads that were hardly seen at all.
            float ragged = cover + (rnd.x - 0.5) * 0.40 - mix(0.35, 0.55, ${i.mist}) * smoothstep(0.3, mix(1.6, 1.0, ${i.mist}), big);
            alpha *= smoothstep(0.50, 0.70, ragged) * (1.0 - smoothstep(${i.bulk}.x, ${i.bulk}.y, big));
            if (${i.gap}.w > 0.0) {
              vec3 off = at - ${i.gap}.xyz;
              // Large points reach far beyond their middle.
              alpha *= smoothstep(0.85, 1.1, (length(off - dot(off, ${i.up}) * ${i.up}) - 3.0 * big) * ${i.seat}.x / ${i.gap}.w + (rnd.y - 0.5) * 0.3);
            }
            // Pale grey puffs above the ground near the rim are sky and mist that the drone saw past the last
            // houses. They are large or thin points; walls are made of small, solid ones.
            vec3 raw = ${i.gsplat}.rgba.rgb;
            float lum0 = dot(raw, vec3(0.3, 0.55, 0.15));
            float grey = 1.0 - smoothstep(0.12, 0.26, max(raw.r, max(raw.g, raw.b)) - min(raw.r, min(raw.g, raw.b)));
            float airy = max(smoothstep(0.35, 0.9, big), 1.0 - smoothstep(0.35, 0.85, ${i.gsplat}.rgba.a));
            float rim = max(1.0 - smoothstep(0.80, 1.0, cover), smoothstep(0.42, 0.62, rr));
            alpha *= 1.0 - smoothstep(mix(0.30, 0.16, ${i.mist}), mix(0.46, 0.30, ${i.mist}), lum0) * grey * airy * rim * smoothstep(3.0, 7.0, above * ${i.seat}.x);
            // Pieces of sky hang in the air, seen from above over beach and land: blue ones, and higher up pale ones too. Nothing
            // that stands is made of such large points there (counted in 13 scans). Fog that was really there stays.
            float air = above * ${i.seat}.x, high = smoothstep(18.0, 28.0, air), blue = raw.b - raw.r;
            float sky_ = smoothstep(0.10, 0.17, blue) * smoothstep(-0.01, 0.04, raw.b - raw.g) * smoothstep(0.40, 0.52, lum0 + 0.7 * max(0.0, blue - 0.17)) * smoothstep(0.45 - 0.25 * high, 1.0 - 0.45 * high, big) * smoothstep(5.0, 10.0, air);
            alpha *= 1.0 - max(sky_, high * (1.0 - ${i.mist}) * smoothstep(0.55, 0.68, lum0) * smoothstep(-0.06, 0.0, raw.b - raw.g) * smoothstep(1.0, 1.8, big));
            // Lower down only strong blue, and only where the ground of the scan thins out: beside the cells that ground.mjs left out for it.
            alpha *= 1.0 - smoothstep(0.16, 0.26, blue) * smoothstep(0.03, 0.08, raw.b - raw.g) * smoothstep(0.2, 0.45, big) * smoothstep(0.8, 1.8, air) * (1.0 - smoothstep(0.93, 1.0, cover));
            // The same haze anywhere in the scan, as far as asked for. Small and solid points stay.
            if (${i.wash} > 0.0) alpha *= 1.0 - ${i.wash} * grey * smoothstep(0.35, 0.7, big) * (1.0 - smoothstep(0.35, 0.5, ${i.gsplat}.rgba.a)) * smoothstep(0.12, 0.2, lum0) * smoothstep(3.0, 7.0, above * ${i.seat}.x);
            // Where it was misty, the rim fades into that mist.
            ${o.gsplat}.rgba.rgb = mix(c, ${i.veil}, ${i.mist} * 0.55 * max(1.0 - smoothstep(0.62, 1.0, cover), smoothstep(0.75, 1.05, rr)));
            if (${i.melt} > 0.0) {
              // First its colour, then the size of its dabs; what is pale and grey there goes altogether.
              float outer = ${i.melt} * max(1.0 - smoothstep(0.60, 0.99, cover), smoothstep(0.62, 0.98, rr));
              float pale = smoothstep(0.42, 0.66, lum0) * grey;
              vec3 paint = mix(ground, ${i.land}, 0.45) * (0.62 + 0.75 * clamp(lum, 0.0, 0.75));
              ${o.gsplat}.rgba.rgb = mix(${o.gsplat}.rgba.rgb, paint, outer * mix(0.55, 0.92, pale));
              ${o.gsplat}.scales = mix(${o.gsplat}.scales, clamp(${o.gsplat}.scales, vec3(0.08), vec3(0.7)), outer);
              alpha *= 1.0 - 0.85 * outer * pale;
            }
          }
          if (${i.sift} < 1e5) {
            // Sky that was taken for a part of the subject: pale without any colour, where the subject itself is dark.
            vec3 raw = ${i.gsplat}.rgba.rgb;
            float pale = smoothstep(0.30, 0.42, dot(raw, vec3(0.3, 0.55, 0.15))) * (1.0 - smoothstep(0.16, 0.28, max(raw.r, max(raw.g, raw.b)) - min(raw.r, min(raw.g, raw.b))));
            alpha *= 1.0 - pale * smoothstep(${i.sift} - 0.1, ${i.sift} + 0.1, hgt * ${i.seat}.x) * (1.0 - smoothstep(1.0, 1.5, rr));
          }
${SITTER(i)}
          // Points right in front of the eye would be a blur across the whole view.
          alpha *= smoothstep(0.25, 1.0, distance(${o.gsplat}.center, ${i.eye}) * ${i.uv0}.z * -0.75 + distance(${o.gsplat}.center, ${i.eye}));
          ${o.gsplat}.rgba.a = alpha;
        `),
    })
    return { gsplat: d.apply({ gsplat, t, crop, dusk, move, eye, origin, up, R: radius, tint, slope, lean, nearCut, top, floor_: floor, sift, mist, veil, mask, field, uAxis, vAxis, uv0, across, along, flow, glow, seat, land, look, bulk, wash, melt, sitter, present, wide, whole, subject, kept, tone, blur, grow, gap }).gsplat }
  })
  /** The scan was turned or made larger by hand, or another part of it is shown. laid: its ground too, which follows a little later. */
  const stand = (f: Footing, laid: boolean, now = patch) => {
    origin.value.copy(f.origin)
    up.value.copy(f.up)
    radius.value = f.unitRadius
    seat.value.set(f.scale, f.offset.y, seat.value.z)
    if (!laid) return
    size = now?.size ?? 1
    const [mx, mz] = now?.at ?? [0, 0]
    const back = f.rotation.clone().invert()
    uAxis.value.set(1, 0, 0).applyQuaternion(back).multiplyScalar(f.scale / size)
    vAxis.value.set(0, 0, 1).applyQuaternion(back).multiplyScalar(f.scale / size)
    uv0.value.set((f.offset.x - mx) / size + 0.5, (f.offset.z - mz) / size + 0.5, uv0.value.z)
  }
  return { stand, modifier, mask, field, across, along, flow, glow, seat, land, tint, slope, lean, nearCut, top, floor, sift, mist, veil, t, crop, dusk, eye, look, bulk, wash, melt, sitter, present, move, wide, whole, subject, kept, tone, blur, grow, gap, frame: walls?.frame, cut: walls?.cut, grown: walls?.grown, bound: walls?.bound }
}

type Num<K extends 'dynoFloat' | 'dynoVec3' | 'dynoVec4' | 'dynoMat4'> = ReturnType<(typeof dyno)[K]>
/** The points of a scan that stands in its room, see room.ts: all that lies between its walls, as it was filmed. No wave and no paint of the land, it fades in.
 *  From outside, the walls and the ceiling that turn their torn backs to the eye are left out, so that one looks past them. */
function inRoom(r: Room, q: Record<'t' | 'dusk' | 'radius' | 'nearCut' | 'present', Num<'dynoFloat'>> & Record<'eye' | 'origin' | 'up' | 'tint' | 'seat', Num<'dynoVec3'>> & Record<'look' | 'sitter' | 'wide' | 'whole' | 'subject', Num<'dynoVec4'>> & { kept: Num<'dynoMat4'> }) {
  /** From splat space to metres along its walls, as it was measured. */
  const frame = dyno.dynoMat4(new THREE.Matrix4())
  // Eight corners, two in a column. Where there are fewer the first one comes again. The room lies to the left of every wall.
  const at = r.outline.reduce((s, [a, b], i) => { const [c, d] = r.outline[(i + 1) % r.outline.length]; return s + a * d - c * b }, 0) > 0 ? r.outline : [...r.outline].reverse()
  const eight = Array.from({ length: 8 }, (_, i) => at[i] ?? at[0])
  const [ringA, ringB] = [eight.slice(0, 4), eight.slice(4)].map((c) => dyno.dynoMat4(new THREE.Matrix4().fromArray([...c.flat(), ...Array(8).fill(0)])))
  const wall = r.wall ?? WALL
  /** Nothing above this height is shown while one looks in from above. */
  const cut = dyno.dynoFloat(1e3)
  /** What is shown while one looks in from above, see Room.heart, and metres round it that have come. */
  const heart = dyno.dynoVec4(new THREE.Vector4(...(r.heart ?? [0, 0, 0, 0])))
  const grown = dyno.dynoFloat(1e3)
  /** "Show only up to" chosen by hand for a room of a building: its middle along the walls, and metres. 0: all of it. */
  const bound = dyno.dynoVec3(new THREE.Vector3())
  /** Floor, ceiling, how far behind the walls it goes on, and the size from which on a point is a blur. */
  const size = dyno.dynoVec4(new THREE.Vector4(r.floor, r.top, wall, r.blur))
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, t: 'float', dusk: 'float', eye: 'vec3', origin: 'vec3', up: 'vec3', R: 'float', tint: 'vec3', nearCut: 'float', seat: 'vec3', look: 'vec4', sitter: 'vec4', present: 'float', wide: 'vec4', whole: 'vec4', subject: 'vec4', kept: 'mat4', frame: 'mat4', ringA: 'mat4', ringB: 'mat4', size: 'vec4', cut: 'float', heart: 'vec4', grown: 'float', bound: 'vec3' },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [GRADED, HASH],
      statements: ({ inputs: i, outputs: o }) =>
        dyno.unindentLines(`
          ${o.gsplat} = ${i.gsplat};
          vec3 rnd = caminoHash(${i.gsplat}.index);
          vec3 at = ${i.gsplat}.center;
          vec3 spot = (${i.frame} * vec4(at, 1.0)).xyz, from = (${i.frame} * vec4(${i.eye}, 1.0)).xyz;
          float m = ${i.seat}.x, big = max(${i.gsplat}.scales.x, max(${i.gsplat}.scales.y, ${i.gsplat}.scales.z)) * m;
          float least = 1e9, back = 0.0;
          bool within = false;
          for (int k = 0; k < 8; k++) {
            int n = (k + 1) & 7;
            vec4 A = k < 4 ? ${i.ringA}[k >> 1] : ${i.ringB}[(k - 4) >> 1], B = n < 4 ? ${i.ringA}[n >> 1] : ${i.ringB}[(n - 4) >> 1];
            vec2 a = (k & 1) == 0 ? A.xy : A.zw, b = (n & 1) == 0 ? B.xy : B.zw, e = b - a, w = spot.xz - a;
            if (dot(e, e) < 1e-6) continue;
            vec2 off = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
            float d = length(off);
            least = min(least, d);
            if ((a.y > spot.z) != (b.y > spot.z) && spot.x < e.x * w.y / e.y + a.x) within = !within;
            // How far the eye is behind this wall.
            float behind = dot(from.xz - a, vec2(e.y, -e.x)) / length(e);
            back = max(back, smoothstep(0.0, 0.5, behind) * (1.0 - smoothstep(0.45, 0.8, d)));
          }
          float over = within ? -least : least;
          // So is the ceiling, already when the eye comes close to it: a smear from there, but only right over the eye. Further off hats and tall things reach
          // as high. The drawn one stays until the eye is through. Seen from above, window niches and all else behind the walls are shreds.
          float high = from.y - ${i.size}.y;
          back = max(back, max(max(smoothstep(-0.8, -0.3, high) * (1.0 - smoothstep(1.5, 2.0, length(spot.xz - from.xz))) * smoothstep(${i.size}.y - 0.8, ${i.size}.y - 0.45, spot.y), smoothstep(-0.1, 0.5, high) * smoothstep(${i.size}.y - 0.4, ${i.size}.y - 0.15, spot.y)), smoothstep(-0.2, 0.6, high) * smoothstep(-0.05, 0.15, over)));

          vec3 c = graded(${i.gsplat}.rgba.rgb, ${i.look});
          c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.92) * ${i.tint}, ${i.dusk});
          ${o.gsplat}.rgba.rgb = c;
          float alpha = ${i.gsplat}.rgba.a * ${i.t} * (1.0 - smoothstep(0.75 * ${i.size}.z, ${i.size}.z, over)) * (1.0 - back);
          alpha *= smoothstep(${i.size}.x - 0.5, ${i.size}.x - 0.25, spot.y) * (1.0 - smoothstep(${i.size}.y + 0.6 * ${i.size}.z, ${i.size}.y + ${i.size}.z, spot.y));
          alpha *= 1.0 - smoothstep(${i.cut} - 0.15, ${i.cut} + 0.05, spot.y + 0.5 * big);
          if (${i.grown} < 100.0) alpha *= 1.0 - smoothstep(-0.4, 0.4, length(max(max(${i.heart}.xy - spot.xz, spot.xz - ${i.heart}.zw), 0.0)) + big + (rnd.x - 0.5) * 0.4 - ${i.grown});
          if (${i.bound}.z > 0.0) alpha *= 1.0 - smoothstep(0.85, 1.0, length(spot.xz - ${i.bound}.xy) / ${i.bound}.z);
          // Points this large were hardly seen: they are a fog in the room.
          alpha *= 1.0 - smoothstep(0.7 * ${i.size}.w, ${i.size}.w, big);

          vec3 rel = at - ${i.origin};
          float hgt = dot(rel, ${i.up}), rr = length(rel - hgt * ${i.up}) / ${i.R};
          float out_ = smoothstep(0.9, 1.4, rr), stands = smoothstep(0.12, 0.5, hgt * m);
          // Metres before the eye that stay free of what stands there. The floor stays, or a drawn one with nothing on it would fill the picture; but not the
          // feet of benches on it, nor their shadows: those are dark, or higher, or long blurs.
          if (${i.nearCut} > 0.0) {
            float lies = (1.0 - smoothstep(0.04, 0.14, spot.y - ${i.size}.x)) * smoothstep(0.24, 0.34, dot(${i.gsplat}.rgba.rgb, vec3(0.3, 0.55, 0.15))) * (1.0 - smoothstep(0.35, 0.8, big));
            alpha *= mix(smoothstep(${i.nearCut} * 0.75, ${i.nearCut} * 1.2, distance(at, ${i.eye})), 1.0, lies);
          }
${ASIDE(i)}
${SITTER(i)}
          // Points right in front of the eye would be a blur across the whole view.
          alpha *= smoothstep(0.25, 1.0, distance(at, ${i.eye}));
          ${o.gsplat}.rgba.a = alpha;
        `),
    })
    return { gsplat: d.apply({ gsplat, t: q.t, dusk: q.dusk, eye: q.eye, origin: q.origin, up: q.up, R: q.radius, tint: q.tint, nearCut: q.nearCut, seat: q.seat, look: q.look, sitter: q.sitter, present: q.present, wide: q.wide, whole: q.whole, subject: q.subject, kept: q.kept, frame, ringA, ringB, size, cut, heart, grown, bound }).gsplat }
  })
  return { modifier, frame, cut, grown, bound }
}

const WHITE = new THREE.Vector3(1, 1, 1)
const CUP = new THREE.Vector4()
const GREY = new THREE.Vector3(0.3, 0.55, 0.15)
/** Colour of the land around a scan, lit and toned as terrain.ts paints it. `bare`: the paint of its type of ground. */
function landColour(out: THREE.Vector3, bare: readonly number[], own: THREE.Vector3, tint: THREE.Vector3) {
  const up = U.uSun.value.y
  const sun = Math.max(up, 0) * smooth(-0.02, 0.05, up)
  const [light, fill] = [U.uAir.value[7], U.uAir.value[8]]
  const [gl, gf] = [light.dot(GREY), fill.dot(GREY)]
  const look = U.uLook.value
  const dry = smooth(-0.02, 0.05, bare[0] - bare[1])
  const pale = smooth(0.18, 0.31, bare[0] * 0.3 + bare[1] * 0.55 + bare[2] * 0.15)
  ;(['x', 'y', 'z'] as const).forEach((k, i) => {
    const tone = look[0][k] + (look[1][k] - look[0][k]) * pale
    out[k] = bare[i] * (tone + (look[2][k] - tone) * dry) * 0.96 * (gf + (fill[k] - gf) * 0.45 + sun * 0.92 * (gl + (light[k] - gl) * 0.62))
  })
  // The land takes on the ground of the scan (uPlace in terrain.ts), and here the scan meets it half way.
  const most = Math.min(1, ((out.x + out.y + out.z) * 1.2) / Math.max(own.x * tint.x + own.y * tint.y + own.z * tint.z, 0.02))
  for (const k of ['x', 'y', 'z'] as const) out[k] += (own[k] * tint[k] * most - out[k]) * 0.35
  return out
}

interface Live {
  place: PlaceNode
  foot: Footing
  piece: { x: number; z: number; edge: number }
  group: THREE.Group
  fx: ReturnType<typeof emergence>
  /** The ball of its sphere, for all files that lie in the same axes. Not there where nobody chose one, so that nothing is spent on it. */
  cut?: ReturnType<typeof ballCut>
  /** The studio lays versions with other axes over it: theirs, and how those lie. */
  cuts: { cut: ReturnType<typeof ballCut>; foot: Pick<Footing, 'scale' | 'rotation' | 'offset'>; mesh?: SplatMesh }[]
  /** The ground of a drone scan as the land has it: houses and trees make room for that. */
  plan?: Uint8Array
  abort: AbortController
  mesh?: SplatMesh
  shaders: Set<NonNullable<SplatMesh['generator']>>
  ready: boolean
  /** 0 = still arriving, 1 = loaded and free to stand as high as the walk allows */
  form: number
  /** What of it stands, when it was given a time to appear in. */
  slow: number
  /** How far the land under a metric capture has turned into its own ground. */
  land: number
  shut: boolean
  /** It stands in its room. */
  room?: Room
  /** 1: somebody explores this very scan, -1: the drone scan it stands in, 0: neither. In between on the way there. */
  mine: number
  /** How far it has stepped aside for another drone scan of the same ground, see crowd(). */
  behind: number
  /** 1 while the walk decides how far it has risen; off the path every scan stands. */
  held: number
  idle: number
  /** Seconds that somebody has been beside it. */
  stay: number
  settled: string
  /** Its patch as it was fetched. */
  raw?: Uint8Array
  /** Metres by which its ground was laid higher than measured. */
  up?: number
  /** Colour of its ground after its colour settings. */
  ground: THREE.Vector3
  /** A phone scan that is shown with its surroundings: how far, its cover on the walk and for whoever looks closer, with the middle and the
   *  cell of both in metres, and how far it has opened for that. */
  wide?: Shown
  rim?: { walk: Uint8Array; close: Uint8Array; n: number; cell: number; x: number; z: number; /** Metres from the land up to where feet stand: on the grass, not between its roots. */ firm: number }
  grown: number
  /** How far its surroundings have come, and where houses stand on them, see plotOf(). */
  open: number
  /** Of a room: what it was told last, as the version of its points, and how far it was there then. */
  sent: [number, number][]
  plot?: { edge: number; closer: boolean; spots: Spots }
}
/** Spots 2 m apart that belong to a scan: east, south, and how far it has to open to reach there. */
export type Spots = [number, number, number][]

/** The header and the first, coarse block of every scan fit into this. Asked for together, a scan stands one round trip sooner. */
const FIRST = 960 * 1024
/** Reads one .rad file piece by piece, coarse pieces first (see pipeline/compress.py). A host that ignores
 *  Range requests sends the whole file at once; then it is kept and cut up here instead. */
export class Pieces implements PagedSplatsFetcher {
  private whole?: Promise<Uint8Array>
  private head?: Uint8Array
  constructor(private url: string) {}

  /** False when there is no such file. Some hosts answer with a page of their own instead of a 404. */
  async exists(signal: AbortSignal) {
    try {
      this.head = await this.fetchRange(signal, 0, FIRST)
    } catch (e) {
      if (e instanceof HttpError && [403, 404, 410].includes(e.status)) return false
      throw e
    }
    return new TextDecoder().decode(this.head.subarray(0, 4)) === 'RAD0'
  }
  fetchRange = (signal: AbortSignal, offset: number, bytes: number) => patient((turn) => this.ask(signal, offset, bytes, turn), signal)
  private async ask(signal: AbortSignal, offset: number, bytes: number, turn: number) {
    const { head } = this
    if (head && offset + bytes <= head.length) {
      // After the header comes the first block. Then this is not needed any more.
      if (offset) this.head = undefined
      return head.slice(offset, offset + bytes)
    }
    if (head && offset && offset < head.length) {
      this.head = undefined
      const rest = await this.fetchRange(signal, head.length, offset + bytes - head.length)
      const out = new Uint8Array(offset + bytes - head.length + (head.length - offset))
      out.set(head.subarray(offset))
      out.set(rest, head.length - offset)
      return out
    }
    if (!this.whole) {
      const res = await ask(this.url, { signal, range: [offset, offset + bytes - 1], turn })
      if (res.status === 206) return res.body
      this.whole = Promise.resolve(res.body)
    }
    return (await this.whole).slice(offset, offset + bytes)
  }
  fetchChunkFile = (): Promise<Uint8Array> => Promise.reject(new Error('one file per scan'))
  fetchChunkById = this.fetchChunkFile
}

/** How many blocks of a streamed scan are worth fetching. Spark asks for a block as soon as one point in it would do any good, so even
 *  a scan as small as a fingernail loaded nearly all of its 11. share: how much of the height of the picture it fills. A scan
 *  filmed by a drone is large and flat: with one block it shows gaps, so it gets some more early on. */
export const blocksAt = (share: number, aerial: boolean) => (share < 0.1 ? (aerial ? 2 : 1) : share < 0.2 ? (aerial ? 5 : 3) : 7)
/** Below this share nothing of a scan is fetched, unless the walk is about to come to it. */
const TINY = 0.02

/** An original scan, downloaded whole. Its levels of detail are worked out here, which takes seconds. */
async function original(url: string, signal: AbortSignal, guess: number, report: (v: number) => void) {
  const res = await fetch(url, { signal })
  if (!res.ok || !res.body) throw new HttpError(res.status, url)
  const total = Number(res.headers.get('content-length')) || guess
  const reader = res.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let got = 0
  let last = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    if (got - last > total / 25) report(Math.min(0.9, ((last = got) / total) * 0.9))
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}

export class Splats {
  /** Filled with x, z, radius, strength of every standing capture: towns make room there. */
  clear?: THREE.Vector4[]
  group = new THREE.Group()
  /** Ground of the phone scans that stand now, and how far each has come: houses step off it. */
  grounds: { x: number; z: number; r: number; on: number; spots?: Spots; open?: number; room?: boolean }[] = []
  spark: SparkRenderer
  rooms: Rooms
  live = new Map<string, Live>()
  /** The buildings with several rooms: they lie on a floor of their own, and what is in them is there as the way through them has it. */
  hall?: Hall
  private feet = new Map<string, Footing>()
  private cooldown = 0
  /** Whose ground plan is in which slot. */
  private plans: string[] = []
  /** Ground under a metric scan that is being fetched again, so that a camera there does not fall. */
  private stood = new Map<string, number>()
  /** How many blocks each streamed scan may have now, see blocksAt(). A scan of the studio is not in here and gets all. */
  private most = new Map<PagedSplats, number>()
  /** Spark's own choice of blocks, held back a little. */
  private thrift() {
    const { pager } = this.spark as unknown as { pager?: { fetchPriority: { splats: PagedSplats; chunk: number }[]; driveFetchers: () => void; thrifty?: boolean } }
    if (!pager || pager.thrifty) return pager
    pager.thrifty = true
    const drive = pager.driveFetchers.bind(pager)
    pager.driveFetchers = () => {
      const all = pager.fetchPriority
      pager.fetchPriority = all.filter(({ splats, chunk }) => chunk < (this.most.get(splats) ?? Infinity))
      try {
        drive()
      } finally {
        pager.fetchPriority = all
      }
    }
    return pager
  }
  /** How much of Dan shows in the photograph itself. Otherwise he is on his way there, or gone on. */
  sit(id: string, present: number) {
    const l = this.live.get(id)
    if (l) l.fx.present.value = present
  }
  /** Off: nothing in front of the eye steps aside, for somebody who walks through a scan in the studio. */
  front = true
  /** Off: the scans are drawn without the soft fog chosen for them. */
  fog = true

  constructor(private gl: THREE.WebGLRenderer, private terrain: Terrain, private places: PlaceNode[], private info: Record<string, SplatInfo>) {
    // One pool of blocks for all streamed scans. A scan has 11 of them, of 65536 points each.
    this.spark = new SparkRenderer({ renderer: gl, lodSplatCount: SPLAT_BUDGET, maxStdDev: Math.sqrt(6.5), maxPagedSplats: SPLAT_BLOCKS * 65536, blurAmount: 0.1, extraUniforms: U })
    this.mistify(this.spark.material)
    this.spark.renderOrder = 4
    waters.know(places)
    this.rooms = new Rooms(places)
    this.rooms.bound = (p) => {
      const { clean, shift } = p.scene ?? {}, size = shift?.size ?? 1, ball = ballOf(p.scene), room = roomOf(p)
      if (!room || (!ball && !clean?.reach)) return
      const piece = this.pieceOf(p), [x, , z] = inAxes(room, unspun(ball?.c ?? [piece.x, 0, piece.z], shift))
      return [x, z, (ball?.r ?? clean!.reach!) / size]
    }
    this.group.add(this.spark, this.rooms.group)
  }

  /** Teaches Spark the site's own air, so that scan and land go soft in the same way. */
  private mistify(m: THREE.ShaderMaterial) {
    const swaps = [
      ['void main() {', GLSL + 'void main() {'],
      ['vRgba = rgba;', `if (uMurk.x > 0.0 || uFog > 5e-5) {
        vec3 ray = transpose(mat3(viewMatrix)) * viewCenter;
        float way = length(ray);
        // Where mist lies on the land it lies on the scan and on the plants too. A photograph holds some of it already.
        rgba.rgb = mix(rgba.rgb, sky(ray / max(way, 1e-4)), max(murk(way), 0.85 * haze(way, (cameraPosition + ray).y)));
      }
      if (uLid.y > 0.0) {
        // The points are laid out some pictures after the camera has moved. What the eye is just about to fly through goes at once.
        vec3 off = transpose(mat3(viewMatrix)) * viewCenter;
        if ((cameraPosition + off).y + 0.5 * max(scales.x, max(scales.y, scales.z)) > uLid.x && length(off.xz) < uLid.y) rgba.a = 0.0;
      }
      if (uFocus.w > 0.0) rgba.a *= 1.0 - uFocus.w * closeBy(length(viewCenter), max(scales.x, max(scales.y, scales.z)));
      vRgba = rgba;`],
      ['if ((focalDistance > 0.0) && (apertureAngle > 0.0)) {', `if (uFocus.z > 0.0) {
        fullBlurAmount = max(blurAmount, sqr(soft(-viewCenter.z) * renderSize.y));
      } else if ((focalDistance > 0.0) && (apertureAngle > 0.0)) {`],
    ]
    if (swaps.some(([at]) => m.vertexShader.split(at).length !== 2)) return console.warn('Spark has changed: no soft fog and no focus on scans')
    for (const [at, to] of swaps) m.vertexShader = m.vertexShader.replace(at, () => to)
  }

  /** The part of a scan that stands in the map. */
  pieceOf = (p: PlaceNode) => pieceOf(p, p.splat && this.info[p.splat.url])
  /** The drone scan that a phone scan stands in, a room or a statue on the square. From so near its trees and walls would be a blur in
   *  front of it, so only one of them is drawn. */
  private houses(p: PlaceNode) {
    if (this.foot(p).metric) return
    return this.places.find((q) => {
      if (q === p || !q.splat || q.scene?.setting === 'indoor' || get().failed[q.id] || Math.abs(q.x - p.x) > 400 || Math.abs(q.z - p.z) > 400 || !this.foot(q).metric) return false
      const { x, z, edge } = this.pieceOf(q)
      return Math.hypot(q.x + x - p.x, q.z + z - p.z) < edge
    })
  }
  foot(p: PlaceNode) {
    let f = this.feet.get(p.id)
    if (!f) this.feet.set(p.id, (f = footing(p, p.splat && this.info[p.splat.url])))
    return f
  }

  /** Begins with a scan before anything is drawn. If the walk begins elsewhere after all, update() lets it go. */
  async early(id: string) {
    const p = this.places.find((q) => q.id === id)
    if (p?.splat && !this.live.has(id)) await this.load(p)
  }
  private async load(p: PlaceNode) {
    const foot = this.foot(p)
    const patch = this.info[p.splat!.url]?.patch
    // In the studio every phone scan can be widened while one looks at it.
    const around = !foot.metric && (__STUDIO__ || shownOf(p, this.info[p.splat!.url])) ? this.info[p.splat!.url]?.around : undefined
    const fx = emergence(foot, foot.metric && patch ? { size: patch.n * patch.cell } : around && this.square(p, around), roomOf(p))
    const group = new THREE.Group()
    const l: Live = { place: p, foot, piece: this.pieceOf(p), group, fx, cut: __STUDIO__ || ballOf(p.scene) ? ballCut() : undefined, cuts: [], abort: new AbortController(), shaders: new Set(), ready: false, form: 0, slow: 0, land: 0, shut: !foot.metric && shut(p), room: roomOf(p), mine: 0, behind: 0, held: walk.on ? 1 : 0, idle: 0, stay: 0, settled: '', ground: foot.color.clone(), grown: 0, open: 0, sent: [] }
    fx.melt.value = 1
    this.seat(l)
    this.lodge(l)
    this.live.set(p.id, l)
    this.group.add(group)
    const report = (v: number) => set((s) => ({ loading: { ...s.loading, [p.id]: v } }))
    try {
      await waters.ready
      // Whoever draws this scan another way (the studio) starts from here, so the old water stays away there too.
      fx.modifier = waters.hide(p, foot, fx.modifier)
      // A version that is not on the site yet is given by its address. The streamed file belongs to the published one.
      const own = p.splat!.source === 'run'
      const looks = { objectModifiers: l.cut ? [l.cut.modifier, fx.modifier] : [fx.modifier] }
      const pieces = new Pieces(splatUrl(`${p.id}.rad`))
      const [streams, packed] = await Promise.all([!own && pieces.exists(l.abort.signal), foot.metric && patch ? file(patch.url ?? `${DATA_BASE}patches/${encodeURIComponent(p.id)}.bin`, l.abort.signal) : around ? file(around.url ?? `${DATA_BASE}patches/${encodeURIComponent(p.id)}.bin`, l.abort.signal).catch((e) => { if (l.abort.signal.aborted) throw e }) : undefined])
      if (packed && around) {
        const data = await inflate(packed)
        if (l.abort.signal.aborted) return
        l.raw = data
        this.widen(l)
      }
      if (packed && patch) {
        const data = await inflate(packed)
        if (l.abort.signal.aborted) return
        l.raw = data
        fx.field.value.dispose()
        fx.field.value = survey(p, this.lying(l, patch.n), patch.n, patch.cell)
        this.cover(l, patch)
      }
      this.stood.delete(p.id)
      if (streams) {
        const paged = new PagedSplats({ fetchSource: pieces, fileType: SplatFileType.RAD })
        this.most.set(paged, 1)
        l.mesh = new SplatMesh({ paged, ...looks })
        report(0.3)
      } else {
        const url = p.splat!.url
        const fileBytes = await patient(() => original(splatUrl(url), l.abort.signal, this.info[url]?.bytes || 15e6, report), l.abort.signal)
        if (l.abort.signal.aborted) return
        l.mesh = new SplatMesh({ fileBytes, fileType: /\.sog$/.test(url) ? SplatFileType.PCSOGSZIP : SplatFileType.SPZ, lod: !(own && PHONE), ...(own && !PHONE && { nonLod: true }), ...looks })
      }
      await l.mesh.initialized
      if (l.abort.signal.aborted) return
      l.mesh.quaternion.copy(foot.rotation)
      l.mesh.scale.setScalar(foot.scale)
      l.mesh.position.copy(foot.offset)
      await this.ready(l.mesh)
      if (l.abort.signal.aborted) return
      group.add(l.mesh)
    } catch (e) {
      if (l.abort.signal.aborted) return
      console.warn('could not load', p.name, e)
      set((s) => ({ failed: { ...s.failed, [p.id]: true } }))
      this.drop(l)
      if (!final(e)) void later(15000).then(() => set((s) => ({ failed: { ...s.failed, [p.id]: false } })))
    }
  }

  /** Builds the program that lays out the points of a scan before it comes into the scene, beside the page and not in it: the first scan with a room, and
   *  the first without, each need one of their own, and it takes a third of a second. Spark would build it in the middle of the walk. */
  private async ready(mesh: SplatMesh) {
    // Its pool of blocks comes with the first streamed scan of all: that one is built as the page opens.
    if (mesh.paged && !(mesh.paged.pager ??= this.spark.pager)) return
    try {
      const at = new THREE.Matrix4(), camera = new THREE.PerspectiveCamera(), renderSize = new THREE.Vector2(16, 16)
      mesh.update({ renderer: this.gl, time: 0, deltaTime: 0, viewToWorld: at, camera, renderSize, object: mesh, globalEdits: [] })
      const spark = this.spark as unknown as { current: { prepareProgramMaterial(g: unknown): { material: THREE.Material } } }
      if (!mesh.generator) return
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), spark.current.prepareProgramMaterial(mesh.generator).material)
      await Promise.race([this.gl.compileAsync(quad, camera), later(3000)])
      quad.geometry.dispose()
    } catch (e) {
      console.warn('its program is built later', e)
    }
  }
  /** Tells the points of a scan how they lie in their room. */
  private lodge({ place: p, foot: f, fx, room }: Live) {
    if (!room || !fx.frame) return
    const v = new THREE.Vector3()
    const to = (x: number, y: number, z: number) => new THREE.Vector3(...inAxes(room, unspun(v.set(x, y, z).multiplyScalar(f.scale).applyQuaternion(f.rotation).add(f.offset).toArray(), p.scene?.shift)))
    const o = to(0, 0, 0)
    fx.frame.value.makeBasis(to(1, 0, 0).sub(o), to(0, 1, 0).sub(o), to(0, 0, 1).sub(o)).setPosition(o)
  }
  /** Dan himself in the photograph, so that he can step aside for the one who walks. */
  private seat({ place, foot, fx }: Live) {
    const seat = seen(place)
    if (!seat) return
    const { feet, yaw, size } = seat
    const at = new THREE.Vector3(feet[0] - Math.sin(yaw) * 0.1 + Math.cos(yaw) * 0.25, feet[1] + 0.6, feet[2] - Math.cos(yaw) * 0.1 - Math.sin(yaw) * 0.25)
    at.sub(foot.offset).divideScalar(foot.scale).applyQuaternion(foot.rotation.clone().invert())
    fx.sitter.value.set(at.x, at.y, at.z, size)
  }
  /** Its ground as measured, turned if the scan was. */
  private lying(l: Live, n: number) {
    const turn = l.place.scene?.shift?.turn
    return turn ? turnPatch(l.raw!, n, turn) : l.raw!
  }
  /** Lays the ground of a metric scan, as far out as it is to be shown. */
  private cover(l: Live, patch: NonNullable<SplatInfo['patch']>) {
    const { place: p, fx } = l
    const all = this.lying(l, patch.n)
    // Under the ball of its sphere the points keep all of their ground: the ball cuts them.
    const ball = ballOf(p.scene)
    const seen = ball && !takes(p.scene) ? all : trimmed(all, patch, { ...p.scene?.clean, reach: p.scene?.clean?.reach ?? REACH[p.id] })
    const data = waters.sink(p, ball ? met(seen, patch, ball) : seen, patch)
    l.plan = data
    const tide = waters.tide(p)
    l.up = p.scene?.shift?.up ?? 0
    const cover = new THREE.DataTexture((ball ? waters.sink(p, seen, patch) : data).slice(0, patch.n * patch.n * 4), patch.n, patch.n)
    cover.magFilter = cover.minFilter = THREE.LinearFilter
    cover.needsUpdate = true
    fx.mask.value.dispose()
    fx.mask.value = cover
    this.terrain.addPatch(p.id, p.x, p.z, data, patch.cell, patch.n, { tide, up: l.up, whole: all, follow: tide !== undefined })
  }
  /** Where the patch around the subject of a phone scan lies now. */
  private square(p: PlaceNode, { n, cell, at }: NonNullable<SplatInfo['around']>) {
    const { turn, size = 1 } = p.scene?.shift ?? {}
    const [x, , z] = spun([at[0], 0, at[1]], turn, size)
    return { size: n * cell * size, at: [x, z] }
  }
  /** Lays the ground around the subject of a phone scan, if it is shown that far. */
  private widen(l: Live) {
    const { place: p, fx } = l
    const info = this.info[p.splat!.url]
    const s = l.raw && shownOf(p, info)
    const ball = ballOf(p.scene)
    // Outside of its sphere there is only the land again, with its meadows, trees and houses.
    l.wide = s && ball ? narrowed(s, l.piece, ball) : s
    fx.wide.value.x = s ? 1 : 0
    this.terrain.removePatch(p.id)
    l.rim = l.plot = undefined
    if (!s) return void (l.land = 0)
    const { n, around } = { ...info.around!, around: info.around! }
    const { size, at: [x, z] } = this.square(p, around)
    const scaled = p.scene?.shift?.size ?? 1
    const all = this.lying(l, n)
    const { walk, close, gain, cell } = rimmed(all, around, s, scaled, l.piece.edge)
    const sink = Math.min(0.12, 0.03 * l.piece.edge)
    // Its height comes from the ground it shows without a circle chosen by hand, so that such a circle does not move it up or down.
    const own = (p.scene?.clean?.reach !== undefined || ball) && shownOf({ ...p, scene: { ...p.scene, clean: undefined } }, info)
    const plain = own ? rimmed(all, around, own, scaled, l.piece.edge) : { walk, close }
    // The points keep all of their ground: the ball cuts them.
    const [ground, nearer] = [walk, close].map((d) => (ball ? met(d, { n, cell }, ball, [x, z]) : d))
    // A ball that shows more than was measured as good lays no land into the sea: out there the phone saw only water.
    if (ball) for (let j = 0, k = 3; j < n; j++) for (let i = 0; i < n; i++, k += 4) {
      if (ground[k] + nearer[k] === 0 || !this.terrain.wetAt(p.x + x + (i + 0.5 - n / 2) * cell, p.z + z + (j + 0.5 - n / 2) * cell)) continue
      ground[k] = Math.min(ground[k], plain.walk[k])
      nearer[k] = Math.min(nearer[k], plain.close[k])
    }
    l.rim = { walk: ground, close: nearer, n, cell, x: p.x + x, z: p.z + z, firm: sink + 0.08 }
    fx.stand(l.foot, true, { size, at: [x, z] })
    fx.tone.value.fromArray(gain)
    fx.blur.value.set(...s.blur, s.sky)
    const [east, south, room] = p.stand?.whole ?? [0, 0, 0]
    const [a, , b] = spun([east, 0, south], p.scene?.shift?.turn, scaled)
    const at = this.inside(l, a, 0, b)
    fx.whole.value.set(at.x, at.y, at.z, room * scaled)
    fx.field.value.dispose()
    fx.field.value = survey(p, walk, n, cell, { x, z, cover: close })
    const cover = new THREE.DataTexture(walk.slice(0, n * n * 4), n, n)
    cover.magFilter = cover.minFilter = THREE.LinearFilter
    cover.needsUpdate = true
    fx.mask.value.dispose()
    fx.mask.value = cover
    l.up = p.scene?.shift?.up ?? 0
    this.terrain.addPatch(p.id, l.rim.x, l.rim.z, ground, cell, n, { up: l.up, whole: plain.close, closer: nearer, wide: true, sink })
    this.terrain.setPatch(p.id, smooth(0, 1, l.land), gradeOf(p.scene))
  }
  /** How far the ground of a widened phone scan covers a point, 0 to 1, as it is shown at present. */
  covers(l: Live, x: number, z: number) {
    const m = l.rim
    if (!m) return Math.hypot(x - l.place.x - l.piece.x, z - l.place.z - l.piece.z) < l.piece.edge ? 1 : 0
    const [i, j] = [Math.floor((x - m.x) / m.cell + m.n / 2), Math.floor((z - m.z) / m.cell + m.n / 2)]
    return i < 0 || j < 0 || i >= m.n || j >= m.n ? 0 : (l.grown > 0.5 ? m.close : m.walk)[(j * m.n + i) * 4 + 3] / 255
  }
  /** Is this the place of a widened scan? Houses leave it also where nobody saw the ground: in its square they would stand before its own.
   *  And always the subject itself, so that the view of it stays free. */
  private plotOf(l: Live, s: Shown) {
    const closer = l.grown > 0.5
    const { edge } = l.piece
    if (l.plot?.closer === closer && l.plot.edge === edge) return l.plot.spots
    const [mx, mz] = [l.place.x + l.piece.x, l.place.z + l.piece.z]
    const spots: Spots = []
    const r = closer ? s.far : s.most
    for (let a = -r; a <= r; a += 2) for (let b = -r; b <= r; b += 2) {
      const d = Math.hypot(a, b)
      if (d > r || !(d < edge || d < 0.85 * (closer ? s.close : s.r)(Math.atan2(a, b)) || this.covers(l, mx + a, mz + b) > 0.35)) continue
      spots.push([mx + a, mz + b, Math.max(0, (d - edge) / Math.max(1.25 * r - edge, 0.1))])
    }
    l.plot = { edge, closer, spots }
    return spots
  }
  /** Does this lie within the outline up to which a widened scan is shown? A drawn tree there would stand in one of its houses or before it, also
   *  where the phone saw no ground. */
  holds(l: Live, x: number, z: number) {
    if (!l.wide) return false
    const [a, b] = [x - l.place.x - l.piece.x, z - l.place.z - l.piece.z]
    return Math.hypot(a, b) < (l.grown > 0.5 ? l.wide.close : l.wide.r)(Math.atan2(a, b))
  }
  /** Puts the ball of its sphere, metres from the place, round the points. */
  private wrap(l: Live, ball?: { c: number[]; r: number }) {
    for (const { cut, foot } of l.cut ? [{ cut: l.cut, foot: l.foot }, ...l.cuts] : l.cuts) {
      if (!ball) cut.ball.value.set(0, 0, 0, 0)
      else {
        const at = this.inside({ foot }, ball.c[0], ball.c[1], ball.c[2])
        cut.ball.value.set(at.x, at.y, at.z, ball.r / foot.scale)
      }
    }
  }
  /** The same ball in the axes of the file on screen, for whoever asks what is there. */
  ball = (l: Live) => (l.cuts.find((q) => q.mesh === l.mesh)?.cut ?? l.cut)?.ball.value
  /** Metres east, up and south of the place, in splat space. */
  private inside = ({ foot }: { foot: Pick<Footing, 'scale' | 'rotation' | 'offset'> }, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).sub(foot.offset).divideScalar(foot.scale).applyQuaternion(foot.rotation.clone().invert())
  /** Where the drawn Dan stands in a widened scan, nothing of it stands. */
  guest(id: string, x: number, z: number, present: number) {
    const l = this.live.get(id)
    if (!l?.wide) return
    const y = this.terrain.height(x, z) - (this.terrain.baseOf(id) ?? 0) + 0.95
    const at = this.inside(l, x - l.place.x, y, z - l.place.z)
    l.fx.sitter.value.set(at.x, at.y, at.z, 0.65)
    l.fx.present.value = present
  }
  /** A scan was moved, turned or made larger by hand, or another part of it is to be shown. Its ground follows with relay(). */
  reseat(id: string) {
    this.feet.delete(id)
    const l = this.live.get(id)
    if (!l) return
    const f = (l.foot = this.foot(l.place))
    l.piece = this.pieceOf(l.place)
    this.seat(l)
    this.lodge(l)
    l.fx.stand(f, !l.raw)
    l.mesh?.quaternion.copy(f.rotation)
    l.mesh?.scale.setScalar(f.scale)
    l.mesh?.position.copy(f.offset)
    l.settled = ''
  }
  /** "Show only up to" of a place has changed, or the scan was moved: lay its ground again, without fetching anything. */
  relay(id: string) {
    const l = this.live.get(id)
    // Somebody chose by hand how far it is shown, or took that back: its points are drawn another way.
    if (l && l.room !== roomOf(l.place)) return this.renew(id)
    if (l?.raw && !l.foot.metric) {
      this.widen(l)
      this.plans = []
      l.settled = ''
      return
    }
    const patch = l && this.info[l.place.splat?.url ?? '']?.patch
    if (!l?.raw || !patch) return
    this.terrain.removePatch(id)
    l.fx.stand(l.foot, true)
    // The path across it is measured from where the scan stands.
    l.fx.field.value.dispose()
    l.fx.field.value = survey(l.place, this.lying(l, patch.n), patch.n, patch.cell)
    this.cover(l, patch)
    this.terrain.setPatch(id, smooth(0, 1, l.land), gradeOf(l.place.scene))
    this.plans = []
    l.settled = ''
  }
  /** The place was given another scan: forget the old one and fetch again. */
  renew(id: string) {
    const l = this.live.get(id)
    const base = l?.foot.metric || l?.wide ? this.terrain.baseOf(id) : undefined
    if (base !== undefined) this.stood.set(id, base)
    this.feet.delete(id)
    this.plans = []
    if (l) this.drop(l)
  }

  /** The rendering origin moved by dx, dz. Spark goes on drawing its last sorted picture for some frames, so
   *  that has to move along, or the scan would be drawn kilometres away until the next one is sorted. */
  rebase(dx: number, dz: number) {
    const s = this.spark as unknown as { display: SplatAccumulator; current: SplatAccumulator; accumulators: SplatAccumulator[]; sortedCenter: THREE.Vector3; lastLod?: { pos: THREE.Vector3 } }
    for (const a of new Set([s.display, s.current, ...s.accumulators])) {
      a.viewOrigin.x -= dx
      a.viewOrigin.z -= dz
      a.viewToWorld.elements[12] -= dx
      a.viewToWorld.elements[14] -= dz
    }
    for (const v of [s.sortedCenter, s.lastLod?.pos]) if (v) v.set(v.x - dx, v.y, v.z - dz)
  }

  private drop(l: Live) {
    l.abort.abort()
    const { mesh, shaders } = l
    if (mesh) {
      // Stop downloading now, but clear up later: Spark may still be working on this scan, and would
      // otherwise hand it a new texture that nobody frees.
      mesh.paged?.abortController.abort()
      if (mesh.paged) this.most.delete(mesh.paged)
      setTimeout(() => {
        mesh.dispose()
        // Spark builds a shader for every scan and leaves it behind, along with 2.4 MB of its data.
        for (const g of shaders) SplatAccumulator.generatorProgram.get(g)?.prepareMaterial().dispose()
      }, 5000)
    }
    l.fx.mask.value.dispose()
    l.fx.field.value.dispose()
    this.terrain.removePatch(l.place.id)
    waters.drop(l.place.id)
    this.group.remove(l.group)
    this.live.delete(l.place.id)
    set((s) => {
      const loading = { ...s.loading }
      delete loading[l.place.id]
      return { loading }
    })
  }

  /** The studio shows the walk in its free view: what is looked at there, and how far the scan has opened. Then it is seen as visitors have it. */
  walked?: { look: THREE.Vector3; open: number }
  /** Tells the points of a scan what is looked at now, a spot of the picture. For the studio's small picture as well. */
  aim(l: Live, { x, z }: { x: number; z: number }, org: { x: number; z: number }) {
    const s = l.wide && l.mesh ? several(l.place, l.piece) : undefined
    const { subject, kept } = l.fx
    if (!s) return void (subject.value.w = 0)
    const [ox, oy, oz] = [l.place.x - org.x, l.group.position.y, l.place.z - org.z]
    l.group.updateWorldMatrix(true, true)
    const scale = l.foot.scale
    const v = new THREE.Vector3()
    const put = (to: THREE.Vector4) => { l.mesh!.worldToLocal(v); return to.set(v.x, v.y, v.z, s.room / scale) }
    // How high it is does not matter: what counts is where it stands.
    v.set(x, oy, z)
    put(subject.value)
    const near = s.at.map((q) => ({ q, d: Math.hypot(ox + q[0] - x, oz + q[2] - z) })).sort((a, b) => a.d - b.d).slice(0, 4)
    const m = kept.value.elements
    m.fill(0)
    near.forEach(({ q }, k) => { v.set(ox + q[0], oy + q[1], oz + q[2]); put(CUP).toArray(m, 4 * k) })
  }
  /** v.near: how near the camera is to the scan it is at; v.full: from how far each scan is looked at. */
  update(dt: number, v: { fx: number; fz: number; dist: number; ox: number; oz: number; speed: number; ground: (x: number, z: number) => number; near: number; /** How far the surroundings of the phone scan it is at have come. */ open: number; /** That scan, while it is not the active one. */ opens?: string; /** The film view, see rig.focus. */ focus?: { dist: number; half: number; fog: number }; full: (p: PlaceNode) => number; /** The furthest of the way along it. */ along: (p: PlaceNode) => number; eye: THREE.Vector3; /** Half the height of the picture, one metre before the eye. */ tall: number; tint: THREE.Vector3; ahead?: string; /** The scan that the camera is at or comes to. */ by?: PlaceNode; /** The other rooms of its building that come next, see rig.rooms(). */ rooms?: string[]; /** Those it is at or goes between, see rig.between(). */ between?: Near[] }) {
    const { active, failed, mode } = get()
    this.cooldown -= dt
    const here = active ? this.places.find((p) => p.id === active) : undefined
    const house = here && this.houses(here)
    // Closest captures to the point being looked at, with a preference for those already here.
    const near = v.dist > 14000 ? [] : this.places
      .filter((p) => p.splat && !failed[p.id])
      .map((p) => ({ p, d: Math.hypot(p.x - v.fx, p.z - v.fz) * (this.live.has(p.id) ? 0.75 : 1) }))
      .filter((c) => c.d < 700 + v.dist * 0.75)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_PREVIEWS)
      .filter(({ p }) => this.share(p, v) > (this.live.has(p.id) ? TINY * 0.7 : TINY))
      .map((c) => c.p.id)
    const want = new Set<string>()
    if (active) want.add(active)
    if (house) want.add(house.id)
    // Around the change from a drone scan to the phone scan in it both have to be here, in good time.
    for (const p of v.dist < 2000 && mode !== 'place' ? this.places : []) {
      if (!p.splat || failed[p.id] || p.id.startsWith('drone') || Math.hypot(p.x - v.fx, p.z - v.fz) > 400 || !wayOf(p.scene)) continue
      const home = this.houses(p)
      if (home && !failed[home.id] && handed(v.full(p), v.full(home), 0.6 * v.dist, 0.6 * beyond(p, v.fx, v.fz)) > 0) want.add(p.id).add(home.id)
    }
    const must = new Set(want)
    // Once the picture stands, the next one along the way is fetched.
    if (v.ahead && !failed[v.ahead]) want.add(v.ahead)
    // So is the next room of the same building, as soon as this one stands: from room to room there is no time for it. On a phone there is
    // space for one only. The one that is left stays until the next is nearer.
    const at = here ?? (mode === 'path' && v.by?.of?.spot && !failed[v.by.id] ? v.by : undefined)
    if (at && want.size < MAX_LIVE) want.add(at.id)
    const next = at && this.live.get(at.id)?.ready ? (v.rooms ?? []).filter((id) => !failed[id]).slice(0, MAX_LIVE - 1) : []
    for (const id of next) if (want.size < MAX_LIVE) want.add(id)
    for (const id of near) if (want.size < MAX_PREVIEWS + (active ? 1 : 0)) want.add(id)

    for (const id of want) {
      if (this.live.has(id) || failed[id]) continue
      const p = this.places.find((q) => q.id === id)
      if (!p?.splat) continue
      // The room before makes space for the next one, once nothing of it is seen any more.
      if (next.includes(id) && this.live.size >= MAX_LIVE) {
        const past = [...this.live.values()].find((l) => !want.has(l.place.id) && l.fx.t.value <= 0)
        if (past) this.drop(past)
      }
      if (!must.has(id) && (v.speed > 6000 || this.cooldown > 0 || this.live.size >= MAX_LIVE)) continue
      if (this.live.size >= MAX_LIVE) {
        const victim = [...this.live.values()].find((l) => !want.has(l.place.id))
        if (victim) this.drop(victim)
      }
      this.cooldown = 0.35
      void this.load(p)
    }

    // Where a phone scan stands in a drone scan only one of them is drawn, see handed(). It waits until the other one is here.
    const share = new Map<string, number>()
    const inside = (l: Live) => entered(l.place, v.full(l.place), v.dist, v.fx, v.fz)
    const gone = new Map<string, number>()
    for (const l of this.live.values()) {
      const { place: p } = l
      const home = this.houses(p)
      const to = mode !== 'place' ? 0 : active === p.id ? 1 : home && active === home.id ? -1 : 0
      l.mine = REDUCED_MOTION ? to : l.mine + Math.max(-dt / 0.9, Math.min(dt / 0.9, to - l.mine))
      if (!home) continue
      // A room without a path of its own is only seen by whoever looks closer.
      const far = wayOf(p.scene) ? handed(v.full(p), v.full(home), v.dist, beyond(p, v.fx, v.fz)) : 0
      const far_ = l.shut ? Math.min(far, inside(l)) : far
      const k = l.mine > 0 ? far_ + (1 - far_) * smooth(0, 1, l.mine) : far_ * (1 - smooth(0, 1, -l.mine))
      share.set(p.id, k)
      gone.set(home.id, Math.max(gone.get(home.id) ?? 0, k * smooth(0, 1, l.form)))
    }

    const second = this.crowd(active, v)
    for (const l of this.live.values()) l.behind = Math.min(1, Math.max(0, l.behind + (second.has(l) ? dt : -dt) / 0.9))

    let slot = 0
    let room = 0
    this.grounds.length = 0
    this.rooms.begin()
    const between = (this.rooms.near = v.between ?? (v.by ? [{ p: v.by, k: 1 }] : []))
    const lid = U.uLid.value.set(1e6, 0)
    const drawn = (this.spark as unknown as { display: SplatAccumulator }).display.mapping
    this.hall?.update({ ...v, exag: U.uExag.value, off: v.full })
    beside.scan = 0
    const murk = U.uMurk.value.setX(0)
    let air: { much: number; rim: number } | undefined
    // The nearest first: there are only a few places for them in the shaders of the land.
    const all = [...this.live.values()].sort((a, b) => Math.hypot(a.place.x - v.fx, a.place.z - v.fz) - Math.hypot(b.place.x - v.fx, b.place.z - v.fz))
    for (const l of all) {
      const wanted = want.has(l.place.id)
      // Streamed scans can stand as soon as their first, coarse block is in place.
      if (!l.ready && l.mesh?.parent && (!l.mesh.paged || l.mesh.paged.numSplats > 0)) {
        l.ready = true
        const id = l.place.id
        set((s) => ({ loading: { ...s.loading, [id]: 1 } }))
      }
      if (l.mesh?.paged && !l.mesh.paged.abortController.signal.aborted) {
        // Beside it, on the walk or closer, and not just rushing past: all of it. While nothing of it stands yet: the first block.
        const near = Math.hypot(v.dist, Math.hypot(l.place.x - v.fx, l.place.z - v.fz)) < v.full(l.place) * 1.4
        l.stay = near && v.speed < 150 ? l.stay + dt : 0
        const most = l.stay > 0.5 || (__STUDIO__ && active === l.place.id) ? Infinity : l.fx.t.value > 0 ? blocksAt(this.share(l.place, v), l.foot.metric) : 1
        const had = this.most.get(l.mesh.paged) ?? 1
        // What is here stays: letting it go saves nothing.
        if (most > had) this.most.set(l.mesh.paged, most)
        const pager = this.thrift()
        if (most > had) pager?.driveFetchers()
      }
      l.idle = wanted ? 0 : l.idle + dt
      const target = l.ready && wanted ? 1 : 0
      const { seconds, style } = l.place.scene?.come ?? {}
      const walled = l.shut || l.place.scene?.setting === 'indoor'
      const rate = target > l.form ? 1 / 2.4 : 1 / 1.6
      // A room fades in: its walls and beams would rise right past the eye, a smear over all of the picture.
      l.fx.move.value = REDUCED_MOTION || style === 'fade' || walled ? 0 : 1
      l.form = target > l.form ? Math.min(target, l.form + dt * rate) : Math.max(target, l.form - dt * rate)
      if (!wanted && l.form === 0 && l.idle > (l.ready ? 1.5 : 0.8)) {
        this.drop(l)
        continue
      }
      const { x, z } = l.place
      const { scene } = l.place
      const metric = l.foot.metric
      // Loading only opens the door. How far the scan has come through it depends on where you are.
      // From high up nothing stands, also when it is only being fetched for a landing.
      l.held = v.dist > 14000 ? 1 : Math.min(1, Math.max(0, l.held + (walk.on ? dt : -dt) / 0.8))
      const look = gradeOf(scene)
      const aside = Math.hypot(x - v.fx, z - v.fz)
      const mid = metric ? { x, z } : { x: x + l.piece.x, z: z + l.piece.z }
      const block = this.hall && blockOf(l.place)
      const h = this.hall?.seat(l.place) ?? (metric || l.wide ? (this.terrain.baseOf(l.place.id) ?? this.terrain.survey(x, z)) + this.raise(l) : v.ground(mid.x, mid.z) + (scene?.shift?.up ?? 0))
      l.group.position.set(x - v.ox, h * U.uExag.value, z - v.oz)
      const isActive = active === l.place.id
      let up = risen(v.full(l.place), v.dist, aside)
      if (l.shut && mode !== 'place') up = Math.min(up, inside(l))
      if (block) up = nearIn(block, l.place, v.fx, v.fz, v.dist, v.full(block.rooms[0]), between)
      // In a visit there are no metres of path to count.
      if (walk.on && !l.place.visit) up = coming(scene, walk.s - l.place.s) ?? up
      const rise = REDUCED_MOTION ? 1 : 1 + (up - 1) * smooth(0, 1, l.held)
      // As the walk has it, and how much of that has come. Whoever is between its walls sees what is in there, however far off the thing itself is.
      const stands = Math.min(l.room ? Math.max(rise, this.rooms.entered(l.place, l.group.position, v.eye)) : rise, share.get(l.place.id) ?? 1, 1 - (gone.get(l.place.id) ?? 0), 1 - smooth(0, 1, l.behind))
      let t = Math.min(l.form, stands)
      // However fast somebody walks, it takes the time it was given.
      if (seconds && !REDUCED_MOTION) t = l.slow = t > l.slow ? Math.min(t, l.slow + dt / seconds) : Math.max(t, l.slow - dt / seconds)
      else l.slow = t
      const { wide } = l
      l.grown = Math.min(1, Math.max(0, l.grown + (wide && isActive && mode === 'place' && !this.walked ? dt : -dt) / 1.2))
      // For whoever looks closer the land follows the ground of the scan further out.
      if (wide && !block) this.terrain.open(l.place.id, l.grown > 0.5)
      // Only the scan one stands at is shown with its surroundings: those of its neighbours would stand in the picture.
      const want_ = this.walked && isActive ? this.walked.open : wide && (isActive || v.opens === l.place.id) ? v.open : 0
      // A room closes as fast as the camera leaves: it would fly through what is still there of the ceiling and the walls.
      l.open = REDUCED_MOTION || (walled && mode === 'path' && want_ < l.open) ? want_ : l.open + Math.min(dt / 0.5, Math.max(-dt / 0.5, want_ - l.open))
      if (wide) {
        const to = disc(wide, l.piece.edge, l.open, l.grown > 0.5)
        l.fx.grow.value = to / l.piece.edge
        if (!block) this.terrain.spread(l.place.id, l.place.x + l.piece.x, l.place.z + l.piece.z, to)
      }
      if ((metric || wide) && !block) {
        // The ground comes first and goes last, at its own pace: every change of it re-lays the path.
        l.land = Math.min(1, Math.max(0, l.land + (t > 0.01 ? dt / 1.1 : -dt / 0.9)))
        this.terrain.setPatch(l.place.id, smooth(0, 1, l.land), look)
      }
      l.ground.fromArray(graded(l.foot.color.toArray(), look))
      const R = l.foot.radius
      // A streamed scan stays in the scene while nothing of it shows: only then are its blocks fetched.
      l.group.visible = t > 0 || !!l.mesh?.paged
      if (l.mesh?.generator) l.shaders.add(l.mesh.generator)
      // On phones the scan you are at gets most of the points.
      if (l.mesh) l.mesh.lodScale = PHONE && active && !isActive ? 0.3 : 1
      const close = isActive ? v.near : 0
      const { top, floor, front, sift } = gaps(l.place)
      l.fx.top.value = wide ? wide.over : top
      l.fx.floor.value = floor
      l.fx.sift.value = sift
      // Into a room one comes through its wall, and out again: what lies behind the way along it stays away as long as the eye is out there. The thing itself stays.
      const full = v.full(l.place)
      const wall = walled && mode === 'path' && aside < 3 * full ? Math.max(0, Math.min(1.6 * (v.dist - full), (v.dist - 0.75 * full) / 1.2)) : 0
      const clear = Math.min(lerp(l.room?.clear ?? 0, l.room?.away ?? l.room?.clear ?? 0, smooth(1.02, 1.25, v.dist / v.along(l.place))), 0.8 * v.dist)
      l.fx.nearCut.value = Math.max(this.front ? front * close : 0, wall, clear) / l.foot.scale
      if (wide) l.fx.wide.value.set(l.fx.wide.value.x, smooth(0, 1, l.grown), lerp(lerp(wide.alone, wide.low, smooth(0, 0.6, l.open)), wide.top, smooth(0, 1, l.grown)), this.front ? wide.aside * smooth(0, 0.6, close) : 0)
      if (isActive && scene?.setting === 'indoor') U.uGround.value.copy(l.ground).multiplyScalar(0.82)
      // Beside a scan the light of its photograph falls on the land as well.
      const met = close * smooth(0.1, 0.7, t)
      if (met > beside.scan) {
        beside.scan = met * (metric ? 1 : 0.7)
        // Against the plain paving of the map, brightness left out.
        const c = l.ground
        const g = c.dot(GREY) || 1
        beside.ground.set((c.x / g) * 0.92, (c.y / g) * 0.98, (c.z / g) * 1.08).clampScalar(0.85, 1.2)
      }
      l.fx.mist.value = metric ? beside.mist : 0
      l.fx.veil.value.copy(U.uAir.value[1]).multiplyScalar(0.8)
      l.fx.t.value = t
      // "Show only up to" of a place. A scan with a patch of ground ends where that does, see trimmed().
      const reach = scene?.clean?.reach
      const ball = ballOf(scene)
      this.wrap(l, ball)
      l.fx.crop.value = ball ? (metric ? 1e4 : 1) : metric ? (reach && !l.raw ? reach / R : 1e4) : wide ? 1 : reach ? Math.min(1, reach / R) : 1
      l.fx.look.value.set(...look)
      l.fx.bulk.value.set(...largest(scene)).divideScalar(scene?.clean?.largest ? l.foot.scale : 1)
      l.fx.wash.value = scene?.clean?.haze ?? 0
      const soft = this.fog && scene?.setting !== 'indoor' ? fogOf(scene) * l.form * (1 - smooth(700, 2600, aside)) * (1 - smooth(5000, 14000, v.dist)) : 0
      // It lies where it lay as the walk came by, also for whoever steps closer.
      const deep = Math.max(v.dist, v.full(l.place), 20)
      if (soft > murk.x) scene?.look?.sight ? murk.set(soft, 0.27 * scene.look.sight, 0.73 * scene.look.sight) : murk.set(soft, 0.75 * deep, 2 * deep)
      if (isActive && v.focus?.fog && this.fog && scene?.setting !== 'indoor' && !said(scene, 'fog')) air = { much: v.focus.fog * l.form, rim: 1.6 * Math.max(1.5 * l.piece.edge, wide?.mean ?? 0) }
      l.fx.tint.value.copy(v.tint).lerp(WHITE, 0.8 * close * beside.dawn)
      // Slope of the land across the footprint, turned into splat space: a small capture leans with the hillside.
      const g = l.fx.slope.value.set(0, 0, 0)
      if (!metric) {
        const e = Math.max(R * 0.6, 2)
        g.set((v.ground(mid.x + e, mid.z) - v.ground(mid.x - e, mid.z)) / (2 * e), 0, (v.ground(mid.x, mid.z + e) - v.ground(mid.x, mid.z - e)) / (2 * e))
        g.multiplyScalar(U.uExag.value).applyQuaternion(l.foot.rotation.clone().invert())
      }
      // Water lies level, so what holds it does not lean with the hillside.
      l.fx.lean.value = metric || block || waters.list(l.place).length ? 0 : 1
      if (waters.update(l.place, l, t, l.fx.tint.value)) l.settled = ''
      l.fx.dusk.value = 1 - 0.85 * close
      if (l.room) this.rooms.show(l.place, wanted ? stands : t, l.group.position, v.eye, { tint: l.fx.tint.value, look: l.fx.look.value, dusk: l.fx.dusk.value }, l.ground, v.full(l.place), this.hall?.state(l.place), Math.min(t, this.drawn(l, drawn)))
      const state_ = this.rooms.states.get(l.place.id)
      if (l.fx.cut) l.fx.cut.value = state_?.cut ?? 1e3
      if (l.fx.grown) l.fx.grown.value = state_?.grown ?? 1e3
      if (l.fx.bound) {
        // A ball cuts the points by itself.
        l.fx.bound.value.set(...((!ball && this.rooms.bound(l.place)) || ([0, 0, 0] as const)))
      }
      if (block && state_ && t > 0 && state_.cut < 1e3 && state_.out < 1.5) {
        const y = l.group.position.y + (state_.cut + 0.05) * (scene?.shift?.size ?? 1) * U.uExag.value
        if (y < lid.x) lid.set(y, 9)
      }
      landColour(l.fx.land.value, this.terrain.toneAt(mid.x, mid.z), l.ground, l.fx.tint.value)
      this.lay(l, v.dist)
      if ((close > 0 || wall > 0 || (l.room && t > 0)) && l.mesh) {
        l.group.updateWorldMatrix(true, true)
        l.mesh.worldToLocal(l.fx.eye.value.copy(v.eye))
        this.aim(l, this.walked?.look ?? { x: v.fx - v.ox, z: v.fz - v.oz }, { x: v.ox, z: v.oz })
      } else l.fx.eye.value.set(0, 0, 1e6)
      // A drone scan has nothing but blurs for whoever stands at a phone scan next to it, and what it has of that spot the phone saw better.
      // Not for a room: there the drone scan is the building itself (see above).
      const guest = metric && !isActive && l.mesh && active ? this.live.get(active) : undefined
      if (guest && !guest.foot.metric && guest.place.scene?.setting !== 'indoor' && v.near > 0) {
        l.group.updateWorldMatrix(true, true)
        const g = l.fx.gap.value
        const at = l.mesh!.worldToLocal(new THREE.Vector3(guest.place.x + guest.piece.x - v.ox, l.group.position.y, guest.place.z + guest.piece.z - v.oz))
        g.set(at.x, at.y, at.z, smooth(0, 0.8, v.near) * Math.max(1.3 * Math.min(v.dist, 2 * v.full(guest.place)), (guest.wide?.mean ?? 0) * guest.open))
      } else l.fx.gap.value.w = 0
      const e = l.fx.eye.value
      const land = l.fx.land.value
      const state = t <= 0 ? 'hidden' : `${l.fx.tint.value.x.toFixed(2)},${l.fx.tint.value.z.toFixed(2)}|${land.x.toFixed(2)},${land.y.toFixed(2)}|${g.x.toFixed(3)},${g.z.toFixed(3)}|${t.toFixed(4)}|${l.fx.flow.value.x.toFixed(2)},${l.fx.flow.value.y.toFixed(3)},${l.fx.flow.value.z.toFixed(2)}|${close.toFixed(2)}|${l.fx.mist.value.toFixed(2)}|${e.x.toFixed(1)},${e.y.toFixed(1)},${e.z.toFixed(1)}|${look}|${l.fx.crop.value.toFixed(3)}|${l.fx.bulk.value.y.toFixed(3)}|${l.fx.wash.value}|${l.fx.present.value.toFixed(2)}|${l.fx.nearCut.value.toFixed(2)}|${l.fx.subject.value.w && l.fx.subject.value.toArray().map((v) => v.toFixed(2))}|${l.fx.move.value}${wide ? `|${l.fx.wide.value.toArray().map((v) => v.toFixed(2))}|${l.fx.grow.value.toFixed(3)}` : `|${l.fx.gap.value.w.toFixed(2)}`}|${l.fx.cut?.value.toFixed(2)},${l.fx.grown?.value.toFixed(2)},${l.fx.bound?.value.toArray().map((v) => v.toFixed(2))}|${ball ? [...ball.c, ball.r].map((v) => v.toFixed(3)) : ''}|${l.foot.scale}`
      if (l.mesh && state !== l.settled) {
        l.settled = state
        l.mesh.updateVersion()
        if (l.room) l.sent = [...l.sent.slice(-40), [l.mesh.version, t]]
      }
      // A house of its own stands around it: the land is that before the house, and whose place it takes is said there (house.ts).
      if (block || overOf(l.place)) continue
      if (this.clear && room < PLACE_SLOTS) this.plan(l, room)
      // Houses make room for the ground of the scan itself, and for nothing more.
      if (!metric) this.grounds.push(wide ? { x: mid.x, z: mid.z, r: 0, on: +(t > 0.1), spots: l.rim && this.plotOf(l, wide), open: l.open, room: scene?.setting === 'indoor' } : { x: mid.x, z: mid.z, r: R, on: +(t > 0.1) })
      if (this.clear && room < PLACE_SLOTS) this.clear[room++].set(mid.x - v.ox, mid.z - v.oz, metric ? R * 1.25 : R, smooth(0.05, 0.45, t))
      if (slot < PLACE_SLOTS && !metric) {
        // Two more: this one lends the land its ground by a patch, and only the line of the path has to know of it.
        U.uPlace.value[slot].set(mid.x - v.ox, mid.z - v.oz, wide ? R + (Math.max(R, wide.mean * 0.9) - R) * l.open : R, smooth(0, 0.3, t) + (wide ? 2 : 0))
        U.uPlaceColor.value[slot].copy(l.ground)
        slot++
      }
    }
    // A room that one comes to before anything of its scan has: it stands all the same, or the land would be seen through it. So do all rooms of a house
    // that has opened, with a picture of what is in them on their floors.
    const { by } = v
    const others = this.hall?.opened() ?? []
    for (const p of by && roomOf(by) && !others.includes(by) ? [by, ...others] : others) {
      if (this.live.has(p.id)) continue
      const [x, z, close] = [p.x, p.z, active === p.id ? v.near : 0]
      const stands = Math.min(risen(v.full(p), v.dist, Math.hypot(x - v.fx, z - v.fz)), entered(p, v.full(p), v.dist, v.fx, v.fz))
      const look = gradeOf(p.scene)
      this.rooms.show(p, stands, new THREE.Vector3(x - v.ox, this.base(p) * U.uExag.value, z - v.oz), v.eye, { tint: v.tint.clone().lerp(WHITE, 0.8 * close * beside.dawn), look: new THREE.Vector4(...look), dusk: 1 - 0.85 * close }, new THREE.Vector3(...graded(this.foot(p).color.toArray(), look)), v.full(p), this.hall?.state(p), 0)
    }
    this.hall?.dress(this.rooms)
    for (const id of want) { const p = this.places.find((q) => q.id === id); if (p) this.rooms.fetch(p) }
    // The fog of a low view begins behind what is looked at and is full where the scan ends, so that its torn rim lies in the air of the
    // land. A fog that was chosen for a scan nearby is left as it is, as far as it is the thicker one.
    if (air && air.much > murk.x) {
      const k = 1 - murk.x / air.much
      murk.set(air.much, murk.y + (v.focus!.dist + v.focus!.half - murk.y) * k, murk.z + (air.rim - murk.z) * k)
    }
    if (this.clear) for (; room < PLACE_SLOTS; room++) this.clear[room].w = 0
    for (; slot < PLACE_SLOTS; slot++) U.uPlace.value[slot].w = 0
  }

  /** How far the points of a scan are there in the picture itself, which follows some moments after what they are told: until then a picture lies on the floor. */
  private drawn(l: Live, all: SplatAccumulator['mapping']) {
    const q = l.mesh && all.find((m) => m.node === l.mesh)
    if (!q) return 0
    return (l.sent.filter(([v]) => v <= q.version).pop()?.[1] ?? 0) * smooth(500, 4000, q.count)
  }

  /** Two drone scans can show the same ground: 0027 reaches over all of 0030, 150 m further. Each has its own height and its own torn rim, so the
   *  land of one lay over the points of the other. Only one of them stands: the one somebody has opened, on the walk the one that is nearer.
   *  It goes by what is shown of them: cut by their spheres those two end before they meet, so on the walk both stand, and in the studio, which can show all
   *  of them, one steps aside. Gives those that step aside. The other has to be here first. */
  private crowd(active: string | undefined, v: { fx: number; fz: number }) {
    const out = new Set<Live>()
    const all = [...this.live.values()].filter((l) => l.foot.metric && l.plan && l.ready)
    const away = (l: Live) => Math.hypot(l.place.x + l.piece.x - v.fx, l.place.z + l.piece.z - v.fz) * (l.behind > 0.5 ? 1.15 : 1)
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) if (this.over(a, b) || this.over(b, a)) out.add(a.place.id === active || (b.place.id !== active && away(a) <= away(b)) ? b : a)
    })
    return out
  }
  /** Does the ground of one drone scan reach into what is shown of another? */
  private over(a: Live, b: Live) {
    const m = a.plan!, n = (a.fx.mask.value.image as { width: number }).width
    const cell = this.info[a.place.splat!.url]?.patch?.cell ?? 4
    for (let k = 0; k < 9; k++) {
      const r = k ? 0.7 * b.piece.edge : 0
      const i = Math.floor((b.place.x + b.piece.x + r * Math.cos(k * 0.785) - a.place.x) / cell + n / 2)
      const j = Math.floor((b.place.z + b.piece.z + r * Math.sin(k * 0.785) - a.place.z) / cell + n / 2)
      if (i >= 0 && j >= 0 && i < n && j < n && m[(j * n + i) * 4 + 3] > 128) return true
    }
    return false
  }

  /** How much of the height of the picture a scan fills. */
  private share(p: PlaceNode, v: { ox: number; oz: number; eye: THREE.Vector3; tall: number }) {
    const h = this.live.get(p.id)?.group.position.y ?? this.terrain.survey(p.x, p.z) * U.uExag.value
    return this.pieceOf(p).edge / (Math.hypot(p.x - v.ox - v.eye.x, h - v.eye.y, p.z - v.oz - v.eye.z) * v.tall)
  }

  /** Gives the towns the ground plan of a metric scan, in the same slot as the room it takes. */
  private plan(l: Live, slot: number) {
    const plan = l.foot.metric ? l.plan : undefined
    const ready = !!plan && (l.fx.mask.value.image as { width: number }).width === HOLE
    U.uHole.value[slot] = ready ? (this.info[l.place.splat!.url]!.patch!.cell * HOLE) / 2 : 0
    if (!ready || this.plans[slot] === l.place.id) return
    this.plans[slot] = l.place.id
    const layer = U.uHoles.value.image.data as Uint8Array
    // A house goes when its middle comes within 8 m of the scan's ground: about half a house.
    for (let z = 0, i = slot * HOLE * HOLE; z < HOLE; z++)
      for (let x = 0; x < HOLE; x++, i++) {
        layer[i] = 0
        for (let b = Math.max(0, z - 2); b <= Math.min(HOLE - 1, z + 2); b++)
          for (let a = Math.max(0, x - 2); a <= Math.min(HOLE - 1, x + 2); a++) layer[i] = Math.max(layer[i], plan![(b * HOLE + a) * 4 + 3])
      }
    U.uHoles.value.needsUpdate = true
  }

  /** Lays the light of the path through a scan: in on one side as you arrive, out on the other as you go. */
  private lay(l: Live, dist: number) {
    const { place: p, foot: f, fx } = l
    const r = walk.route
    if (!r) return
    const through = walk.through(p)
    if (!f.metric) {
      const span = Math.max(12, f.radius)
      const a = r.at(p.pass - span)
      const b = r.at(p.pass + span)
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1
      const [tx, tz] = [(b.x - a.x) / len, (b.z - a.z) / len]
      const [ox, oz] = [f.offset.x - (p.nearest[0] - p.x), f.offset.z - (p.nearest[1] - p.z)]
      const back = f.rotation.clone().invert()
      const set4 = (v: THREE.Vector4, x: number, z: number) => {
        const n = new THREE.Vector3(x, 0, z).applyQuaternion(back).multiplyScalar(f.scale)
        v.set(n.x, n.y, n.z, ox * x + oz * z)
      }
      set4(fx.across.value, -tz, tx)
      set4(fx.along.value, tx, tz)
    }
    const reach = f.radius * 1.3
    const day = U.uDay.value
    fx.glow.value.set(1 - 0.08 * day, 0.62 - 0.12 * day, 0.28 - 0.04 * day)
    fx.flow.value.set(
      reach * (2 * (0.5 * smooth(0, 0.3, through) + 0.5 * smooth(0.7, 1, through)) - 1),
      // Close by, the photograph is left alone but for a trace; far off, a small scene must not look on fire.
      (f.metric ? 0.8 : 0.72 - 0.5 * smooth(350, 1500, dist)) * (1 - 0.92 * (1 - smooth(1.6, 5, dist / f.entry))),
      Math.max(f.metric ? 1.1 : 0.7, 0.0034 * dist),
      through < 0.5 ? 1 : -1,
    )
  }

  /** A room on the walk counts as standing when its house does. */
  formOf = (id: string) => {
    const l = this.live.get(id)
    const house = l && get().mode !== 'place' && !wayOf(l.place.scene) ? this.houses(l.place) : undefined
    return (house ? this.live.get(house.id) : l)?.form ?? 0
  }
  /** What was chosen for its height and is not in its ground yet: that is laid again only when nobody drags. */
  private raise = (l: Live) => (l.place.scene?.shift?.up ?? 0) - (l.up ?? 0)
  /** Ground height under a place, which a capture stands on. */
  base = (p: PlaceNode) => {
    const floor = this.hall?.seat(p)
    if (floor !== undefined) return floor
    const up = p.scene?.shift?.up ?? 0
    const l = this.live.get(p.id)
    if (this.foot(p).metric || l?.wide || this.stood.has(p.id)) {
      const own = this.terrain.baseOf(p.id)
      return own !== undefined ? own + (l ? this.raise(l) : 0) : this.stood.get(p.id) ?? this.terrain.height(p.x, p.z) + up
    }
    // A small one stands on the land under its middle.
    const { x, z } = this.pieceOf(p)
    return this.terrain.height(p.x + x, p.z + z) + up
  }

  dispose() {
    for (const l of [...this.live.values()]) this.drop(l)
    this.rooms.dispose()
    this.hall?.dispose()
    this.spark.dispose()
  }
}
