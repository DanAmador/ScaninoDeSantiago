import * as THREE from 'three'
import { DATA_BASE, REDUCED_MOTION } from '../config'
import { file } from '../net'
import { type Sun, sunAt, sunVector } from './sun'
import { U, near } from './shared'

type C = [number, number, number]
/** The look of the air at a given height of the sun. Position is real, colour is a painter's choice. */
interface Air {
  horizonSun: C
  horizonFar: C
  bandSun: C
  bandFar: C
  zenith: C
  below: C
  deep: C
  sun: C
  ambient: C
  /** Tint for miniature captures, so they sit in the same evening or morning as the land. */
  tint: C
}
const KEYS: [number, Air][] = [
  [-18, { horizonSun: [0.13, 0.16, 0.28], horizonFar: [0.1, 0.13, 0.24], bandSun: [0.08, 0.11, 0.21], bandFar: [0.065, 0.09, 0.185], zenith: [0.03, 0.045, 0.11], below: [0.085, 0.11, 0.2], deep: [0.05, 0.068, 0.135], sun: [0, 0, 0], ambient: [0.62, 0.76, 1.15], tint: [0.34, 0.4, 0.58] }],
  [-6, { horizonSun: [0.88, 0.53, 0.42], horizonFar: [0.3, 0.33, 0.47], bandSun: [0.52, 0.4, 0.49], bandFar: [0.2, 0.25, 0.41], zenith: [0.06, 0.09, 0.19], below: [0.17, 0.19, 0.31], deep: [0.08, 0.105, 0.19], sun: [0, 0, 0], ambient: [0.95, 1.05, 1.4], tint: [0.58, 0.54, 0.68] }],
  [-0.8, { horizonSun: [0.97, 0.64, 0.45], horizonFar: [0.45, 0.43, 0.55], bandSun: [0.65, 0.5, 0.55], bandFar: [0.3, 0.35, 0.52], zenith: [0.11, 0.16, 0.31], below: [0.29, 0.29, 0.4], deep: [0.13, 0.165, 0.27], sun: [1.3, 0.55, 0.28], ambient: [1.0, 1.05, 1.35], tint: [0.78, 0.68, 0.74] }],
  [6, { horizonSun: [1.0, 0.82, 0.61], horizonFar: [0.64, 0.63, 0.69], bandSun: [0.81, 0.72, 0.69], bandFar: [0.47, 0.56, 0.71], zenith: [0.22, 0.35, 0.56], below: [0.45, 0.51, 0.63], deep: [0.23, 0.31, 0.45], sun: [2.7, 1.6, 0.85], ambient: [0.72, 0.8, 1.02], tint: [0.94, 0.86, 0.82] }],
  [20, { horizonSun: [0.96, 0.92, 0.84], horizonFar: [0.78, 0.83, 0.87], bandSun: [0.74, 0.82, 0.89], bandFar: [0.58, 0.72, 0.86], zenith: [0.3, 0.48, 0.73], below: [0.64, 0.7, 0.75], deep: [0.4, 0.49, 0.58], sun: [1.75, 1.42, 1.05], ambient: [0.58, 0.67, 0.84], tint: [0.98, 0.95, 0.91] }],
  [50, { horizonSun: [0.89, 0.92, 0.92], horizonFar: [0.81, 0.88, 0.92], bandSun: [0.66, 0.79, 0.91], bandFar: [0.57, 0.73, 0.89], zenith: [0.26, 0.46, 0.74], below: [0.67, 0.745, 0.79], deep: [0.44, 0.545, 0.635], sun: [1.35, 1.2, 0.98], ambient: [0.56, 0.65, 0.79], tint: [0.99, 0.98, 0.96] }],
]
/** Measured from the scans by pipeline/bake_palette.py */
interface Palette {
  mean: number[]
  /** lat, lon, trust, mist, then five colours */
  stops: number[][]
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const grey = (v: THREE.Vector3) => v.x * 0.3 + v.y * 0.55 + v.z * 0.15
const FIELDS = Object.keys(KEYS[0][1]) as (keyof Air)[]

export class Light {
  sun!: Sun
  /** 0 at night and dusk, 1 in full daylight. */
  day = 0
  tint = new THREE.Vector3(1, 1, 1)
  private date = NaN
  private hours = 0
  private lat = 42
  private lon = -8.7
  private palette?: Palette
  /** 1 where the scans were made in mist. */
  mist = 0

  constructor() {
    // Extra: without it the land simply keeps its plain colours.
    void file(DATA_BASE + 'palette.json').then((b) => (this.palette = JSON.parse(new TextDecoder().decode(b)))).catch(() => {})
  }

