import { type PagedSplatsFetcher, SparkRenderer, SplatAccumulator, SplatFileType, SplatMesh, PagedSplats, dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { HttpError, ask, file, final, later, patient } from '../net'
import { inflate } from './inflate'
import type { Terrain } from './terrain'
import { DATA_BASE, DEFAULT_METRES_PER_UNIT, DEFAULT_ROTATION, MAX_LIVE, MAX_PREVIEWS, REDUCED_MOTION, PHONE, SPLAT_BLOCKS, SPLAT_BUDGET, splatUrl } from '../config'
import type { PlaceNode, Route, SplatInfo } from '../journey'
import { get, set } from '../store'
import { GRADED, coming, gradeOf, graded, largest } from './setup'
import { carried, turnPatch, turned } from './shift'
import { GLSL, HOLE, PLACE_SLOTS, U, near as beside } from './shared'
import { REACH, seen } from './seats'
import { gaps, pieceOf } from './shapes'
import { trimmed } from './shown'
import { smooth } from './way'
import { waters } from './water/waters'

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

/** For every cell of a metric capture's patch: height of its ground, and where the path runs across it. */
function survey(p: PlaceNode, data: Uint8Array, n: number, cell: number) {
  const out = new Uint16Array(n * n * 4)
  const half = THREE.DataUtils.toHalfFloat
  const view = new DataView(data.buffer, data.byteOffset)
  const r = walk.route
  const reach = (n * cell) / 2 + 60
  const seg: number[] = []
  if (r)
    for (let i = r.index(Math.max(0, p.s - 1200)); i < r.s.length - 1 && r.s[i] < p.s + 1200; i++)
      if (Math.hypot(r.x[i] - p.x, r.z[i] - p.z) < reach * 1.5) seg.push(i)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = p.x + (i + 0.5 - n / 2) * cell
      const z = p.z + (j + 0.5 - n / 2) * cell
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
        along = r!.s[k] + (r!.s[k + 1] - r!.s[k]) * t - p.s
      }
      const d = Math.min(2000, Math.sqrt(best))
      // The side matters: between two cells the line runs through zero, however coarse they are.
      out.set([view.getInt16((n * n * 2 + j * n + i) * 2, true) / 100, d * side, along, d].map((v) => half(v)), (j * n + i) * 4)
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

/** A scan surfaces from the land like a memory. Its points first lie on the ground in the colour of the
 *  ground; then a wave runs outwards from the path, and behind it they rise to where they belong and
 *  take on the colours of the photograph. Everything follows from `t`, so it runs backwards just as well. */
function emergence(f: Footing, patch?: { size: number }) {
  /** Ground colour and cover of a metric capture; its points end where the cover does. */
  const mask = dyno.dynoSampler2D(pixel('byte'))
  const field = dyno.dynoSampler2D(pixel('half'))
  /** Rows turn splat space into metres east and south of the place, as a 0..1 position in the mask. */
  const back = f.rotation.clone().invert()
  const size = patch?.size ?? 1
  const uAxis = dyno.dynoVec3(new THREE.Vector3(1, 0, 0).applyQuaternion(back).multiplyScalar(f.scale / size))
  const vAxis = dyno.dynoVec3(new THREE.Vector3(0, 0, 1).applyQuaternion(back).multiplyScalar(f.scale / size))
  const uv0 = dyno.dynoVec3(new THREE.Vector3(f.offset.x / size + 0.5, f.offset.z / size + 0.5, patch ? 1 : 0))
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
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, t: 'float', crop: 'float', dusk: 'float', move: 'float', eye: 'vec3', origin: 'vec3', up: 'vec3', R: 'float', tint: 'vec3', slope: 'vec3', lean: 'float', nearCut: 'float', top: 'float', floor_: 'float', mist: 'float', veil: 'vec3', mask: 'sampler2D', field: 'sampler2D', uAxis: 'vec3', vAxis: 'vec3', uv0: 'vec3', across: 'vec4', along: 'vec4', flow: 'vec4', glow: 'vec3', seat: 'vec3', land: 'vec3', look: 'vec4', bulk: 'vec2', wash: 'float', melt: 'float', sitter: 'vec4', present: 'float' },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [
        GRADED,
        dyno.unindent(`
          vec3 caminoHash(int i) {
            vec3 p = fract(vec3(float(i & 65535), float((i >> 8) & 65535), float((i * 7919) & 65535)) * vec3(0.1031, 0.1030, 0.0973));
            p += dot(p, p.yxz + 33.33);
            return fract((p.xxy + p.yxx) * p.zyx);
          }`),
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
          bool metric = ${i.uv0}.z > 0.5;
          vec3 c = graded(${i.gsplat}.rgba.rgb, ${i.look});
          float lum = dot(c, vec3(0.3, 0.55, 0.15));

          // Where this point would lie on the ground, how far it stands above it, and how near the path it is.
          vec2 uv = vec2(0.0);
          float cover = 1.0, above, beside, ahead;
          vec3 ground = ${i.land} * (0.74 + 0.52 * lum);
          if (metric) {
            uv = vec2(dot(at, ${i.uAxis}), dot(at, ${i.vAxis})) + ${i.uv0}.xy;
            vec4 own = texture(${i.mask}, clamp(uv, 0.0, 1.0));
            vec4 path = texture(${i.field}, clamp(uv, 0.0, 1.0));
            cover = own.a;
            ground = graded(own.rgb, ${i.look}) * ${i.tint} * (0.88 + 0.24 * lum);
            above = dot(at, ${i.up}) - (path.x + 0.15 - ${i.seat}.y) / ${i.seat}.x;
            beside = max(abs(path.y), path.w - 3.0);
            ahead = path.z;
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
          float hill = metric ? 0.0 : dot(rel, ${i.slope}) * mix(1.0, ${i.lean}, k);
          ${o.gsplat}.center = at + (hill - above * (1.0 - k)) * ${i.up};
          // Long blurred points at the trimmed edge would stick out of a small scene like blades.
          float cap = metric ? mix(0.010, 0.07, smoothstep(0.55, 0.98, cover)) : mix(0.09, 0.022, smoothstep(0.45, 1.0, rr));
          vec3 full = min(${i.gsplat}.scales, vec3(cap * ${i.R}));
          ${o.gsplat}.scales = mix(min(full, vec3(0.025 * ${i.R})) * 0.8, full, k);

          vec3 evening = mix(vec3(lum), c, 0.92) * ${i.tint};
          c = mix(c, evening, ${i.dusk});
          c = mix(ground, c, smoothstep(0.20, 0.95, a));
          // The crest of the wave carries a little of the light of the path.
          c += ${i.glow} * 0.16 * pow(4.0 * a * (1.0 - a), 2.0) * ${i.dusk};
          // And the path itself runs on over the ground of the scan.
          float low = metric ? 1.0 - smoothstep(0.8, 3.0, abs(above) * k * ${i.seat}.x) : 1.0 - smoothstep(0.05, 0.14, abs(hgt) * k / ${i.R});
          float w = beside / ${i.flow}.z;
          float lit = (exp(-w * w) * 0.8 + exp(-w * 0.55) * 0.2) * low;
          lit *= mix(0.35, 1.0, smoothstep(${i.flow}.x + 0.12 * metres, ${i.flow}.x - 0.12 * metres, ahead));
          lit *= ${i.flow}.y;
          c = c * mix(vec3(1.0), vec3(1.12, 0.92, 0.70), lit) + ${i.glow} * lit * 0.42;
          ${o.gsplat}.rgba.rgb = c;

          float alpha = ${i.gsplat}.rgba.a * mix(${i.t}, seen, ${i.move});
          // A small capture is a piece of ground with what stands on it. It ends in clumps and then in single dabs.
          float q = max(length(lat), hgt * 0.45) / (${i.R} * ${i.crop});
          alpha *= 1.0 - smoothstep(0.80, 0.98, q + (rnd.y - 0.5) * 0.42);
          // What stands between the eye and the subject stays out of the way.
          if (${i.nearCut} > 0.0) alpha *= smoothstep(${i.nearCut} * 0.75, ${i.nearCut} * 1.2, distance(${o.gsplat}.center, ${i.eye}));
          if (!metric) {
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
          if (${i.sitter}.w > 0.0 && ${i.present} < 1.0) {
            vec3 off = (at - ${i.sitter}.xyz) * ${i.seat}.x;
            float up_ = dot(off, ${i.up});
            float him = (1.0 - smoothstep(${i.sitter}.w * 0.85, ${i.sitter}.w, length(off - up_ * ${i.up}))) * smoothstep(-0.72, -0.62, up_) * (1.0 - smoothstep(0.85, 0.95, up_));
            alpha *= 1.0 - him * (1.0 - ${i.present});
          }
          // Points right in front of the eye would be a blur across the whole view.
          alpha *= smoothstep(0.25, 1.0, distance(${o.gsplat}.center, ${i.eye}) * ${i.uv0}.z * -0.75 + distance(${o.gsplat}.center, ${i.eye}));
          ${o.gsplat}.rgba.a = alpha;
        `),
    })
    return { gsplat: d.apply({ gsplat, t, crop, dusk, move, eye, origin, up, R: radius, tint, slope, lean, nearCut, top, floor_: floor, mist, veil, mask, field, uAxis, vAxis, uv0, across, along, flow, glow, seat, land, look, bulk, wash, melt, sitter, present }).gsplat }
  })
  /** The scan was turned or made larger by hand, or another part of it is shown. laid: its ground too, which follows a little later. */
  const stand = (f: Footing, laid: boolean) => {
    origin.value.copy(f.origin)
    up.value.copy(f.up)
    radius.value = f.unitRadius
    seat.value.set(f.scale, f.offset.y, seat.value.z)
    if (!laid) return
    const back = f.rotation.clone().invert()
    uAxis.value.set(1, 0, 0).applyQuaternion(back).multiplyScalar(f.scale / size)
    vAxis.value.set(0, 0, 1).applyQuaternion(back).multiplyScalar(f.scale / size)
    uv0.value.set(f.offset.x / size + 0.5, f.offset.z / size + 0.5, uv0.value.z)
  }
  return { stand, modifier, mask, field, across, along, flow, glow, seat, land, tint, slope, lean, nearCut, top, floor, mist, veil, t, crop, dusk, eye, look, bulk, wash, melt, sitter, present, move }
}

const WHITE = new THREE.Vector3(1, 1, 1)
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
}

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
  grounds: { x: number; z: number; r: number; on: number }[] = []
  spark: SparkRenderer
  live = new Map<string, Live>()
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

  constructor(gl: THREE.WebGLRenderer, private terrain: Terrain, private places: PlaceNode[], private info: Record<string, SplatInfo>) {
    // One pool of blocks for all streamed scans. A scan has 11 of them, of 65536 points each.
    this.spark = new SparkRenderer({ renderer: gl, lodSplatCount: SPLAT_BUDGET, maxStdDev: Math.sqrt(6.5), maxPagedSplats: SPLAT_BLOCKS * 65536, blurAmount: 0.1, extraUniforms: U })
    this.mistify(this.spark.material)
    this.spark.renderOrder = 4
    waters.know(places)
    this.group.add(this.spark)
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
      vRgba = rgba;`],
    ]
    if (swaps.some(([at]) => m.vertexShader.split(at).length !== 2)) return console.warn('Spark has changed: no soft fog on scans')
    for (const [at, to] of swaps) m.vertexShader = m.vertexShader.replace(at, () => to)
  }

  /** The part of a scan that stands in the map. */
  pieceOf = (p: PlaceNode) => pieceOf(p, p.splat && this.info[p.splat.url])
  /** The drone scan of the building that an indoor scan was taken in. Both stand in the same spot, so only one of them is drawn. */
  private houses(p: PlaceNode) {
    if (p.scene?.setting !== 'indoor') return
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

  private async load(p: PlaceNode) {
    const foot = this.foot(p)
    const patch = this.info[p.splat!.url]?.patch
    const fx = emergence(foot, foot.metric && patch ? { size: patch.n * patch.cell } : undefined)
    const group = new THREE.Group()
    const l: Live = { place: p, foot, piece: this.pieceOf(p), group, fx, abort: new AbortController(), shaders: new Set(), ready: false, form: 0, slow: 0, land: 0, held: walk.on ? 1 : 0, idle: 0, stay: 0, settled: '', ground: foot.color.clone() }
    fx.melt.value = 1
    this.seat(l)
    this.live.set(p.id, l)
    this.group.add(group)
    const report = (v: number) => set((s) => ({ loading: { ...s.loading, [p.id]: v } }))
    try {
      await waters.ready
      // Whoever draws this scan another way (the studio) starts from here, so the old water stays away there too.
      fx.modifier = waters.hide(p, foot, fx.modifier)
      // A version that is not on the site yet is given by its address. The streamed file belongs to the published one.
      const own = p.splat!.source === 'run'
      const pieces = new Pieces(splatUrl(`${p.id}.rad`))
      const [streams, packed] = await Promise.all([!own && pieces.exists(l.abort.signal), foot.metric && patch ? file(patch.url ?? `${DATA_BASE}patches/${encodeURIComponent(p.id)}.bin`, l.abort.signal) : undefined])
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
        l.mesh = new SplatMesh({ paged, objectModifier: fx.modifier })
        report(0.3)
      } else {
        const url = p.splat!.url
        const fileBytes = await patient(() => original(splatUrl(url), l.abort.signal, this.info[url]?.bytes || 15e6, report), l.abort.signal)
        if (l.abort.signal.aborted) return
        l.mesh = new SplatMesh({ fileBytes, fileType: /\.sog$/.test(url) ? SplatFileType.PCSOGSZIP : SplatFileType.SPZ, lod: !(own && PHONE), ...(own && !PHONE && { nonLod: true }), objectModifier: fx.modifier })
      }
      await l.mesh.initialized
      if (l.abort.signal.aborted) return
      l.mesh.quaternion.copy(foot.rotation)
      l.mesh.scale.setScalar(foot.scale)
      l.mesh.position.copy(foot.offset)
      group.add(l.mesh)
    } catch (e) {
      if (l.abort.signal.aborted) return
      console.warn('could not load', p.name, e)
      set((s) => ({ failed: { ...s.failed, [p.id]: true } }))
      this.drop(l)
      if (!final(e)) void later(15000).then(() => set((s) => ({ failed: { ...s.failed, [p.id]: false } })))
    }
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
    const data = waters.sink(p, trimmed(all, patch, { ...p.scene?.clean, reach: p.scene?.clean?.reach ?? REACH[p.id] }), patch)
    const tide = waters.tide(p)
    l.up = p.scene?.shift?.up ?? 0
    const cover = new THREE.DataTexture(data.slice(0, patch.n * patch.n * 4), patch.n, patch.n)
    cover.magFilter = cover.minFilter = THREE.LinearFilter
    cover.needsUpdate = true
    fx.mask.value.dispose()
    fx.mask.value = cover
    this.terrain.addPatch(p.id, p.x, p.z, data, patch.cell, patch.n, { tide, up: l.up, whole: all, follow: tide !== undefined })
  }
  /** A scan was moved, turned or made larger by hand, or another part of it is to be shown. Its ground follows with relay(). */
  reseat(id: string) {
    this.feet.delete(id)
    const l = this.live.get(id)
    if (!l) return
    const f = (l.foot = this.foot(l.place))
    l.piece = this.pieceOf(l.place)
    this.seat(l)
    l.fx.stand(f, !l.raw)
    l.mesh?.quaternion.copy(f.rotation)
    l.mesh?.scale.setScalar(f.scale)
    l.mesh?.position.copy(f.offset)
    l.settled = ''
  }
  /** "Show only up to" of a place has changed, or the scan was moved: lay its ground again, without fetching anything. */
  relay(id: string) {
    const l = this.live.get(id)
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
    const base = l?.foot.metric ? this.terrain.baseOf(id) : undefined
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

  /** v.near: how near the camera is to the scan it is at; v.full: from how far each scan is looked at. */
  update(dt: number, v: { fx: number; fz: number; dist: number; ox: number; oz: number; speed: number; ground: (x: number, z: number) => number; near: number; full: (p: PlaceNode) => number; eye: THREE.Vector3; /** Half the height of the picture, one metre before the eye. */ tall: number; tint: THREE.Vector3; ahead?: string }) {
    const { active, failed, mode } = get()
    this.cooldown -= dt
    // On the walk a room is seen from outside, as the drone saw its house. Whoever looks closer goes in, and the house steps away.
    const here = active ? this.places.find((p) => p.id === active) : undefined
    const house = here && this.houses(here)
    const inside = mode === 'place' ? house : undefined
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
    // Once the picture stands, the next one along the way is fetched.
    if (v.ahead && !failed[v.ahead]) want.add(v.ahead)
    for (const id of near) if (want.size < MAX_PREVIEWS + (active ? 1 : 0)) want.add(id)

    for (const id of want) {
      if (this.live.has(id) || failed[id]) continue
      const p = this.places.find((q) => q.id === id)
      if (!p?.splat) continue
      if (id !== active && id !== house?.id && (v.speed > 6000 || this.cooldown > 0 || this.live.size >= MAX_LIVE)) continue
      if (this.live.size >= MAX_LIVE) {
        const victim = [...this.live.values()].find((l) => !want.has(l.place.id))
        if (victim) this.drop(victim)
      }
      this.cooldown = 0.35
      void this.load(p)
    }

    let slot = 0
    let room = 0
    this.grounds.length = 0
    beside.scan = 0
    const murk = U.uMurk.value.setX(0)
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
      const aloof = l.place === inside || (!(mode === 'place' && l.place === here) && !!this.houses(l.place))
      const target = l.ready && wanted && !aloof ? 1 : 0
      const { seconds, style } = l.place.scene?.come ?? {}
      const rate = target > l.form ? 1 / 2.4 : 1 / 1.6
      l.fx.move.value = REDUCED_MOTION || style === 'fade' ? 0 : 1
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
      const isActive = active === l.place.id
      let up = risen(v.full(l.place), v.dist, aside)
      if (walk.on) up = coming(scene, walk.s - l.place.s) ?? up
      const rise = REDUCED_MOTION ? 1 : 1 + (up - 1) * smooth(0, 1, l.held)
      let t = Math.min(l.form, rise)
      // However fast somebody walks, it takes the time it was given.
      if (seconds && !REDUCED_MOTION) t = l.slow = t > l.slow ? Math.min(t, l.slow + dt / seconds) : Math.max(t, l.slow - dt / seconds)
      else l.slow = t
      if (metric) {
        // The ground comes first and goes last, at its own pace: every change of it re-lays the path.
        l.land = Math.min(1, Math.max(0, l.land + (t > 0.01 ? dt / 1.1 : -dt / 0.9)))
        this.terrain.setPatch(l.place.id, smooth(0, 1, l.land), look)
      }
      l.ground.fromArray(graded(l.foot.color.toArray(), look))
      const R = l.foot.radius
      const mid = metric ? { x, z } : { x: x + l.piece.x, z: z + l.piece.z }
      const h = metric ? (this.terrain.baseOf(l.place.id) ?? this.terrain.survey(x, z)) + this.raise(l) : v.ground(mid.x, mid.z) + (scene?.shift?.up ?? 0)
      l.group.position.set(x - v.ox, h * U.uExag.value, z - v.oz)
      // A streamed scan stays in the scene while nothing of it shows: only then are its blocks fetched.
      l.group.visible = t > 0 || !!l.mesh?.paged
      if (l.mesh?.generator) l.shaders.add(l.mesh.generator)
      // On phones the scan you are at gets most of the points.
      if (l.mesh) l.mesh.lodScale = PHONE && active && !isActive ? 0.3 : 1
      const close = isActive ? v.near : 0
      const { top, floor, front } = gaps(l.place)
      l.fx.top.value = top
      l.fx.floor.value = floor
      l.fx.nearCut.value = this.front ? (front / l.foot.scale) * close : 0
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
      l.fx.crop.value = metric ? (reach && !l.raw ? reach / R : 1e4) : reach ? Math.min(1, reach / R) : 1
      l.fx.look.value.set(...look)
      l.fx.bulk.value.set(...largest(scene)).divideScalar(scene?.clean?.largest ? l.foot.scale : 1)
      l.fx.wash.value = scene?.clean?.haze ?? 0
      const soft = this.fog && scene?.setting !== 'indoor' ? (scene?.look?.haze ?? 0) * l.form * (1 - smooth(700, 2600, aside)) * (1 - smooth(5000, 14000, v.dist)) : 0
      if (soft > murk.x) scene?.look?.sight ? murk.set(soft, 0.27 * scene.look.sight, 0.73 * scene.look.sight) : murk.set(soft, 0.75 * Math.max(v.dist, 20), 2 * Math.max(v.dist, 20))
      l.fx.tint.value.copy(v.tint).lerp(WHITE, 0.8 * close * beside.dawn)
      // Slope of the land across the footprint, turned into splat space: a small capture leans with the hillside.
      const g = l.fx.slope.value.set(0, 0, 0)
      if (!metric) {
        const e = Math.max(R * 0.6, 2)
        g.set((v.ground(mid.x + e, mid.z) - v.ground(mid.x - e, mid.z)) / (2 * e), 0, (v.ground(mid.x, mid.z + e) - v.ground(mid.x, mid.z - e)) / (2 * e))
        g.multiplyScalar(U.uExag.value).applyQuaternion(l.foot.rotation.clone().invert())
      }
      // Water lies level, so what holds it does not lean with the hillside.
      l.fx.lean.value = metric || waters.list(l.place).length ? 0 : 1
      if (waters.update(l.place, l, t, l.fx.tint.value)) l.settled = ''
      l.fx.dusk.value = 1 - 0.85 * close
      landColour(l.fx.land.value, this.terrain.toneAt(mid.x, mid.z), l.ground, l.fx.tint.value)
      this.lay(l, v.dist)
      if (close > 0 && l.mesh) {
        l.group.updateWorldMatrix(true, true)
        l.mesh.worldToLocal(l.fx.eye.value.copy(v.eye))
      } else l.fx.eye.value.set(0, 0, 1e6)
      const e = l.fx.eye.value
      const land = l.fx.land.value
      const state = t <= 0 ? 'hidden' : `${l.fx.tint.value.x.toFixed(2)},${l.fx.tint.value.z.toFixed(2)}|${land.x.toFixed(2)},${land.y.toFixed(2)}|${g.x.toFixed(3)},${g.z.toFixed(3)}|${t.toFixed(4)}|${l.fx.flow.value.x.toFixed(2)},${l.fx.flow.value.y.toFixed(3)},${l.fx.flow.value.z.toFixed(2)}|${close.toFixed(2)}|${l.fx.mist.value.toFixed(2)}|${e.x.toFixed(1)},${e.y.toFixed(1)},${e.z.toFixed(1)}|${look}|${l.fx.crop.value.toFixed(3)}|${l.fx.bulk.value.y.toFixed(3)}|${l.fx.wash.value}|${l.fx.present.value.toFixed(2)}|${l.fx.nearCut.value.toFixed(2)}|${l.fx.move.value}`
      if (l.mesh && state !== l.settled) {
        l.settled = state
        l.mesh.updateVersion()
      }
      if (this.clear && room < PLACE_SLOTS) this.plan(l, room)
      // Houses make room for the ground of the scan itself, and for nothing more.
      if (!metric) this.grounds.push({ x: mid.x, z: mid.z, r: R, on: +(t > 0.1) })
      if (this.clear && room < PLACE_SLOTS) this.clear[room++].set(mid.x - v.ox, mid.z - v.oz, metric ? R * 1.25 : R, smooth(0.05, 0.45, t))
      if (slot < PLACE_SLOTS && !metric) {
        U.uPlace.value[slot].set(mid.x - v.ox, mid.z - v.oz, R, smooth(0, 0.3, t))
        U.uPlaceColor.value[slot].copy(l.ground)
        slot++
      }
    }
    if (this.clear) for (; room < PLACE_SLOTS; room++) this.clear[room].w = 0
    for (; slot < PLACE_SLOTS; slot++) U.uPlace.value[slot].w = 0
  }

  /** How much of the height of the picture a scan fills. */
  private share(p: PlaceNode, v: { ox: number; oz: number; eye: THREE.Vector3; tall: number }) {
    const h = this.live.get(p.id)?.group.position.y ?? this.terrain.survey(p.x, p.z) * U.uExag.value
    return this.pieceOf(p).edge / (Math.hypot(p.x - v.ox - v.eye.x, h - v.eye.y, p.z - v.oz - v.eye.z) * v.tall)
  }

  /** Gives the towns the ground plan of a metric scan, in the same slot as the room it takes. */
  private plan(l: Live, slot: number) {
    const m = l.foot.metric ? (l.fx.mask.value.image as { data: Uint8Array; width: number }) : undefined
    const ready = m?.width === HOLE
    U.uHole.value[slot] = ready ? (this.info[l.place.splat!.url]!.patch!.cell * HOLE) / 2 : 0
    if (!ready || this.plans[slot] === l.place.id) return
    this.plans[slot] = l.place.id
    const layer = U.uHoles.value.image.data as Uint8Array
    // A house goes when its middle comes within 8 m of the scan's ground: about half a house.
    for (let z = 0, i = slot * HOLE * HOLE; z < HOLE; z++)
      for (let x = 0; x < HOLE; x++, i++) {
        layer[i] = 0
        for (let b = Math.max(0, z - 2); b <= Math.min(HOLE - 1, z + 2); b++)
          for (let a = Math.max(0, x - 2); a <= Math.min(HOLE - 1, x + 2); a++) layer[i] = Math.max(layer[i], m!.data[(b * HOLE + a) * 4 + 3])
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
      const a = r.at(p.s - span)
      const b = r.at(p.s + span)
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
    const house = l && get().mode !== 'place' ? this.houses(l.place) : undefined
    return (house ? this.live.get(house.id) : l)?.form ?? 0
  }
  /** What was chosen for its height and is not in its ground yet: that is laid again only when nobody drags. */
  private raise = (l: Live) => (l.place.scene?.shift?.up ?? 0) - (l.up ?? 0)
  /** Ground height under a place, which a capture stands on. */
  base = (p: PlaceNode) => {
    const up = p.scene?.shift?.up ?? 0
    if (this.foot(p).metric) {
      const l = this.live.get(p.id)
      const own = this.terrain.baseOf(p.id)
      return own !== undefined ? own + (l ? this.raise(l) : 0) : this.stood.get(p.id) ?? this.terrain.height(p.x, p.z) + up
    }
    // A small one stands on the land under its middle.
    const { x, z } = this.pieceOf(p)
    return this.terrain.height(p.x + x, p.z + z) + up
  }

  dispose() {
    for (const l of [...this.live.values()]) this.drop(l)
    this.spark.dispose()
  }
}
