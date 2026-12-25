import * as THREE from 'three'
import { REDUCED_MOTION } from '../config'
import type { Dab } from './sight'
import { smooth } from './way'

/** What somebody sees who has found Dan. It hangs in the scan, in metres of the place.
 *  A drawn character may come here one day: another class with these four, and `reward` at the end of this file gives that one out.
 *  The game itself (finder.ts) knows nothing of how it looks. */
export interface Reward {
  readonly group: THREE.Object3D
  /** Begins, or begins anew. `at`: Dan's feet and head. `dabs`: the points Dan is made of in the scan, from the same metres. */
  play(at: { feet: THREE.Vector3; head: THREE.Vector3 }, dabs: Dab[], view: View): void
  /** Once per frame. False when it is over. */
  update(dt: number): boolean
  dispose(): void
}
/** size: how large to draw, in metres, so that it is small but plain to see from where the eye is. lift: metres its middle
 *  floats above the head, less where the top of the picture is near. */
export interface View {
  size: number
  lift: number
}

/** Seconds: together by, held until, gone. */
const [MEET, PART, OVER] = [1.05, 1.95, 3.1]
const MANY = 340
const RIBS = 9

/** The scallop shell of the way, as dots: ribs that fan out from the hinge, a wavy rim, and the two small ears. -1 to 1. */
export function shell(n: number) {
  const out: [number, number, number][] = []
  const fan = 1.18
  // The rim swells at every rib and dips between them.
  const rim = (a: number) => (0.93 + 0.07 * Math.cos((a / fan) * Math.PI * (RIBS - 1))) * (1 - 0.13 * (a / fan) ** 2)
  const put = (a: number, r: number) => out.push([Math.sin(a) * r * 1.03, Math.cos(a) * r * 1.55 - 0.72, r])
  const [edge, ears] = [Math.round(n * 0.26), Math.round(n * 0.07)]
  for (let i = 0; i < edge; i++) {
    const a = ((i + 0.5) / edge) * 2 * fan - fan
    put(a, rim(a))
  }
  for (let i = 0; i < ears; i++) {
    const x = ((i + 0.5) / ears) * 2 - 1
    out.push([x * 0.42, -0.78 + 0.16 * Math.abs(x), 0.1])
  }
  // Along a rib evenly, so that it reads as a line; the middle ones are the longest.
  const rest = n - edge - ears
  for (let i = 0; i < rest; i++) {
    const rib = i % RIBS
    const a = (rib / (RIBS - 1)) * 2 * fan - fan
    put(a, 0.1 + ((Math.floor(i / RIBS) + 0.5) / Math.ceil(rest / RIBS)) * (rim(a) - 0.16))
  }
  return out
}

/** Dan's own dabs fly up, are a scallop shell for a moment, and drift off. */
class Shell implements Reward {
  readonly group: THREE.Points
  private t = OVER
  private u = { uT: { value: 0 }, uSize: { value: 1 }, uMid: { value: new THREE.Vector3() }, uStill: { value: REDUCED_MOTION ? 1 : 0 }, uHalf: { value: 400 } }