  /** Follows a wanted moment. Hours turn the short way in the right direction, so changing stage
   *  runs through one evening, night and dawn instead of jumping or spinning through many days.
   *  landing: seconds until a flight comes down. Then the light is right before that, and goes there through the day, not the night. */
  update(dt: number, time: number, lat: number, lon: number, landing?: number) {
    const hod = (time % 864e5) / 36e5
    if (Number.isNaN(this.date)) {
      this.date = time
      this.hours = hod
      this.lat = lat
      this.lon = lon
    }
    const k = REDUCED_MOTION ? 1 : 1 - Math.exp(-dt * 1.5)
    const apart = (time - this.date) / 36e5
    let turn = hod - (((this.hours % 24) + 24) % 24)
    const short = turn - 24 * Math.round(turn / 24)
    // Much the same hour on another day: no need to run through a whole day to get there.
    if (Math.abs(short) < 3.5) turn = short
    else if (Math.abs(apart) < 24) turn = turn + 24 * Math.round((apart - turn) / 24)
    else if (Math.sign(turn) !== Math.sign(apart)) turn += 24 * Math.sign(apart)
    const soon = landing === undefined || REDUCED_MOTION ? 0 : Math.min(1, dt / Math.max(dt, 0.8 * landing - 0.4))
    // The plain difference of two hours never leads over midnight.
    if (soon) turn = hod - (((this.hours % 24) + 24) % 24)
    // Never faster than a five hour sweep per second, so an evening is seen as one.
    const step = REDUCED_MOTION ? turn : soon ? turn * Math.max(k, soon) : Math.sign(turn) * Math.min(Math.abs(turn) * k, 5 * dt)
    this.hours += step
    // Within a day the clock and the date move together; the rest of a longer gap is only a season.
    this.date += (time - this.date) * k
    this.lat += (lat - this.lat) * k
    this.lon += (lon - this.lon) * k
    this.sun = sunAt(this.date, ((this.hours % 24) + 24) % 24, this.lat, this.lon)
    this.look()
    this.apply()
  }

  /** The colours of the scans around here, running into each other along the way. */
  private look() {
    const p = this.palette
    if (!p) return
    const look = U.uLook.value
    // From high up the land has one look, that of the whole walk.
    let sum = 0.12 + 20 * smooth(15000, 60000, U.uDist.value)
    for (let k = 0; k < 5; k++) look[k].set(p.mean[k * 3], p.mean[k * 3 + 1], p.mean[k * 3 + 2]).multiplyScalar(sum)
    this.mist = 0
    for (const q of p.stops) {
      const y = (q[0] - this.lat) * 111.1
      const x = (q[1] - this.lon) * 82.5
      const d2 = x * x + y * y
      if (d2 > 400) continue
      const w = q[2] * Math.exp(-d2 / 32)
      sum += w
      for (let k = 0; k < 5; k++) {
        look[k].x += q[4 + k * 3] * w
        look[k].y += q[5 + k * 3] * w
        look[k].z += q[6 + k * 3] * w
      }
      // Mist hangs over a place, not over a day's walk.
      this.mist = Math.max(this.mist, q[3] * (1 - smooth(0.7, 2.6, Math.sqrt(d2))))
    }
    for (const v of look) v.divideScalar(sum)
    look[2].lerp(near.ground, 0.7 * near.scan)
    near.mist = this.mist *= 1 - smooth(5000, 14000, U.uDist.value)
  }

  /** What the photographs saw and the sun alone cannot know: mist, and that a camera brightens a dawn. */
  private weather() {
    const air = U.uAir.value
    const [sun, fill] = [air[7], air[8]]
    const m = this.mist
    if (m > 0.001) {
      const veil = (grey(air[1]) + grey(air[0])) / 2
      for (let k = 0; k < 7; k++) {
        const g = grey(air[k])
        const to = (g + (veil - g) * 0.75) * (k > 4 ? 0.94 : 1)
        air[k].lerp(new THREE.Vector3(to * 0.985, to, to * 1.015), 0.85 * m)
      }
      const lost = grey(sun) * 0.3
      fill.multiplyScalar(1 - 0.8 * m).addScalar(0.8 * m * (grey(fill) * 1.06 + lost))
      sun.multiplyScalar(1 - 0.78 * m)
      U.uFog.value += (0.5 / Math.max(U.uDist.value, 240) - U.uFog.value) * m
    }
    // On foot the ground fills the picture: a bright morning haze instead of the view from above.
    fill.multiplyScalar(1 + 0.45 * near.walk)
    // A night stays a night: only from dawn on does the land come to meet the photograph.
    const dawn = smooth(-9, -1, this.sun.elevation)
    near.dawn = 0.45 + 0.55 * dawn
    const n = near.scan * dawn
    if (n > 0.001) {
      const low = n * (1 - this.day)
      // Little sun and an even, neutral light, as in a picture taken before sunrise.
      sun.multiplyScalar(1 - 0.6 * low)
      fill.lerp(new THREE.Vector3(0.79, 0.8, 0.815), 0.9 * low)
      for (let k = 0; k < 7; k++) air[k].lerp(new THREE.Vector3().setScalar(grey(air[k]) * (1 + 0.15 * low)), 0.7 * low)
      this.day += (1 - this.day) * 0.92 * n
    }
  }

  private apply() {
    const e = this.sun.elevation
    let i = 0
    while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++
    const [a, A] = KEYS[i]
    const [b, B] = KEYS[i + 1]
    const f = Math.min(1, Math.max(0, (e - a) / (b - a)))
    const air = U.uAir.value
    FIELDS.forEach((k, n) => {
      const v = k === 'tint' ? this.tint : air[n]
      v.set(...([0, 1, 2].map((c) => A[k][c] + (B[k][c] - A[k][c]) * f) as C))
    })
    this.day = Math.min(1, Math.max(0, (e + 3) / 17))
    this.day = this.day * this.day * (3 - 2 * this.day)
    this.weather()
    U.uDay.value = this.day
    U.uSun.value.set(...sunVector(this.sun))
  }
}
