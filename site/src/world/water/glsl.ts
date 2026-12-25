import * as THREE from 'three'
import { ripples } from './ripples'

/** One set for the sea of the map and for every water in a scan: the same waves at the same moment, so they join. */
export const W = {
  uRip: { value: undefined as unknown as THREE.Texture },
  uRipAt: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  /** The open sea: how rough, and its colour here, which scans by the coast may tune. */
  uSwell: { value: 1 },
  /** 1: fewer layers of waves. */
  uLite: { value: 0 },
  uSea: { value: new THREE.Vector3(0.06, 0.2, 0.3) },
  uSeaClear: { value: 6 },
  /** Seconds since the start; stands still with "reduce motion". */
  uFlow: { value: 0 },
}
export const wake = () => (W.uRip.value ??= ripples((t) => (W.uRip.value = t)))

/** After GLSL of shared.ts, whose sky, haze and light it uses. */
export const WATER = /* glsl */ `
uniform sampler2D uRip;
uniform vec4 uRipAt[8];
uniform float uSwell, uFlow, uLite;
uniform vec3 uSea;
uniform float uSeaClear;
// Slope of the surface at a point. gone: roughness that is too small to be seen from here. high: height of the waves, about -2 to 2.
// w: steepness of the waves in four sizes, largest first. px, pz: how far a pixel reaches.
vec2 ripple(vec2 xz, vec2 px, vec2 pz, vec4 w, out float gone, out float high) {
  vec2 s = vec2(0.0);
  gone = 0.0; high = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = w[i / 2] * 0.7071;
    if (uLite > 0.5) { if (i == 1 || i == 3 || i == 7) continue; if (i != 4 && i != 5) a *= 1.4142; }
    if (a <= 0.0) continue;
    vec4 l = uRipAt[i];
    mat2 m = mat2(l.x, -l.y, l.y, l.x);
    vec4 t = textureGrad(uRip, m * xz + l.zw, m * px, m * pz);
    float k = 1.0 / length(l.xy);
    s += a * k * vec2(l.x * t.x - l.y * t.y, l.y * t.x + l.x * t.y);
    gone += a * a * max(t.a - 0.5 * dot(t.xy, t.xy), 0.0);
    if (i < 4) high += 0.5 * t.b * w[i / 2] / max(w.x, 1e-4);
  }
  return s;
}
// A single layer as plain noise, about -2 to 2.
float ripNoise(vec2 xz, float size, vec2 px, vec2 pz) { return textureGrad(uRip, xz / size, px / size, pz / size).b; }

// Light that comes back from water. body: what is seen in it, lit. mirror: what stands around it, a: how much of that there is.
// Added as light adds up, not as screen numbers do: a faint mirror on dark water is well seen.
vec3 watery(vec2 slope, float gone, vec3 dir, vec3 body, vec4 mirror, float sheen) {
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float nv = max(dot(n, -dir), 0.0), rough = sqrt(gone);
  // Rough water seen flat never becomes a mirror: one looks at the sides of its waves.
  float f = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * rough)) / (1.0 + 22.7 * pow(rough, 1.5));
  vec3 r = reflect(dir, n);
  r.y = abs(r.y) + 0.9 * rough;
  r = normalize(r);
  f = min(1.0, f * sheen);
  vec3 m = mix(sky(r), mirror.rgb, mirror.a);
  vec3 c = mix(body * body, m * m, f);
  // The sun, once for every facet that happens to face it: sharp sparks nearby, a broad path of light far away.
  float up = smoothstep(-0.01, 0.05, uSun.y) * (1.0 - uRoom) * (1.0 - mirror.a);
  if (up > 0.0) {
    vec3 h = normalize(uSun - dir);
    vec2 d = -h.xz / max(h.y, 0.05) - slope;
    float s2 = gone + 0.0007;
    float p = exp(-0.5 * dot(d, d) / s2) / (6.2832 * s2);
    float fh = 0.02 + 0.98 * pow(1.0 - max(dot(h, -dir), 0.0), 5.0);
    float g = fh * p / (4.0 * max(nv, 0.12) * pow(max(h.y, 0.2), 4.0)) * max(uSun.y, 0.06) * 3.14;
    c += sunLight() * 1.35 * (1.0 - exp(-g * 0.55)) * up;
  }
  return sqrt(c);
}
vec3 seaLight() { return skyFill() + max(uSun.y, 0.0) * smoothstep(-0.02, 0.05, uSun.y) * sunLight(); }
vec3 seaBody(vec2 slope, vec3 dir) {
  // Light that comes through the backs of the waves is greener.
  float through = max(0.0, dot(slope, normalize(uSun.xz + 1e-5))) * (0.4 + 0.6 * uDay);
  return (uSea + vec3(0.010, 0.075, 0.060) * min(through * 3.0, 1.0)) * mix(vec3(0.42, 0.46, 0.56), vec3(1.0), uDay) * mix(vec3(1.0), seaLight() * 0.62, 0.7);
}
// The open sea, the same for the map and for the scans. calm: 1 in harbours and estuaries, 2 on rivers and lakes.
vec3 openSea(vec2 xz, vec2 px, vec2 pz, vec3 dir, float calm, out vec2 slope, out float gone, out float high) {
  // Gusts: darker and brighter fields, as wide as bays.
  float gust = ripNoise(xz + vec2(uFlow * 3.0, 0.0), 5200.0, px, pz) + 0.6 * ripNoise(xz.yx + uFlow * 2.0, 1730.0, px, pz);
  vec4 w = vec4(0.030, 0.050, 0.070, 0.075) * uSwell * (1.0 + 0.22 * clamp(gust, -2.0, 2.0));
  w *= mix(vec4(1.0), vec4(0.0, 0.12, 0.35, 0.5), min(calm, 1.0));
  slope = ripple(xz, px, pz, w, gone, high);
  vec3 body = seaBody(slope, dir);
  // Inland it is brown and green, not blue.
  if (calm > 1.0) body = mix(body, vec3(0.115, 0.150, 0.130) * seaLight(), calm - 1.0);
  return watery(slope, gone, dir, body, vec4(0.0), 1.0);
}
float ridge(float n) { return 1.0 - min(abs(n) * 0.8, 1.0); }
// Surf: off is metres out from the shore. Waves come in rows, steepen, break in places, and leave lace behind.
// x: how white, y: how far the last wave has run up the shore, in metres, z: how much air is in the water.
// wild: 0 to 1, white water far out as well, over reefs and bars.
vec3 surf(vec2 xz, vec2 px, vec2 pz, float off, float force, float wild) {
  float a = ripNoise(xz, 830.0, px, pz), b = ripNoise(xz + 97.0, 293.0, px, pz), c = ripNoise(xz.yx, 71.0, px, pz);
  float run = off / 24.0 + 0.55 * a + 0.22 * b + 0.05 * c + uFlow / 8.5;
  float id = floor(run), f = run - id;
  float strong = smoothstep(-0.7, 1.1, b + 1.3 * (hash12(vec2(mod(id, 251.0), 3.0)) - 0.5) + 0.5 * a);
  float reach = (36.0 + 20.0 * a) * force;
  float zone = max(1.0 - smoothstep(0.35 * reach, max(reach, 1.0), off), wild * (0.85 + 0.15 * c));
  strong = max(strong, wild * (0.75 + 0.25 * b));
  // The front stands nearest to the shore, its trail lies behind it.
  float front = smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.08, 0.32 + 0.1 * c, f));
  float trail = 1.0 - smoothstep(0.1, 0.95, f);
  float swash = (2.2 + 1.2 * b) * force * (0.5 + 0.5 * sin(uFlow * 0.74 + 2.0 * a + c));
  float d = zone * strong * (0.74 * front + 0.42 * trail) + 0.20 * zone + wild * (0.30 + 0.12 * a + 0.10 * c);
  // Against stone and sand it never quite stops.
  d = max(d, (0.55 + 0.12 * c) * (1.0 - smoothstep(0.5, 5.0 + 4.0 * force, abs(off - swash))));
  d = clamp(d, 0.0, 0.95) * min(force * 1.2, 1.0) * smoothstep(-2.5, 0.5, off + swash);
  if (d < 0.01) return vec3(0.0, swash, 0.0);
  // Foam is threads around holes, in every size. The denser it is, the more of them close.
  vec2 w = vec2(ripNoise(xz + uFlow * vec2(0.3, 0.1), 23.0, px, pz), ripNoise(xz.yx, 31.0, px, pz)) * 0.9;
  float t = 0.36 * ridge(ripNoise(xz + w + vec2(uFlow * 0.25, 0.0), 17.3, px, pz)) + 0.36 * ridge(ripNoise(xz.yx * vec2(1.0, -1.0) + w + vec2(0.0, uFlow * 0.18), 6.7, px, pz)) + 0.28 * ridge(ripNoise(xz + 0.5 * w, 2.3, px, pz));
  float white = smoothstep(1.0 - d, 1.45 - 0.6 * d, t + 0.10);
  // Threads finer than a pixel are only a paler sea.
  white = mix(white, d * d * 0.85, smoothstep(0.15, 1.6, max(length(px), length(pz))));
  return vec3(clamp(white, 0.0, 0.95), swash, d);
}
// At night what is white is only a little paler than the sea.
float nightly() { return mix(0.22, 1.0, smoothstep(0.0, 0.7, uDay)); }
vec3 foamLight() { return vec3(0.93, 0.95, 0.95) * min(seaLight() * 0.80, vec3(1.02)) * nightly(); }
// Shallow water shows its ground. deep: metres, clear: metres one can see.
vec3 shoal(vec3 c, vec3 ground, float deep, float clear) { return mix(c, ground * exp(-deep * vec3(1.9, 0.55, 0.45) / clear), exp(-deep / clear)); }
// Sea by the shore, in a scan as on the map.
// zone: -1 sand just below the surface, 0 as usual, 1 white water.
vec3 shoreSea(vec3 c, vec2 xz, vec2 px, vec2 pz, vec3 dir, float off, float force, float zone, out float swash) {
  swash = 0.0;
  if (off > 260.0 && abs(zone) < 0.02) return c;
  float sand = max(-zone, 0.0), wild = max(zone, 0.0);
  // The lower one looks, the more it is only the sky that one sees.
  float through = 1.0 - 0.75 * pow(1.0 - max(-dir.y, 0.0), 4.0);
  vec3 light = seaLight() * nightly(), s = surf(xz, px, pz, off, max(force * uSwell * (1.0 - 0.6 * sand), wild), wild);
  if (sand > 0.0) {
    // Over sand it is beige, then a greyish green, then blue. The ground is uneven, in long bars.
    float k = max(0.0, 0.10 + 2.2 * pow(1.0 - sand, 1.7) + (0.22 * ripNoise(xz, 330.0, px, pz) + 0.10 * ripNoise(xz.yx, 97.0, px, pz)) * (1.2 - sand));
    c = mix(c, vec3(0.62, 0.54, 0.44) * light * 0.82 * exp(-k * vec3(0.95, 0.42, 0.50)), exp(-0.55 * k) * through * smoothstep(0.0, 0.25, sand));
  }
  // Behind the surf, in bays and rivers, there is mud in it.
  c = mix(c, shoal(c, mix(vec3(0.075, 0.085, 0.070), vec3(0.21, 0.29, 0.27), force) * light, 0.5 + max(off, 0.0) * 0.1, uSeaClear * mix(0.20, 0.45, force)), through * (1.0 - sand));
  c = mix(c, vec3(0.23, 0.38, 0.42) * light, 0.45 * s.z);
  swash = s.y;
  return mix(c, foamLight(), s.x);
}
`
