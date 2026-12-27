import { DATA_BASE } from './config'
import { file } from './net'
import type { Setup } from './world/setup'
import type { Around, Wide } from './world/wide'
import { moor } from './world/shift'

export type Vec3 = [number, number, number]
export interface Stage {
  id: string
  name: string
  start: string
  end: string
  distance: number
  coordinates: Vec3[]
  times: number[]
}
export interface Asset {
  type: string
  source?: string
  url: string
  /** In the studio only: which training this is, and when it was finished, in seconds. */
  way?: string
  at?: number
}
/** Where to stand in a scan. `portrait` replaces what differs on upright phone screens. */
export interface View {
  azimuth?: number
  pitch?: number
  distance?: number
  focus?: Vec3
  /** How far the view turns during a stay, in radians. */
  turn?: number
  /** The camera arrives exactly here, not in walking direction. In `portrait` it counts for upright screens only. */
  fixed?: boolean
}
/** Added to every place by the laptop (pipeline/progress.py), never part of the published file. */
export interface StudioInfo {
  /** The place before the saved settings, for "Reset". */
  base: Pick<Place, 'view' | 'scene'>
  moved?: boolean
  /** The light file for visitors was made from the cleaned-up scan, so points are missing in it already. */
  cleaned?: boolean
  /** The next four only for places with a finished splat. */
  state?: 'look' | 'redo' | 'keep' | 'out'
  stale?: boolean
  way?: string
  /** What visitors see now. */
  published?: Pick<Place, 'position' | 'transform' | 'view' | 'scene' | 'assets' | 'fitted'> | null
}
export interface Place {
  id: string
  name: string
  stage?: string
  date: string | null
  dateCertain?: boolean
  position: [number, number, number?]
  positionCertain?: boolean
  routeDistance?: number
  display: string
  assets: Asset[]
  transform?: { rotation?: [number, number, number, number]; scale?: number; offset?: Vec3 }
  /** False when size and heading are estimates (phone captures): shown on the land, not joined to it. */
  transformCertain?: boolean
  /** What a drone scan was placed by, and the likely error in metres. */
  fitted?: { by: 'map' | 'gps'; within: number; /** 2: its photos are lined up as they are now, see seats.ts. */ lineup?: number }
  /** focus: metres east, up and south of the place. */
  view?: View & { portrait?: View }
  /** How it stands in the map, seen from the path, in metres: what is not given is worked out in world/shapes.ts. */
  stand?: { across?: number; tall?: number; edge?: number; /** East, up, south of the place. */ focus?: Vec3; azimuth?: number; pitch?: number; distance?: number; /** Dan stands to the right (1) or left (-1). */ side?: number; /** Metres above its ground from which on nothing of it is shown. */ top?: number; /** Where sky sticks to the top of the subject: from the first height on (metres above its ground) only what is not pale is shown, and up to the second, which then counts instead of `top`. */ end?: [number, number]; /** Metres above its ground up to which nothing is shown: reflections in a floor. */ floor?: number; /** Metres before the eye that stay free of it, seen from the path. */ front?: number; /** Metres that Dan stands higher than the land, where its ground does. */ foot?: number; /** Where Dan stands: metres to the right of its middle, and towards the eye. */ dan?: [number, number]; /** There is no free spot for the drawn Dan beside it, or none on upright screens. */ alone?: 'all' | 'tall'; /** Phone scans: shown further out than their subject. */ wide?: Wide; /** Somebody sitting in it, or a bench, that does not step out of the way of the camera in pieces: metres east and south, and how far around. */ whole?: [number, number, number] }
  /** How it is shown. Missing values mean the usual picture. */
  scene?: Setup
  studio?: StudioInfo
}
export interface GuidedPath {
  id: string
  name: string
  type: string
  stages: string[]
  stops: string[]
}
export interface Journey {
  title: string
  stages: Stage[]
  places: Place[]
  paths: GuidedPath[]
}
export interface SplatInfo {
  points: number
  bytes: number
  center: Vec3
  ground: number
  top: number
  radius: number
  groundColor: Vec3
  /** Set for captures with a transform: numbers are metres east, up, south of the place. */
  metric?: boolean
  patch?: { n: number; cell: number; /** Where it is, if not with the others in patches/. */ url?: string }
  /** Phone scans: the ground around the subject, see scripts/bubble.mjs. */
  around?: Around
  /** Extra turn that makes y point down, for the few captures where it does not. Applied before centre and entry. */
  upright?: [number, number, number, number]
  /** Least obstructed viewpoint, in splat space. */
  entry?: { dir: Vec3; dist: number }
}
export interface TerrainLevel<B> {
  size: number
  n: number
  step: number
  distUnit: number
  blocks: B[]
}
export interface TerrainMeta {
  origin: [number, number]
  mPerLon: number
  mPerLat: number
  heightUnit: number
  attribution: string
  coarse: TerrainLevel<[number, number, number, number]>
  fine: TerrainLevel<[number, number]>
}

