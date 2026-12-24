import { type PagedSplatsFetcher, SparkRenderer, SplatAccumulator, SplatFileType, SplatMesh, PagedSplats, dyno } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { inflate, type Terrain } from './terrain'
import { DATA_BASE, DEFAULT_METRES_PER_UNIT, DEFAULT_ROTATION, MAX_PREVIEWS, REDUCED_MOTION, PHONE, SPLAT_BUDGET, STANDING_RADIUS, splatUrl } from '../config'
import type { PlaceNode, Route, SplatInfo } from '../journey'
import { get, set } from '../store'
import { PLACE_SLOTS, U } from './shared'

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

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
  /** In splat space: where the capture's ground centre is, which way is up, and its radius. */
  origin: THREE.Vector3
  up: THREE.Vector3
  unitRadius: number
  color: THREE.Vector3
  /** Placed by its transform: true size and position from any distance, and joined to the land. */
  metric: boolean
}

export function footing(place: PlaceNode, info?: SplatInfo): Footing {
  const t = place.transform
  const scale = t?.scale ?? DEFAULT_METRES_PER_UNIT
  const metric = !!t && place.transformCertain !== false
  const upright = new THREE.Quaternion(...(info?.upright ?? [0, 0, 0, 1])).normalize()
  const back = upright.clone().invert()
  const rotation = t?.rotation ? new THREE.Quaternion(...t.rotation).normalize() : new THREE.Quaternion(...DEFAULT_ROTATION).multiply(upright)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation.clone().invert())
  const unitRadius = info ? (metric ? info.radius / scale : info.radius) : 40 / scale
  const origin = metric
    ? new THREE.Vector3(0, info?.ground ?? 0, 0).sub(new THREE.Vector3(...(t.offset ?? [0, 0, 0]))).divideScalar(scale).applyQuaternion(rotation.clone().invert())
    : t?.offset ? new THREE.Vector3(...t.offset).divideScalar(-scale).applyQuaternion(rotation.clone().invert())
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
    entry: place.view?.distance ?? scale * (info?.entry?.dist ?? Math.min(6.5, Math.max(2.6, unitRadius * 0.95))),
    origin,
    up,
    unitRadius,
    color: new THREE.Vector3(...(info?.groundColor ?? [0.36, 0.34, 0.3])),
  }
}

/** A place is drawn larger the further away you are, and reaches true size exactly on arrival. */
export function enlarge(f: Footing, dist: number) {
  if (f.metric || dist <= f.entry) return 1
  const seen = STANDING_RADIUS * Math.pow(f.radius / 6, 0.25) // radius when looked at from 1.7 km
  // Around 250 m, while it rises out of the land, it is given a little more room again.
  const swell = 1 + 0.6 * Math.min(1, 6 / f.radius) * Math.exp(-(Math.log(dist / 250) ** 2) / 1.28)
  return swell * Math.max(1, Math.pow(dist / f.entry, Math.log(seen / f.radius) / Math.log(1700 / f.entry)))
}

/** What the scans need to know about the walk. Filled in by the rig. */
export const walk: {
  route?: Route
  /** True while scrolling along the path, where the way you have come decides how far a scan has risen. */
  on: boolean
  /** 0 before a scan is entered, 1 after it has been left. */
  through: (p: PlaceNode) => number
} = { on: false, through: () => 0 }

/** Apparent size (radius over distance) at which a scan starts to show in the land, and stands complete. */
const RISE = { phone: [0.018, 0.2], metric: [0.058, 0.48] }

/** How far a scan has risen out of the land, from where the eye is alone: the same place on the walk
 *  always looks the same, whichever way you came. */
