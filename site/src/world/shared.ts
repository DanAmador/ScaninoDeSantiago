import * as THREE from 'three'
import { GRADED } from './setup'

export const PLACE_SLOTS = 3
/** Cells along one side of a capture's ground plan, see bake-splat-info.mjs */
export const HOLE = 128
const slots = <T,>(make: () => T) => Array.from({ length: PLACE_SLOTS }, make)

/** One set of uniforms shared by terrain, route, markers and sky, so everything moves together. */
export const U = {
  uTime: { value: 0 },
  uExag: { value: 1 },
  uDist: { value: 300000 },
  uFog: { value: 1 / 90000 },
  uProgress: { value: 0 },
  uView: { value: new THREE.Vector2(1, 1) },
  /** Real direction to the sun, and 0 (night, dusk) to 1 (full daylight) */
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uDay: { value: 0 },
  /** Colours of the air in the order of Air in light.ts, without tint */
  uAir: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
  /** x, z (relative to the rendering origin), radius, strength: small captures standing on the land */
  uPlace: { value: slots(() => new THREE.Vector4(0, 0, 1, 0)) },
  uPlaceColor: { value: slots(() => new THREE.Vector3(0.4, 0.38, 0.35)) },
  /** x, z, half width, strength: land drawn by a detailed patch instead */
  uCut: { value: slots(() => new THREE.Vector4(0, 0, 0, 0)) },
  /** The ground of an indoor scan that is looked at closely */
  uGround: { value: new THREE.Vector3(0.5, 0.48, 0.44) },
  /** How the colours of the map change here to match the scans: woods, fields, dry ground, roofs, walls */
  uLook: { value: Array.from({ length: 5 }, () => new THREE.Vector3(1, 1, 1)) },
  /** Ground covered by each metric capture, one layer each: houses stay right up to its real edge.
   *  uHole: half width of the layer in metres, 0 where a capture has none. */
  uHoles: { value: new THREE.DataArrayTexture(new Uint8Array(HOLE * HOLE * PLACE_SLOTS), HOLE, HOLE, PLACE_SLOTS) },
  uHole: { value: slots(() => 0) },
  /** Soft fog chosen for a scan: amount, and in metres where it starts and how deep it is. */
  uMurk: { value: new THREE.Vector3(0, 1, 1) },
  /** A film view of a scan, see film.ts: metres from the eye to what is sharp, and before and behind that; how soft it gets beyond, as a
   *  share of the height of the picture; and how far what lies right before the lens goes. */
  uFocus: { value: new THREE.Vector4(1, 1, 0, 0) },
  /** 1 while an indoor scan is looked at closely: no land and no sky around it, only a dark tone of its floor. */
  uRoom: { value: 0 },
  /** Where a building with several rooms stands, see hall.ts: its middle (relative to the rendering origin), half its size, and 1 while it does. */
  uHall: { value: new THREE.Vector4(0, 0, 1, 0) },
  uHallMap: { value: null as THREE.Texture | null },
  /** In such a building: height above which no points of a scan are drawn, and metres round the eye within which that holds. See splats.ts. */
  uLid: { value: new THREE.Vector2(1e6, 0) },
}

U.uHoles.value.format = THREE.RedFormat
U.uHoles.value.unpackAlignment = 1
U.uHoles.value.magFilter = U.uHoles.value.minFilter = THREE.LinearFilter
U.uHoles.value.needsUpdate = true

/** scan: 1 while the camera is beside a scan. Set by the scans, used by the light: a photograph
 *  carries its own light, so there the world leaves the painted dawn and joins it.
 *  ground: what its own ground makes of the dry ground around it.
 *  mist: the other way round, how thick the mist is here, for the edges of the scans. */
export const near = { scan: 0, mist: 0, /** 1 while the walk is beside Dan. */ walk: 0, /** 0.45 at night, 1 from sunrise on: how far a photograph may outshine the land. */ dawn: 1, ground: new THREE.Vector3(1, 1, 1) }