const json = async <T,>(name: string): Promise<T> => JSON.parse(new TextDecoder().decode(await file(DATA_BASE + name)))

export interface PlaceNode extends Place {
  x: number
  z: number
  /** Position along the guided path, in route metres. */
  s: number
  /** When it was captured, or when the walk passed it. */
  when: number
  /** The moment whose light falls on it, if another was chosen. */
  lit?: number
  nearest: [number, number]
  splat?: Asset
}

/** The guided path flattened into arrays, in metres east/south of the origin. */
export class Route {
  x: number[] = []
  z: number[] = []
  /** Distance along the drawn line, including the short unrecorded gaps between stages. */
  s: number[] = []
  /** Distance Dan recorded as walked. */
  km: number[] = []
  time: number[] = []
  lat: number[] = []
  alt: number[] = []
  stageOf: number[] = []
  first: number[] = []
  length = 0
  private sx: number[] = []
  private sz: number[] = []
  private readonly bin = 200

  constructor(readonly stages: Stage[], project: (lon: number, lat: number) => [number, number]) {
    let s = 0
    let walked = 0
    stages.forEach((stage, si) => {
      this.first.push(this.x.length)
      const p = stage.coordinates.map((c) => project(c[0], c[1]))
      let len = 0
      for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])
      const scale = stage.distance / (len || 1)
      const t0 = Date.parse(stage.start)
      let run = 0
      p.forEach(([x, z], i) => {
        const n = this.x.length
        const d = n ? Math.hypot(x - this.x[n - 1], z - this.z[n - 1]) : 0
        s += d
        if (i) run += d
        this.x.push(x)
        this.z.push(z)
        this.s.push(s)
        this.km.push((walked + run * scale) / 1000)
        this.time.push(t0 + stage.times[i] * 1000)
        this.lat.push(stage.coordinates[i][1])
        this.alt.push(stage.coordinates[i][2] ?? 0)
        this.stageOf.push(si)
      })
      walked += stage.distance
    })
    this.length = s
    this.smooth()
  }

  /** Heavily smoothed copy of the line for the camera, so it glides instead of following every bend. */
  private smooth() {
    const n = Math.ceil(this.length / this.bin) + 1
    let x = Array.from({ length: n }, (_, i) => this.at(i * this.bin).x)
    let z = Array.from({ length: n }, (_, i) => this.at(i * this.bin).z)
    const pass = (a: number[], w: number) =>
      a.map((_, i) => {
        let sum = 0
        let k = 0
        for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) {
          sum += a[j]
          k++
        }
        return sum / k
      })
    for (let i = 0; i < 3; i++) {
      x = pass(x, 5)
      z = pass(z, 5)
    }
    this.sx = x
    this.sz = z
  }

  index(s: number) {
    let lo = 0
    let hi = this.s.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (this.s[m] <= s) lo = m
      else hi = m
    }
    return lo
  }

  at(s: number) {
    const v = Math.min(this.length, Math.max(0, s))
    const i = this.index(v)
    const f = Math.min(1, (v - this.s[i]) / (this.s[i + 1] - this.s[i] || 1))
    const mix = (a: number[]) => a[i] + (a[i + 1] - a[i]) * f
    const gap = this.stageOf[i] !== this.stageOf[i + 1]
    return {
      x: mix(this.x),
      z: mix(this.z),
      lat: mix(this.lat),
      alt: gap ? this.alt[i] : mix(this.alt),
      index: i,
      km: gap ? this.km[i] : mix(this.km),
      time: gap ? this.time[i] : mix(this.time),
      stage: this.stageOf[i],
    }
  }

  glide(s: number): [number, number] {
    const v = Math.min(this.sx.length - 1.001, Math.max(0, s / this.bin))
    const i = Math.floor(v)
    const f = v - i
    return [this.sx[i] + (this.sx[i + 1] - this.sx[i]) * f, this.sz[i] + (this.sz[i + 1] - this.sz[i]) * f]
  }

  /** Nearest point on the line, optionally limited to one stage. */
  nearest(x: number, z: number, stage = -1) {
    let best = Infinity
    let at = 0
    for (let i = 0; i < this.x.length; i++) {
      if (stage >= 0 && this.stageOf[i] !== stage) continue
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2
      if (d < best) {
        best = d
        at = i
      }
    }
    return at
  }

  /** Metres climbed in a stage. Rises under 8 m are left out: GPS heights wobble by that much. */
  climb(stage: number) {
    let up = 0
    let low = Infinity
    for (let i = this.first[stage]; i < (this.first[stage + 1] ?? this.s.length); i++) {
      const a = this.alt[i]
      if (a < low) low = a
      else if (a > low + 8) {
        up += a - low
        low = a
      }
    }
    return up
  }
  /** km/h over the kilometre around s. */
  pace(s: number) {
    const a = this.at(s - 500)
    const b = this.at(s + 500)
    const h = (b.time - a.time) / 36e5
    return a.stage === b.stage && h > 0 ? (b.km - a.km) / h : 0
  }

  stageStart = (i: number) => this.s[this.first[i]]
}