function risen(f: Footing, dist: number, aside: number) {
  const [a, b] = f.metric ? RISE.metric : RISE.phone
  const q = (f.radius * enlarge(f, dist)) / Math.hypot(dist, 1.5 * aside)
  return Math.min(1, Math.max(0, Math.log(q / a) / Math.log(b / a)))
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
  const crop = dyno.dynoFloat(1.4)
  const dusk = dyno.dynoFloat(1)
  const nearCut = dyno.dynoFloat(0)
  const move = dyno.dynoFloat(REDUCED_MOTION ? 0 : 1)
  const eye = dyno.dynoVec3(new THREE.Vector3(0, 0, 1e6))
  const origin = dyno.dynoVec3(f.origin.clone())
  const up = dyno.dynoVec3(f.up.clone())
  const radius = dyno.dynoFloat(f.unitRadius)
  const modifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const d = dyno.dyno({
      inTypes: { gsplat: dyno.Gsplat, t: 'float', crop: 'float', dusk: 'float', move: 'float', eye: 'vec3', origin: 'vec3', up: 'vec3', R: 'float', tint: 'vec3', slope: 'vec3', lean: 'float', nearCut: 'float', mask: 'sampler2D', field: 'sampler2D', uAxis: 'vec3', vAxis: 'vec3', uv0: 'vec3', across: 'vec4', along: 'vec4', flow: 'vec4', glow: 'vec3', seat: 'vec3', land: 'vec3' },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [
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
          vec3 c = ${i.gsplat}.rgba.rgb;
          float lum = dot(c, vec3(0.3, 0.55, 0.15));

          // Where this point would lie on the ground, how far it stands above it, and how near the path it is.
          vec2 uv = vec2(0.0);
          float cover = 1.0, above, beside, ahead;
          vec3 ground = ${i.land} * (0.72 + 0.62 * lum);
          if (metric) {
            uv = vec2(dot(at, ${i.uAxis}), dot(at, ${i.vAxis})) + ${i.uv0}.xy;
            vec4 own = texture(${i.mask}, clamp(uv, 0.0, 1.0));
            vec4 path = texture(${i.field}, clamp(uv, 0.0, 1.0));
            cover = own.a;
            ground = own.rgb * ${i.tint} * (0.88 + 0.24 * lum);
            above = dot(at, ${i.up}) - (path.x + 0.15 - ${i.seat}.y) / ${i.seat}.x;
            beside = max(abs(path.y), path.w - 3.0);
            ahead = path.z;
          } else {
            above = hgt - ${i.R} * (0.012 - ${i.seat}.z * (1.0 - smoothstep(0.7, 1.1, rr)));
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
          float loose = smoothstep(0.55, 1.0, 1.0 - ${i.dusk});
          float cap = metric ? mix(0.010, 0.07, smoothstep(0.55, 0.98, cover)) : mix(0.045, 0.012, smoothstep(0.45, 1.0, rr));
          vec3 full = min(${i.gsplat}.scales, vec3(cap * ${i.R} * (1.0 + 300.0 * loose * loose)));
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
          // Travelling, a capture is trimmed to a soft-edged piece of ground; inside, the trim opens up.
          float q = length(vec2(length(lat), hgt * 0.8)) / (${i.R} * ${i.crop});
          alpha *= 1.0 - smoothstep(mix(0.70, 0.25, ${i.dusk}), 1.0, q + (rnd.y - 0.5) * 0.30);
          // On the way in, whatever stands between the eye and the subject stays out of the way.
          if (${i.nearCut} > 0.0) alpha *= smoothstep(${i.nearCut} * 0.75, ${i.nearCut} * 1.2, distance(${o.gsplat}.center, ${i.eye}));
          alpha *= mix(1.0, smoothstep(-0.22, -0.08, hgt / ${i.R}), ${i.dusk});
          if (metric) {
            // The edge breaks up in clumps, then single points, over ground of the same colour.
            float big = max(${i.gsplat}.scales.x, max(${i.gsplat}.scales.y, ${i.gsplat}.scales.z));
            float ragged = cover + (rnd.x - 0.5) * 0.40 - 0.35 * smoothstep(0.3, 1.6, big);
            alpha *= smoothstep(0.50, 0.70, ragged) * (1.0 - smoothstep(1.6, 3.6, big));
            // Pale grey puffs above the ground near the rim are sky and mist that the drone saw past the last
            // houses. They are large or thin points; walls are made of small, solid ones.
            vec3 raw = ${i.gsplat}.rgba.rgb;
            float grey = 1.0 - smoothstep(0.12, 0.26, max(raw.r, max(raw.g, raw.b)) - min(raw.r, min(raw.g, raw.b)));
            float airy = max(smoothstep(0.35, 0.9, big), 1.0 - smoothstep(0.35, 0.85, ${i.gsplat}.rgba.a));
            float rim = max(1.0 - smoothstep(0.80, 1.0, cover), smoothstep(0.42, 0.62, rr));
            alpha *= 1.0 - smoothstep(0.30, 0.46, lum) * grey * airy * rim * smoothstep(3.0, 7.0, above * ${i.seat}.x);
          }
          // Points right in front of the eye would be a blur across the whole view.
          alpha *= smoothstep(0.25, 1.0, distance(${o.gsplat}.center, ${i.eye}) * ${i.uv0}.z * -0.75 + distance(${o.gsplat}.center, ${i.eye}));
          ${o.gsplat}.rgba.a = alpha;
        `),
    })
    return { gsplat: d.apply({ gsplat, t, crop, dusk, move, eye, origin, up, R: radius, tint, slope, lean, nearCut, mask, field, uAxis, vAxis, uv0, across, along, flow, glow, seat, land }).gsplat }
  })
  return { modifier, mask, field, across, along, flow, glow, seat, land, tint, slope, lean, nearCut, t, crop, dusk, eye }
}

/** Colour of plain lit land, as terrain.ts paints it, taking on the scan's own ground the same way. */
const LAND = new THREE.Vector3(0.27, 0.3, 0.19)
const GREY = new THREE.Vector3(0.3, 0.55, 0.15)
function landColour(out: THREE.Vector3, own: THREE.Vector3, tint: THREE.Vector3) {
  const up = U.uSun.value.y
  const sun = Math.max(up, 0) * smooth(-0.02, 0.05, up)
  const [light, fill] = [U.uAir.value[7], U.uAir.value[8]]
  const [gl, gf] = [light.dot(GREY), fill.dot(GREY)]
  for (const k of ['x', 'y', 'z'] as const) out[k] = LAND[k] * (gf + (fill[k] - gf) * 0.45 + sun * 0.92 * (gl + (light[k] - gl) * 0.62))
  const most = Math.min(1, ((out.x + out.y + out.z) * 1.25) / Math.max(own.x * tint.x + own.y * tint.y + own.z * tint.z, 0.02))
  for (const k of ['x', 'y', 'z'] as const) out[k] += (own[k] * tint[k] * most - out[k]) * 0.6
  return out
}

interface Live {
  place: PlaceNode
  foot: Footing
  group: THREE.Group
  fx: ReturnType<typeof emergence>
  abort: AbortController
  mesh?: SplatMesh
  shaders: Set<NonNullable<SplatMesh['generator']>>
  ready: boolean
  /** 0 = still arriving, 1 = loaded and free to stand as high as the walk allows */
  form: number
  /** How far the land under a metric capture has turned into its own ground. */
  land: number
  /** 1 while the walk decides how far it has risen; off the path every scan stands. */
  held: number
  idle: number
  settled: string
}

class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`${status} ${url}`)
  }
}
/** An answer that asking again will not change, unlike a lost connection or a busy server. */
const final = (e: unknown) => e instanceof HttpError && e.status < 500 && ![408, 425, 429].includes(e.status)
/** Phones lose their connection for a moment all the time, so every request is tried three times. */
async function patient<T>(signal: AbortSignal, ask: () => Promise<T>): Promise<T> {
  for (let wait = 700; ; wait *= 3) {
    try {
      return await ask()
    } catch (e) {
      if (signal.aborted || final(e) || wait > 3000) throw e
      await new Promise((r) => setTimeout(r, wait))
      signal.throwIfAborted()
    }
  }
}

const HEADER = 65536
/** Reads one .rad file piece by piece, coarse pieces first (see pipeline/compress.py). A host that ignores
 *  Range requests sends the whole file at once; then it is kept and cut up here instead. */
class Pieces implements PagedSplatsFetcher {
  private whole?: Promise<Uint8Array>
  private head?: Uint8Array
  constructor(private url: string) {}

  /** False when there is no such file. Some hosts answer with a page of their own instead of a 404. */
  async exists(signal: AbortSignal) {
    try {
      this.head = await this.fetchRange(signal, 0, HEADER)
    } catch (e) {
      if (e instanceof HttpError && [403, 404, 410].includes(e.status)) return false
      throw e
    }
    return new TextDecoder().decode(this.head.subarray(0, 4)) === 'RAD0'
  }
  fetchRange = (signal: AbortSignal, offset: number, bytes: number) => patient(signal, () => this.ask(signal, offset, bytes))
  private async ask(signal: AbortSignal, offset: number, bytes: number) {
    if (this.head && offset === 0 && bytes === HEADER) return this.head.slice()
    if (!this.whole) {
      const res = await fetch(this.url, { signal, headers: { Range: `bytes=${offset}-${offset + bytes - 1}` } })
      if (!res.ok) throw new HttpError(res.status, this.url)
      const body = res.arrayBuffer().then((b) => new Uint8Array(b))
      if (res.status === 206) return body
      this.whole = body
      body.catch(() => (this.whole = undefined))
    }
    return (await this.whole).slice(offset, offset + bytes)
  }
  fetchChunkFile = (): Promise<Uint8Array> => Promise.reject(new Error('one file per scan'))
  fetchChunkById = this.fetchChunkFile
}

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
  spark: SparkRenderer
  live = new Map<string, Live>()
  private feet = new Map<string, Footing>()
  private cooldown = 0

  constructor(gl: THREE.WebGLRenderer, private terrain: Terrain, private places: PlaceNode[], private info: Record<string, SplatInfo>) {
    // One pool of blocks for all streamed scans. A scan has 11 of them, of 65536 points each.
    this.spark = new SparkRenderer({ renderer: gl, lodSplatCount: SPLAT_BUDGET, maxStdDev: Math.sqrt(6.5), maxPagedSplats: PLACE_SLOTS * 13 * 65536 })
    this.spark.renderOrder = 4
    this.group.add(this.spark)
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
    const l: Live = { place: p, foot, group, fx, abort: new AbortController(), shaders: new Set(), ready: false, form: 0, land: 0, held: walk.on ? 1 : 0, idle: 0, settled: '' }
    this.live.set(p.id, l)
    this.group.add(group)
    const report = (v: number) => set((s) => ({ loading: { ...s.loading, [p.id]: v } }))
    try {
      const pieces = new Pieces(splatUrl(`${p.id}.rad`))
      const streams = await pieces.exists(l.abort.signal)
      if (foot.metric && patch) {
        const data = await patient(l.abort.signal, async () => {
          const r = await fetch(`${DATA_BASE}patches/${encodeURIComponent(p.id)}.bin`, { signal: l.abort.signal })
          if (!r.ok) throw new HttpError(r.status, r.url)
          return inflate(new Uint8Array(await r.arrayBuffer()))
        })
        if (l.abort.signal.aborted) return
        const cover = new THREE.DataTexture(data.slice(0, patch.n * patch.n * 4), patch.n, patch.n)
        cover.magFilter = cover.minFilter = THREE.LinearFilter
        cover.needsUpdate = true
        fx.mask.value.dispose()
        fx.mask.value = cover
        fx.field.value.dispose()
        fx.field.value = survey(p, data, patch.n, patch.cell)
        this.terrain.addPatch(p.id, p.x, p.z, data, patch.cell, patch.n)
      }
      if (streams) {
        l.mesh = new SplatMesh({ paged: new PagedSplats({ fetchSource: pieces, fileType: SplatFileType.RAD }), objectModifier: fx.modifier })
        report(0.3)
      } else {
        const url = p.splat!.url
        const fileBytes = await patient(l.abort.signal, () => original(splatUrl(url), l.abort.signal, this.info[url]?.bytes || 15e6, report))
        if (l.abort.signal.aborted) return
        l.mesh = new SplatMesh({ fileBytes, fileType: /\.sog$/.test(url) ? SplatFileType.PCSOGSZIP : SplatFileType.SPZ, lod: true, objectModifier: fx.modifier })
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
      if (!final(e)) this.later(p.id)
    }
  }

  /** After a lost connection the scan may be asked for again in a while, or as soon as there is one. */
  private later(id: string) {
    const again = () => {
      clearTimeout(timer)
      removeEventListener('online', again)
      set((s) => ({ failed: { ...s.failed, [id]: false } }))
    }
    const timer = setTimeout(again, 15000)
    addEventListener('online', again)
  }

  private drop(l: Live) {
    l.abort.abort()
    const { mesh, shaders } = l
    if (mesh) {
      // Stop downloading now, but clear up later: Spark may still be working on this scan, and would
      // otherwise hand it a new texture that nobody frees.
      mesh.paged?.abortController.abort()
      setTimeout(() => {
        mesh.dispose()
        // Spark builds a shader for every scan and leaves it behind, along with 2.4 MB of its data.
        for (const g of shaders) SplatAccumulator.generatorProgram.get(g)?.prepareMaterial().dispose()
      }, 5000)
    }
    l.fx.mask.value.dispose()
    l.fx.field.value.dispose()
    this.terrain.removePatch(l.place.id)
    this.group.remove(l.group)
    this.live.delete(l.place.id)
    set((s) => {
      const loading = { ...s.loading }
      delete loading[l.place.id]
      return { loading }
    })
  }

  update(dt: number, v: { fx: number; fz: number; dist: number; ox: number; oz: number; speed: number; ground: (x: number, z: number) => number; inside: number; eye: THREE.Vector3; tint: THREE.Vector3; ahead?: string }) {
    const { active, failed } = get()
    this.cooldown -= dt
    // Closest captures to the point being looked at, with a preference for those already here.
    const near = v.dist > 14000 ? [] : this.places
      .filter((p) => p.splat && !failed[p.id])
      .map((p) => ({ p, d: Math.hypot(p.x - v.fx, p.z - v.fz) * (this.live.has(p.id) ? 0.75 : 1) }))
      .filter((c) => c.d < 700 + v.dist * 0.75)
      .sort((a, b) => a.d - b.d)
      .slice(0, active ? 1 : MAX_PREVIEWS)
      .map((c) => c.p.id)
    const want = new Set<string>()
    if (active) want.add(active)
    if (v.ahead && !failed[v.ahead]) want.add(v.ahead)
    for (const id of near) if (want.size < MAX_PREVIEWS + (active ? 1 : 0)) want.add(id)

    for (const id of want) {
      if (this.live.has(id) || failed[id]) continue
      const p = this.places.find((q) => q.id === id)
      if (!p?.splat) continue
      if (id !== active && (v.speed > 2500 || this.cooldown > 0 || this.live.size >= PLACE_SLOTS)) continue
      if (this.live.size >= PLACE_SLOTS) {
        const victim = [...this.live.values()].find((l) => !want.has(l.place.id))
        if (victim) this.drop(victim)
      }
      this.cooldown = 0.35
      void this.load(p)
    }

    let slot = 0
    let room = 0
    for (const l of [...this.live.values()]) {
      const wanted = want.has(l.place.id)
      // Streamed scans can stand as soon as their first, coarse block is in place.
      if (!l.ready && l.mesh?.parent && (!l.mesh.paged || l.mesh.paged.numSplats > 0)) {
        l.ready = true
        const id = l.place.id
        set((s) => ({ loading: { ...s.loading, [id]: 1 } }))
      }
      l.idle = wanted ? 0 : l.idle + dt
      const others = active && active !== l.place.id ? v.inside : 0
      const target = l.ready && wanted && !others ? 1 : 0
      const rate = target > l.form ? 1 / 3.6 : 1 / 1.6
      l.form = target > l.form ? Math.min(target, l.form + dt * rate) : Math.max(target, l.form - dt * rate)
      if (!wanted && l.form === 0 && l.idle > (l.ready ? 1.5 : 0.8)) {
        this.drop(l)
        continue
      }
      const E = enlarge(l.foot, v.dist)
      const { x, z } = l.place
      // Loading only opens the door. How far the scan has come through it depends on where you are.
      l.held = Math.min(1, Math.max(0, l.held + (walk.on ? dt : -dt) / 0.8))
      const rise = REDUCED_MOTION ? 1 : 1 + (risen(l.foot, v.dist, Math.hypot(x - v.fx, z - v.fz)) - 1) * smooth(0, 1, l.held)
      const t = Math.min(l.form, rise)
      if (l.foot.metric) {
        // The ground comes first and goes last, at its own pace: every change of it re-lays the path.
        l.land = Math.min(1, Math.max(0, l.land + (t > 0.01 ? dt / 1.1 : -dt / 0.9)))
        this.terrain.setPatch(l.place.id, smooth(0, 1, l.land))
      }
      const h = l.foot.metric ? this.terrain.baseOf(l.place.id) ?? this.terrain.survey(x, z) : v.ground(x, z)
      const R = l.foot.radius * E
      l.group.position.set(l.place.x - v.ox, h * U.uExag.value, l.place.z - v.oz)
      l.group.scale.setScalar(E)
      // A streamed scan stays in the scene while nothing of it shows: only then are its blocks fetched.
      l.group.visible = t > 0 || !!l.mesh?.paged
      const isActive = active === l.place.id
      if (l.mesh?.generator) l.shaders.add(l.mesh.generator)
      // On phones the scan you are in gets most of the points.
      if (l.mesh) l.mesh.lodScale = PHONE && active && !isActive ? 0.3 : 1
      const inside = isActive ? v.inside : 0
      l.fx.t.value = t
      l.fx.crop.value = l.foot.metric ? 1e4 : 1.45 + 60 * (inside > 0 ? Math.pow(1 - smooth(1.05, 2.4, v.dist / l.foot.entry), 2) : 0)
      l.fx.tint.value.copy(v.tint)
      // Slope of the surveyed land across the footprint, turned into splat space.
      const e_ = Math.max(R * 0.7, 8)
      const g = l.fx.slope.value.set((v.ground(x + e_, z) - v.ground(x - e_, z)) / (2 * e_), 0, (v.ground(x, z + e_) - v.ground(x, z - e_)) / (2 * e_))
      g.multiplyScalar(U.uExag.value).applyQuaternion(l.foot.rotation.clone().invert())
      l.fx.lean.value = l.foot.metric ? 0 : 1 - inside
      l.fx.dusk.value = 1 - inside
      l.fx.nearCut.value = isActive && !l.foot.metric ? 0.74 * smooth(1.12, 2.2, v.dist / l.foot.entry) * (v.dist / (l.foot.scale * E)) : 0
      const own = smooth(0, 0.3, t)
      l.fx.seat.value.z = l.foot.metric ? 0 : 0.1 * own
      landColour(l.fx.land.value, l.foot.color, v.tint)
      this.lay(l, E, v.dist)
      if (inside > 0 && l.mesh) {
        l.group.updateWorldMatrix(true, true)
        l.mesh.worldToLocal(l.fx.eye.value.copy(v.eye))
      } else l.fx.eye.value.set(0, 0, 1e6)
      const e = l.fx.eye.value
      const state = t <= 0 ? 'hidden' : `${v.tint.x.toFixed(2)},${v.tint.z.toFixed(2)}|${g.x.toFixed(3)},${g.z.toFixed(3)}|${t.toFixed(4)}|${l.fx.flow.value.x.toFixed(2)},${l.fx.flow.value.y.toFixed(3)},${l.fx.flow.value.z.toFixed(2)}|${inside.toFixed(3)}|${e.x.toFixed(2)},${e.y.toFixed(2)},${e.z.toFixed(2)}`
      if (l.mesh && state !== l.settled) {
        l.settled = state
        l.mesh.updateVersion()
      }
      if (this.clear && room < PLACE_SLOTS) this.clear[room++].set(x - v.ox, z - v.oz, l.foot.metric ? R * 1.25 : Math.max(R * 1.15, isActive ? 60 * smooth(0, 0.3, inside) : 0), smooth(0.05, 0.45, t))
      if (slot < PLACE_SLOTS && !l.foot.metric) {
        U.uPlace.value[slot].set(l.place.x - v.ox, l.place.z - v.oz, R, own)
        U.uPlaceColor.value[slot].copy(l.foot.color)
        // The land only opens under a scan you are walking into; until then the scan lies on it.
        U.uPlaceGone.value[slot] = smooth(0.35, 0.9, t) * smooth(0.12, 0.45, inside) * (1 - smooth(60, 260, R))
        slot++
      }
    }
    if (this.clear) for (; room < PLACE_SLOTS; room++) this.clear[room].w = 0
    for (; slot < PLACE_SLOTS; slot++) U.uPlace.value[slot].w = U.uPlaceGone.value[slot] = 0
  }

  /** Lays the light of the path through a scan: in on one side as you arrive, out on the other as you go. */
  private lay(l: Live, E: number, dist: number) {
    const { place: p, foot: f, fx } = l
    const r = walk.route
    if (!r) return
    const through = walk.through(p)
    if (!f.metric) {
      const span = Math.max(12, f.radius * E)
      const a = r.at(p.s - span)
      const b = r.at(p.s + span)
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1
      const [tx, tz] = [(b.x - a.x) / len, (b.z - a.z) / len]
      // Drawn larger than life, the scan covers the path beside it, so the line moves in with its size.
      const [ox, oz] = [f.offset.x - (p.nearest[0] - p.x) / E, f.offset.z - (p.nearest[1] - p.z) / E]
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
      Math.max(f.metric ? 1.1 : f.radius * 0.03, (0.0034 * dist) / E),
      through < 0.5 ? 1 : -1,
    )
  }

  formOf = (id: string) => this.live.get(id)?.form ?? 0
  /** Ground height under a place, which a capture stands on. */
  base = (p: PlaceNode) => (this.foot(p).metric ? this.terrain.baseOf(p.id) : undefined) ?? this.terrain.height(p.x, p.z)

  dispose() {
    for (const l of [...this.live.values()]) this.drop(l)
    this.spark.dispose()
  }
}
