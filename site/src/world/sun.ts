/** Position of the sun, after the NOAA solar calculator (Meeus, low accuracy series, ~0.01 deg). */
const R = Math.PI / 180
const mod = (a: number, n: number) => ((a % n) + n) % n

export interface Sun {
  /** Degrees above the horizon, refraction not included. */
  elevation: number
  /** Degrees clockwise from north. */
  azimuth: number
  declination: number
  /** Minutes by which a sundial is ahead of the mean clock. */
  equationOfTime: number
}

/** `day` fixes the season (ms since 1970, UTC); `hours` is the UTC clock and may be smoothed separately. */
export function sunAt(day: number, hours: number, lat: number, lon: number): Sun {
  const T = (day / 86400000 + 2440587.5 - 2451545) / 36525
  const L0 = mod(280.46646 + T * (36000.76983 + 0.0003032 * T), 360)
  const M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * R
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const C = Math.sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M) * (0.019993 - 0.000101 * T) + Math.sin(3 * M) * 0.000289
  const omega = (125.04 - 1934.136 * T) * R
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * R
  const eps = (23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - 0.001813 * T))) / 60) / 60 + 0.00256 * Math.cos(omega)) * R
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda))
  const y = Math.tan(eps / 2) ** 2
  const l = L0 * R
  const eot = (4 / R) * (y * Math.sin(2 * l) - 2 * e * Math.sin(M) + 4 * e * y * Math.sin(M) * Math.cos(2 * l) - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * M))
  const H = (mod(hours * 60 + eot + 4 * lon, 1440) / 4 - 180) * R
  const p = lat * R
  const el = Math.asin(Math.sin(p) * Math.sin(decl) + Math.cos(p) * Math.cos(decl) * Math.cos(H))
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(decl) * Math.cos(p))
  return { elevation: el / R, azimuth: mod(az / R + 180, 360), declination: decl / R, equationOfTime: eot }
}

export const sunAtTime = (ms: number, lat: number, lon: number) => sunAt(ms, (ms % 86400000) / 3600000, lat, lon)

/** Azimuth is clockwise from north; the world is x east, y up, z south. */
export function sunVector(s: Sun): [number, number, number] {
  const c = Math.cos(s.elevation * R)
  return [Math.sin(s.azimuth * R) * c, Math.sin(s.elevation * R), -Math.cos(s.azimuth * R) * c]
}