export const GLSL = /* glsl */ `
#define SLOTS ${PLACE_SLOTS}
uniform float uTime, uExag, uDist, uFog, uProgress, uDay;
uniform vec2 uView;
uniform vec3 uSun, uAir[9], uLook[5], uGround;
uniform vec4 uPlace[SLOTS];
uniform vec3 uPlaceColor[SLOTS];
uniform vec3 uMurk;
uniform vec4 uFocus;
uniform float uRoom;
uniform vec4 uHall;
uniform sampler2D uHallMap;
uniform vec2 uLid;
// A building with a floor of its own stands here (hall.ts): the land under it is not drawn.
bool underHall(vec2 at) {
  if (uHall.w <= 0.0) return false;
  vec2 q = (at - uHall.xy) / (2.0 * uHall.z) + 0.5;
  return min(q.x, q.y) > 0.0 && max(q.x, q.y) < 1.0 && textureLod(uHallMap, q, 0.0).r > 0.5;
}
${GRADED}
// The sky and all haze. Its bright side follows the real sun.
vec3 sky(vec3 d) {
  vec2 h = normalize(d.xz + vec2(1e-5));
  float w = clamp(dot(h, normalize(uSun.xz + vec2(1e-5))) * 0.5 + 0.5, 0.0, 1.0);
  // With the sun high its direction along the horizon matters less.
  float high = smoothstep(0.25, 0.95, uSun.y);
  float w1 = mix(pow(w, 3.5), 0.5, high), w2 = mix(w * w, 0.5, high);
  vec3 horizon = mix(uAir[1], uAir[0], w1);
  vec3 band = mix(uAir[3], uAir[2], w2);
  vec3 c = mix(horizon, band, smoothstep(0.0, 0.20, d.y));
  c = mix(c, uAir[4], smoothstep(0.10, 0.75, d.y));
  vec3 below = mix(uAir[5], uAir[0], w2 * 0.14);
  c = mix(c, below, smoothstep(0.0, 0.42, -d.y));
  c = mix(c, uAir[6], smoothstep(0.35, 1.0, -d.y));
  float s = max(dot(d, uSun), 0.0);
  float up = smoothstep(-0.10, 0.02, uSun.y) * smoothstep(-0.12, 0.03, d.y);
  c += min(uAir[7], vec3(1.4)) * up * (pow(s, 12.0) * 0.07 + pow(s, 180.0) * 0.16);
  if (uRoom > 0.0) c = mix(c, uGround * 0.22, uRoom);
  return c;
}
// Light on land and towns. Photographs hold far less colour in their light than a painted sky does,
// so what stands beside a scan takes only part of it.
vec3 toned(vec3 c, float keep) { return mix(vec3(dot(c, vec3(0.30, 0.55, 0.15))), c, keep); }
vec3 sunLight() { return toned(uAir[7], 0.62) * 0.92; }
vec3 skyFill() { return toned(uAir[8], 0.45); }
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// How soft a film view is at this depth, as a share of the height of the picture. What lies before the focus gets soft faster, as in a
// real lens, but not without end: the largest points cost the most.
float soft(float z) { return uFocus.z * min(max(abs(z - uFocus.x) - uFocus.y, 0.0) / max(z, 0.05), 2.5); }
// What is right before a low lens would be a haze over the picture: near points go, the larger the sooner.
float closeBy(float z, float size) { return max(1.0 - smoothstep(0.35, 0.9, z), smoothstep(0.22, 0.6, size / max(z, 0.05)) * (1.0 - smoothstep(0.35, 0.7, z / uFocus.x))); }
float murk(float d) { return uMurk.x <= 0.0 ? 0.0 : uMurk.x * (1.0 - exp(-2.3 * max(0.0, d - uMurk.y) / uMurk.z)); }
float haze(float d, float h) {
  float f = 1.0 - exp(-pow(d * uFog, 1.25));
  f *= mix(1.0, 0.62, smoothstep(20.0, 420.0, h));
  if (uMurk.x > 0.0 || uRoom > 0.0) f = max(1.0 - (1.0 - f) * (1.0 - murk(d)), uRoom);
  return f;
}
`