/** Written by pipeline/bake_names.py */
export interface Names {
  from: string | null
  to: string | null
  along: [number, string][]
}
/** data/words.json, written by hand: what is said beside the numbers. All of it may be missing or empty, then nothing is shown. */
export interface Words {
  /** Shown where the path first comes to this town (as names.json spells it). */
  arrival?: { place: string; title: string }
  /** At the end of the walk, under the numbers. */
  closing?: string
  /** Under that: an address to write to, or any other link. */
  contact?: { text: string; link: string }
}
export interface World {
  words: Words
  names: Record<string, Names>
  journey: Journey
  terrain: TerrainMeta
  route: Route
  places: PlaceNode[]
  byId: Map<string, PlaceNode>
  stops: PlaceNode[]
  info: Record<string, SplatInfo>
}

export interface Spot {
  place?: PlaceNode
  /** Route metres. */
  s?: number
  /** The start of this day is meant, not an exact metre: the rig knows where that is. */
  day?: number
}
/** What an address points at: the id of a place or of a stage. `s` is the exact metre, if it is known. */
export function locate(world: World, hash: string, s?: number): Spot | undefined {
  let id = hash.replace(/^#/, '')
  try {
    id = decodeURIComponent(id)
  } catch {
    return
  }
  const place = world.byId.get(id)
  if (place) return { place }
  const stage = world.route.stages.findIndex((q) => q.id === id)
  // One metre in, or rounding could end in the day before.
  if (stage < 0) return
  return s !== undefined && world.route.at(s).stage === stage ? { s } : { s: world.route.stageStart(stage) + 1, day: stage }
}

export async function loadWorld(): Promise<World> {
  const [journey, terrain, info, names, words] = await Promise.all([
    json<Journey>('journey.json'),
    json<TerrainMeta>('terrain.json'),
    json<Record<string, SplatInfo>>('splat-info.json').catch(() => ({})),
    json<Record<string, Names>>('names.json').catch(() => ({})),
    json<Words>('words.json').catch(() => ({})),
  ])
  const path = journey.paths.find((p) => p.type === 'guided') ?? journey.paths[0]
  const byStage = new Map(journey.stages.map((s) => [s.id, s]))
  const stages = path.stages.flatMap((id) => byStage.get(id) ?? [])
  const project = (lon: number, lat: number): [number, number] => [
    (lon - terrain.origin[0]) * terrain.mPerLon,
    -(lat - terrain.origin[1]) * terrain.mPerLat,
  ]
  const route = new Route(stages, project)
  const places = journey.places.filter((p) => p.display !== 'none').map((p): PlaceNode => {
    const [x, z] = project(p.position[0], p.position[1])
    const stage = stages.findIndex((s) => s.id === p.stage)
    const i = route.nearest(x, z, stage)
    const node: PlaceNode = { ...p, name: p.scene?.about?.name ?? p.name, x, z, s: route.s[i], when: p.date ? Date.parse(p.date) : route.time[i], nearest: [route.x[i], route.z[i]], splat: p.assets.find((a) => a.type === 'splat') }
    moor(node, x, z, route, stage)
    return node
  })
  const byId = new Map(places.map((p) => [p.id, p]))
  return { journey, terrain, route, places, byId, stops: path.stops.flatMap((id) => byId.get(id) ?? []), info, names, words }
}
