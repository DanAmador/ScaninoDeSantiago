import * as THREE from 'three'

// The figure's material in the light of the site: the same sky, sun and haze as terrain and towns (world/shared.ts), so
// that he stands in their evening. Skinning is three's own. Colours come from the vertices, as seen on screen.
type Uniforms = Record<string, THREE.IUniform>

const vert = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vWorld, vPaint, vFacing;
void main() {
  #include <skinbase_vertex>
  vec3 objectNormal = normal;
  #include <skinnormal_vertex>
  vec3 transformed = position;
  #include <skinning_vertex>
  vec4 w = modelMatrix * vec4(transformed, 1.0);
  vWorld = w.xyz;
  vFacing = mat3(modelMatrix) * objectNormal;
  vPaint = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
/** `glsl` and `U`: GLSL and U of world/shared.ts. */
export function card(glsl: string, U: Uniforms) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { ...U, uShade: { value: 1 }, uFade: { value: 1 } },
    vertexShader: vert,
    fragmentShader: /* glsl */ `
precision highp float;
${glsl}
uniform float uShade, uFade; // sun that reaches him (0 under trees), and how much of him is there
varying vec3 vWorld, vPaint, vFacing;
void main() {
  if (uFade < 1.0 && uFade <= hash12(gl_FragCoord.xy)) discard;
  vec3 n = normalize(vFacing), to = vWorld - cameraPosition, paint = vPaint;
  float d = length(to);
  paint = mix(paint * vec3(0.60, 0.60, 0.66), paint, uDay);
  // As on the towns: card scatters a little light round the corner, the ground gives some back.
  float sun = max((dot(n, uSun) + 0.12) / 1.12, 0.0) * smoothstep(-0.02, 0.05, uSun.y) * uShade;
  vec3 col = paint * (skyFill() * (0.86 + 0.14 * n.y) + sunLight() * (sun * 0.66 + 0.07 * max(-n.y, 0.0) * smoothstep(0.0, 0.3, uSun.y)));
  // A thin rim of sky, so that he never sinks into what is behind him.
  float rim = pow(1.0 - abs(dot(n, to / d)), 3.0);
  col += skyFill() * paint * 0.22 * rim * (0.5 + 0.5 * n.y);
  gl_FragColor = vec4(mix(col, sky(to / d), haze(d, vWorld.y)), 1.0);
}`,
  })
}

/** Soft shadow on the ground beneath him: his limbs as rods between each spot and the sun, sharp at the feet, softer
 *  with height, and a little darkness where the feet touch. One quad, no shadow map, and it works on scans and land alike. */
export class Shade {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  constructor(private rods: THREE.Vector4[], glsl: string, U: Uniforms) {
    const n = rods.length / 2
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
      uniforms: { ...U, uRods: { value: rods }, uToSun: { value: new THREE.Vector3(0, 1, 0) }, uShade: { value: 1 }, uFade: { value: 1 } },
      vertexShader: /* glsl */ `varying vec3 vAt, vWorld; void main() { vAt = position; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
      fragmentShader: /* glsl */ `
precision highp float;
${glsl}
uniform vec4 uRods[${n * 2}];
uniform vec3 uToSun;
uniform float uShade, uFade;
varying vec3 vAt, vWorld; // metres in his own frame, and in the world
void main() {
  float light = 1.0, open = 1.0;
  for (int i = 0; i < ${n}; i++) {
    vec4 a = uRods[i * 2], b = uRods[i * 2 + 1];
    if (a.w <= 0.0) continue;
    // Nearest points of the ray to the sun and the rod.
    vec3 e = b.xyz - a.xyz, r = vAt - a.xyz;
    float k = dot(uToSun, e), ee = max(dot(e, e), 1e-5), c = dot(uToSun, r), f = dot(e, r);
    float s = clamp((f - k * c) / max(ee - k * k, 1e-5), 0.0, 1.0);
    float t = max(k * s - c, 0.0);
    float gap = length(r + uToSun * t - e * s) - a.w, soft = 0.012 + 0.035 * t;
    light *= 1.0 - (1.0 - smoothstep(-soft, soft, gap)) * step(0.0005, t);
    vec3 q = r - e * clamp(f / ee, 0.0, 1.0);
    open *= 1.0 - 0.55 * exp(-max(length(q) - a.w, 0.0) * 14.0);
  }
  float up = smoothstep(0.0, 0.12, uSun.y) * uShade;
  float dark = max(1.0 - light, 0.0) * 0.52 * up;
  dark = (1.0 - (1.0 - dark) * mix(1.0, open, 0.7)) * uFade;
  dark *= 1.0 - max(uMurk.x > 0.0 ? murk(distance(vWorld, cameraPosition)) : 0.0, uRoom);
  if (dark < 0.004) discard;
  gl_FragColor = vec4(0.085, 0.075, 0.080, dark);
}`,
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
    this.mesh.frustumCulled = false
  }
  /** After posing him: lays the sheet just as large as the shadow falls. `sun` in his own frame, `y`: height of the ground there. */
  lay(sun: THREE.Vector3, y = 0) {
    const L = this.mesh.material.uniforms.uToSun.value.copy(sun), at = this.mesh.geometry.attributes, k = Math.min(6, 1 / Math.max(L.y, 0.12))
    let [x0, z0, x1, z1] = [9, 9, -9, -9]
    for (const r of this.rods) if (r.w > 0) for (const t of [0, L.y > 0 ? (r.y - y) * k : 0]) {
      const [x, z, m] = [r.x - L.x * t, r.z - L.z * t, r.w + 0.12 + 0.03 * t]
      x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m); z0 = Math.min(z0, z - m); z1 = Math.max(z1, z + m)
    }
    ;[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].forEach(([x, z], i) => { at.position.setXYZ(i, x, y, z) })
    at.position.needsUpdate = true
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose() }
}
