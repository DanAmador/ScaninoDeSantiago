import type * as THREE from 'three'
import { Fn, cameraPosition, clamp, dot, exp, float, length, max, mix, normalize, pow, positionWorld, sRGBTransferEOTF, smoothstep, uniform, uniformArray, vec3, fract } from 'three/tsl'
import { U } from '../shared'

/** The air, sun and haze of shared.ts for node materials. The same uniforms, so both always show the same hour.
 *  Vectors are shared as objects; numbers are read again before every picture. */
const num = (u: { value: number }) => uniform(u.value).onRenderUpdate(() => u.value)
export const uTime = num(U.uTime)
export const uSun = uniform(U.uSun.value)
export const uDay = num(U.uDay)
const uAir = uniformArray(U.uAir.value as unknown as THREE.Vector3[], 'vec3')
const uMurk = uniform(U.uMurk.value)
const uGround = uniform(U.uGround.value)
const uRoom = num(U.uRoom)
const uFog = num(U.uFog)
const air = (i: number) => uAir.element(i) as any
/** What the scans around here make of the greens of fields. */
export const leaf = uniform(U.uLook.value[1]) as any

/** Same as sky() in shared.ts. */
export const sky = Fn(([d]: any[]) => {
  const h = normalize(d.xz.add(1e-5))
  const w = clamp(dot(h, normalize(uSun.xz.add(1e-5))).mul(0.5).add(0.5), 0, 1).toVar()
  const high = smoothstep(0.25, 0.95, uSun.y)
  const w1 = mix(pow(w, 3.5), 0.5, high)
  const w2 = mix(w.mul(w), 0.5, high).toVar()
  const c = mix(mix(air(1), air(0), w1), mix(air(3), air(2), w2), smoothstep(0, 0.2, d.y)).toVar()
  c.assign(mix(c, air(4), smoothstep(0.1, 0.75, d.y)))
  c.assign(mix(c, mix(air(5), air(0), w2.mul(0.14)), smoothstep(0, 0.42, d.y.negate())))
  c.assign(mix(c, air(6), smoothstep(0.35, 1, d.y.negate())))
  const s = max(dot(d, uSun), 0).toVar()
  const up = smoothstep(-0.1, 0.02, uSun.y).mul(smoothstep(-0.12, 0.03, d.y))
  c.addAssign(air(7).min(1.4).mul(up).mul(pow(s, 12).mul(0.07).add(pow(s, 180).mul(0.16))))
  return mix(c, uGround.mul(0.22), uRoom)
})
const toned = (c: any, keep: number) => mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, keep)
export const sunLight = () => toned(air(7), 0.62).mul(0.92)
export const skyFill = () => toned(air(8), 0.45)

export const haze = Fn(([d, h]: any[]) => {
  const f = float(1).sub(exp(pow(d.mul(uFog), 1.25).negate())).mul(mix(1, 0.62, smoothstep(20, 420, h)))
  const murk = uMurk.x.mul(float(1).sub(exp(max(0, d.sub(uMurk.y)).div(uMurk.z).mul(-2.3))))
  return max(float(1).sub(float(1).sub(f).mul(float(1).sub(murk))), uRoom)
})

/** The site mixes its colours as they appear on the screen. three turns a node's colour into screen values itself,
 *  so this undoes that step: what goes in here is what is seen. */
export const seen = (c: any) => sRGBTransferEOTF(c.max(0))

/** Paint in the light of the hour and behind the site's own haze, as towns.ts does it. */
export const lit = Fn(([paint, n]: any[]) => {
  const to = positionWorld.sub(cameraPosition).toVar()
  const d = length(to).toVar()
  const day = mix(paint.mul(vec3(0.6, 0.6, 0.66)), paint, uDay)
  const sun = max(dot(n, uSun).add(0.12).div(1.12), 0).mul(smoothstep(-0.02, 0.05, uSun.y))
  const c = day.mul(skyFill().mul(n.y.mul(0.16).add(0.84)).add(sunLight().mul(sun).mul(0.66)))
  return mix(c, sky(to.div(d)), haze(d, positionWorld.y))
})
/** Same as hash12() in shared.ts. */
export const hash12 = Fn(([p]: any[]) => {
  const q = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
})