  constructor() {
    const geo = new THREE.BufferGeometry()
    const rnd = new Float32Array(MANY * 4)
    let seed = 7
    for (let i = 0; i < rnd.length; i++) rnd[i] = (seed = (seed * 16807) % 2147483647) / 2147483647
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MANY * 3), 3))
    geo.setAttribute('aColour', new THREE.BufferAttribute(new Float32Array(MANY * 3), 3))
    geo.setAttribute('aShell', new THREE.BufferAttribute(new Float32Array(shell(MANY).flat()), 3))
    geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4))
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec3 aColour, aShell;
        attribute vec4 aRnd;
        uniform float uT, uSize, uStill, uHalf;
        uniform vec3 uMid;
        varying vec3 vColour;
        varying float vAlpha;
        void main() {
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          // Each sets off at its own moment, overshoots a little and swings back into its place.
          float go = clamp((uT - 0.22 * aRnd.x) / ${(MEET - 0.22).toFixed(2)}, 0.0, 1.0);
          float k = 1.0 - pow(1.0 - go, 3.0) * (1.0 - 1.1 * go);
          float out_ = clamp((uT - ${PART} - 0.35 * aRnd.y) / ${(OVER - PART - 0.35).toFixed(2)}, 0.0, 1.0);
          float turn = 6.2832 * aRnd.z;
          // The shell breathes once and the light runs over its ribs from below.
          float open_ = 0.93 + 0.07 * smoothstep(0.7, 1.3, uT);
          vec2 s = aShell.xy * vec2(open_, 1.0);
          vec3 there = uMid + (right * s.x + up * s.y) * uSize;
          vec3 swirl = (right * cos(turn + 3.0 * go) + up * sin(turn + 3.0 * go)) * sin(3.1416 * go) * uSize * (0.18 + 0.5 * aRnd.w);
          vec3 p = mix(position, there, k) + swirl;
          // Let go, they are carried off like seeds: outwards, up at first, and swaying.
          float e = out_ * out_ * (3.0 - 2.0 * out_);
          p += (right * (s.x * 0.75 + 0.18 * sin(turn + 5.0 * out_)) + up * (0.35 * s.y + 0.5 * aRnd.w * out_ - 0.25 * out_ * out_)) * uSize * e;
          p = mix(p, there, uStill);
          float light = exp(-pow((uT - ${MEET} - 0.05 - 0.62 * aShell.z) / 0.13, 2.0)) * (1.0 - uStill);
          vColour = aColour + light * vec3(0.42, 0.36, 0.24);
          float dab = uSize * mix(0.050, 0.092, aShell.z) * (0.8 + 0.4 * aRnd.y) * (1.0 + 0.35 * light);
          dab *= mix(0.45, 1.0, k) * (1.0 - 0.65 * out_);
          vAlpha = smoothstep(0.0, 0.10, uT - 0.12 * aRnd.x) * (1.0 - out_ * out_);
          if (uStill > 0.5) { vAlpha = smoothstep(0.0, 0.5, uT) * (1.0 - smoothstep(${PART}, ${OVER - 0.3}, uT)); dab = uSize * mix(0.050, 0.092, aShell.z); }
          vec4 v = viewMatrix * modelMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * v;
          gl_PointSize = max(1.5, dab * 2.0 * uHalf * projectionMatrix[1][1] / max(-v.z, 0.1));
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColour;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          // A soft dab, like the points of a scan, with a body.
          float a = vAlpha * (1.0 - smoothstep(0.55, 1.0, r));
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColour * (1.06 - 0.22 * r), a);
        }`,
    })
    this.group = new THREE.Points(geo, mat)
    this.group.renderOrder = 6
    this.group.frustumCulled = false
    const size = new THREE.Vector2()
    this.group.onBeforeRender = (gl) => void (this.u.uHalf.value = gl.getDrawingBufferSize(size).y / 2)
  }

  play({ feet, head }: { feet: THREE.Vector3; head: THREE.Vector3 }, dabs: Dab[], { size, lift }: View) {
    const geo = this.group.geometry
    const at = geo.attributes.position as THREE.BufferAttribute
    const colour = geo.attributes.aColour as THREE.BufferAttribute
    const rnd = geo.attributes.aRnd as THREE.BufferAttribute
    const place = geo.attributes.aShell as THREE.BufferAttribute
    const light = (c: number[]) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15
    const many = dabs.length ? Array.from({ length: MANY }, (_, i) => dabs[Math.floor((i * dabs.length) / MANY)]) : []
    // Dark ones to the hinge, light ones to the rim: so the shell is round, whatever it is made of.
    const order = Array.from({ length: MANY }, (_, i) => i).sort((a, b) => place.getZ(a) + 0.25 * rnd.getX(a) - place.getZ(b) - 0.25 * rnd.getX(b))
    many.sort((a, b) => light(a.colour) - light(b.colour))
    order.forEach((i, k) => {
      const d = many[k]
      if (d) at.setXYZ(i, d.at.x, d.at.y, d.at.z)
      else at.setXYZ(i, ...feet.clone().lerp(head, rnd.getY(i)).toArray())
      const [r, g, b] = lively(d?.colour ?? [0.95, 0.72, 0.42], k / MANY)
      colour.setXYZ(i, r, g, b)
    })
    at.needsUpdate = colour.needsUpdate = true
    this.u.uMid.value.copy(head).add(new THREE.Vector3(0, lift, 0))
    this.u.uSize.value = size
    this.t = 0
    this.u.uT.value = 0
    this.group.visible = true
  }
  update(dt: number) {
    if (this.t >= OVER) return false
    this.u.uT.value = this.t += dt
    return (this.group.visible = this.t < OVER)
  }
  dispose() {
    this.group.geometry.dispose()
    ;(this.group.material as THREE.Material).dispose()
  }
}
/** The colour keeps its tint from the scan, only as if a low sun fell on it: a shell of black shorts would be a hole in the picture.
 *  Dark dabs hardly have a colour of their own, so theirs is not blown up with the light. */
function lively([r, g, b]: [number, number, number], up: number): [number, number, number] {
  const l = r * 0.3 + g * 0.55 + b * 0.15
  const want = Math.max(0.42 + 0.46 * up, l)
  const k = 1.15 + 0.35 * smooth(0.1, 0.4, l)
  const mix = (v: number, warm: number) => Math.min(1, Math.max(0, (want + (v - l) * k) * warm))
  return [mix(r, 1.12 - 0.05 * up), mix(g, 0.99), mix(b, 0.78 + 0.12 * up)]
}

export const reward = (): Reward => new Shell()
