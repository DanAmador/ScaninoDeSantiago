import * as THREE from 'three'
import { DATA_BASE, PHONE } from '../config'
import type { TerrainMeta } from '../journey'
import { ask, file, final, later, patient } from '../net'
import { inflate } from './inflate'
import { GLSL, PLACE_SLOTS, U } from './shared'

const vert = /* glsl */ `
${GLSL}
attribute float aH, aC, aD;
attribute vec2 aG, aGC;
attribute float aW;
varying float vW;
uniform float uMorph[9];
uniform float uSize, uFine;
varying vec3 vWorld;
varying vec2 vLocal;
varying vec2 vGrad;
varying float vH, vD;
void main() {
  vec2 e = position.xz / uSize;
  float w = 1.0;
  if (uFine > 1.5) w = uMorph[4];
  else if (uFine > 0.5) {
    // Neighbouring blocks agree on this weight along shared edges, which keeps the surface closed.
    for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
      float dx = i == 0 ? e.x : (i == 1 ? 0.0 : 1.0 - e.x);
      float dz = j == 0 ? e.y : (j == 1 ? 0.0 : 1.0 - e.y);
      float d = (i == 1 && j == 1) ? 0.0 : max(dx, dz);
      w = min(w, mix(uMorph[j * 3 + i], 1.0, smoothstep(0.0, 0.25, d)));
    }
  }
  float h = mix(aC, aH, w);
  vGrad = mix(aGC, aG, w);
  vec4 wp = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  vH = h;
  vW = uFine > 1.5 ? aW * w : 0.0;
  h = settle(h, wp.xz);
  vD = aD;
  vLocal = position.xz;
  wp.y += (vH > 0.0 ? h : max(h, 0.0)) * uExag;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

const frag = /* glsl */ `
precision highp float;
${GLSL}
uniform float uSize, uFine;
uniform int uMask;
uniform vec4 uCut[SLOTS];
uniform sampler2D uPatch;
uniform vec3 uPatchTint;
uniform vec2 uShift;
uniform sampler2D uAreas;
uniform vec4 uAreaBox;
uniform sampler2D uCover, uKind;
uniform vec4 uCoverBox;
uniform float uCoverOn;
varying float vW;
varying vec3 vWorld;
varying vec2 vLocal;
varying vec2 vGrad;
varying float vH, vD;

float vnoise(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  #define L(o) hash12(mod(i + o, period) + 7.0)
  return mix(mix(L(vec2(0,0)), L(vec2(1,0)), f.x), mix(L(vec2(0,1)), L(vec2(1,1)), f.x), f.y);
}
// Offset to, and a random number for, the nearest scattered point: clumps, fields, tufts. Repeats every 4096 m.
vec4 cells(vec2 p, float size) {
  vec2 q = p / size, i = floor(q), f = q - i;
  float period = 4096.0 / size;
  vec4 best = vec4(0.0, 0.0, 9.0, 0.0);
  float second = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)), id = mod(i + o, period) + 3.0;
    float a = hash12(id), b = hash12(id + 57.0);
    vec2 v = o + 0.15 + 0.7 * vec2(a, b) - f;
    float d = dot(v, v);
    if (d < best.z) { second = best.z; best = vec4(v, d, fract(a * 7.31 + b * 3.17)); }
    else second = min(second, d);
  }
  return vec4(best.xy, sqrt(second) - sqrt(best.z), best.w); // z is 0 on the border between two cells
}
// One simple look per ground type. bump tilts the surface so that the real sun shapes it.
// built says how much of the surroundings of a town cell is town as well: 0 in a hamlet, 1 in a city.
vec3 ground(int id, vec2 p, float n2, float steep, float dist, float built, inout vec2 bump) {
  float detail = 1.0 - smoothstep(2500.0, 7500.0, dist), fine = 1.0 - smoothstep(500.0, 2200.0, dist);
  if (id == 1) { // forest: rounded crowns in clumps
    vec2 w = p + (vec2(vnoise(p / 8.0, 512.0), vnoise(p / 8.0 + 17.0, 512.0)) - 0.5) * 9.0;
    vec4 c = cells(w, 32.0);
    bump += c.xy * 0.55 * smoothstep(0.0, 0.5, c.z) * detail;
    vec4 s = cells(w + 9.0, 16.0);
    bump += s.xy * 0.70 * smoothstep(0.0, 0.5, s.z) * fine + (vec2(vnoise(p / 4.0, 1024.0), vnoise(p / 4.0 + 41.0, 1024.0)) - 0.5) * 0.7 * fine;
    vec3 col = mix(vec3(0.095, 0.185, 0.120), vec3(0.165, 0.235, 0.115), c.w * 0.7);
    col *= 0.86 + 0.28 * vnoise(p / 64.0 + 9.0, 64.0);
    return col * mix(1.0, 0.80 + 0.26 * smoothstep(0.0, 0.6, c.z) + 0.14 * (s.w - 0.5) * fine, detail);
  }
  if (id == 2 || id == 3) { // fields and meadows: a patchwork with hedges, ploughed where crops grow
    vec4 c = cells(p + (n2 - 0.5) * 10.0, id == 2 ? 128.0 : 256.0);
    vec3 col = id == 2
      ? (c.w < 0.3 ? vec3(0.520, 0.445, 0.210) : c.w < 0.55 ? vec3(0.400, 0.310, 0.200) : c.w < 0.8 ? vec3(0.305, 0.345, 0.180) : vec3(0.430, 0.415, 0.255))
      : mix(vec3(0.262, 0.325, 0.172), vec3(0.352, 0.382, 0.215), c.w);
    float turn = c.w * 6.283;
    float along = dot(p, vec2(cos(turn), sin(turn)));
    if (id == 2) col *= 1.0 + 0.16 * sin(along * 0.42) * fine;
    else col *= 0.93 + 0.14 * vnoise(vec2(p.x + p.y, p.y * 4.0) / 32.0, 128.0);
    return mix(col, vec3(0.130, 0.205, 0.105), (1.0 - smoothstep(0.02, id == 2 ? 0.09 : 0.05, c.z)) * 0.75 * detail);
  }
  if (id == 4) { // scrub and heath: heather and gorse
    float a = vnoise(p / 16.0, 256.0), b = vnoise(p / 64.0 + 5.0, 64.0);
    vec3 col = mix(vec3(0.255, 0.270, 0.165), vec3(0.385, 0.265, 0.345), smoothstep(0.42, 0.62, b));
    return mix(col, vec3(0.540, 0.445, 0.160), smoothstep(0.66, 0.80, a) * detail);
  }
  if (id == 5 && steep < 0.5) { // beach: pale sand with ripples
    float w = sin((p.x * 0.8 + p.y * 0.3 + n2 * 22.0) * 0.30);
    return vec3(0.760, 0.665, 0.490) * (1.0 + 0.05 * w * fine);
  }
  if (id == 5 || id == 6) { // rock: broken grey layers
    vec4 c = cells(p, 64.0);
    bump += c.xy * 0.8 * detail;
    return mix(vec3(0.330, 0.325, 0.330), vec3(0.520, 0.490, 0.450), c.w) * (0.86 + 0.14 * sin(vH * 0.9 + n2 * 5.0));
  }
  if (id == 7) // wetland: reeds between dark water
    return mix(vec3(0.120, 0.200, 0.210), vec3(0.330, 0.345, 0.170), smoothstep(0.38, 0.55, vnoise(p / 32.0 + 3.0, 128.0)));
  if (id == 8) { // town: gardens and meadows between scattered houses, paving in dense centres
    vec4 c = cells(p + (n2 - 0.5) * 8.0, 64.0);
    vec3 garden = mix(vec3(0.262, 0.315, 0.180), vec3(0.365, 0.372, 0.235), c.w) * (0.92 + 0.16 * n2);
    garden = mix(garden, vec3(0.160, 0.215, 0.125), (1.0 - smoothstep(0.03, 0.10, c.z)) * 0.6 * detail);
    vec3 paved = vec3(0.440, 0.415, 0.380) * (0.90 + 0.20 * n2);
    // Further from the path than the model reaches, the city goes on as a drawing of roofs and streets.
    float drawn = smoothstep(420.0, 800.0, vD) * smoothstep(0.35, 0.8, built);
    if (drawn > 0.0) {
      vec4 h = cells(p + 21.0, 16.0);
      vec3 roof = h.w < 0.62 ? mix(vec3(0.430, 0.320, 0.260), vec3(0.505, 0.410, 0.335), fract(h.w * 5.0)) : mix(vec3(0.545, 0.515, 0.465), vec3(0.440, 0.420, 0.400), fract(h.w * 7.0));
      roof *= mix(1.0, 0.80 + 0.24 * smoothstep(0.0, 0.22, h.z), fine);
      vec3 block = mix(mix(vec3(0.440, 0.360, 0.305), vec3(0.480, 0.435, 0.380), c.w), roof, fine * 0.85 + 0.15 * detail);
      block = c.w > 0.90 ? garden : block;
      float street = 1.0 - smoothstep(0.07, 0.13 + 0.10 * (1.0 - fine), c.z);
      paved = mix(paved, mix(vec3(0.455, 0.400, 0.345), mix(block, vec3(0.490, 0.465, 0.425), street * mix(0.35, 0.8, fine)), detail), drawn);
    }
    return mix(garden, paved, smoothstep(0.30, 0.75, built + (n2 - 0.5) * 0.3));
  }
  return vec3(0.265, 0.310, 0.185);
}
void main() {
  if (uFine < 0.5) {
    ivec2 c = ivec2(clamp(floor(vLocal / 4096.0), 0.0, 3.0));
    if (((uMask >> (c.y * 4 + c.x)) & 1) == 1) discard;
  }
  if (uFine < 1.5) for (int k = 0; k < SLOTS; k++) {
    vec2 a = abs(vWorld.xz - uCut[k].xy);
    if (uCut[k].w > 0.5 && max(a.x, a.y) < uCut[k].z) discard;
  }
  vec3 toFrag = vWorld - cameraPosition;
  float dist = length(toFrag);
  vec3 dir = toFrag / dist;
  vec3 air = sky(dir);
  vec2 p = mod(vLocal + uShift, 4096.0);
  float n1 = vnoise(p / 256.0, 16.0), n2 = vnoise(p / 32.0, 128.0);
  float close = 1.0 - smoothstep(1500.0, 14000.0, dist);

  vec2 g = vGrad;
  g += (vec2(n2, vnoise(p / 32.0 + 31.0, 128.0)) - 0.5) * 0.09 * close;
  // Real ground types where the map reaches: patterns nearby, plain averaged colour far away.
  vec3 cover = vec3(0.0);
  float covered = 0.0, wet = 0.0;
  if (uCoverBox.z > 0.0) {
    vec2 q = (vWorld.xz - uCoverBox.xy) / uCoverBox.zw;
    if (all(greaterThan(q, vec2(0.001))) && all(lessThan(q, vec2(0.999)))) {
      covered = uCoverOn;
      float edge = 1.0 - smoothstep(5000.0, 8500.0, dist);
      cover = texture2D(uCover, q).rgb;
      if (edge > 0.0) {
        // Bent lookups and weighing the four nearest squares turn 64 m squares into natural, rounded outlines.
        vec2 bend = (vec2(vnoise(p / 64.0 + 11.0, 64.0), vnoise(p / 64.0 + 23.0, 64.0)) - 0.5) * 90.0
                  + (vec2(n2, vnoise(p / 32.0 + 31.0, 128.0)) - 0.5) * 36.0
                  + (vec2(vnoise(p / 8.0 + 3.0, 512.0), vnoise(p / 8.0 + 29.0, 512.0)) - 0.5) * 9.0 * (1.0 - smoothstep(600.0, 3000.0, dist));
        vec2 size = vec2(textureSize(uKind, 0));
        vec2 t = clamp((vWorld.xz + bend - uCoverBox.xy) / uCoverBox.zw, 0.0, 0.9999) * size - 0.5;
        ivec2 t0 = ivec2(floor(t));
        t -= floor(t);
        // This holds ten times the type, and in the last digit how built up the surroundings are.
        vec4 v = floor(vec4(texelFetch(uKind, t0, 0).r, texelFetch(uKind, t0 + ivec2(1, 0), 0).r, texelFetch(uKind, t0 + ivec2(0, 1), 0).r, texelFetch(uKind, t0 + ivec2(1, 1), 0).r) * 255.0 + 0.5);
        vec4 w = vec4((1.0 - t.x) * (1.0 - t.y), t.x * (1.0 - t.y), (1.0 - t.x) * t.y, t.x * t.y);
        vec4 ids = floor(v / 10.0 + 0.01);
        vec4 share = vec4(dot(w, vec4(equal(ids, vec4(ids.x)))), dot(w, vec4(equal(ids, vec4(ids.y)))), dot(w, vec4(equal(ids, vec4(ids.z)))), dot(w, vec4(equal(ids, vec4(ids.w)))));
        float most = max(max(share.x, share.y), max(share.z, share.w));
        float one = share.x == most ? ids.x : share.y == most ? ids.y : share.z == most ? ids.z : ids.w;
        vec4 rest = share * vec4(notEqual(ids, vec4(one)));
        float second = max(max(rest.x, rest.y), max(rest.z, rest.w));
        float two = rest.x == second ? ids.x : rest.y == second ? ids.y : rest.z == second ? ids.z : ids.w;
        vec4 towny = w * vec4(equal(ids, vec4(8.0)));
        float built = dot(towny, v - 80.0) / max(dot(towny, vec4(9.0)), 1e-3);
        vec2 bump = vec2(0.0);
        vec3 near = ground(int(one + 0.5), p, n2, length(vGrad), dist, built, bump);
        float mine = 1.0, band = 0.13 + dist * 6e-5;
        if (second > 0.0 && most - second < band) {
          // A soft border about ten metres wide, never narrower than a pixel.
          mine = 0.5 + 0.5 * smoothstep(0.0, 1.0, (most - second) / band);
          vec2 other = vec2(0.0);
          near = mix(ground(int(two + 0.5), p, n2, length(vGrad), dist, built, other), near, mine);
          bump = mix(other, bump, mine);
        }
        cover = mix(cover, near, edge * 0.66);
        g += bump * edge * covered;
        wet = covered * edge * (one == 9.0 ? mine : two == 9.0 ? 1.0 - mine : 0.0);
      }
    }
  }
  vec3 n = normalize(vec3(-g.x * uExag, 1.0, -g.y * uExag));

  // Land: no map colours. Wooded lowland, paler heather on the tops; cool by night, green by day.
  vec3 low = mix(vec3(0.105, 0.150, 0.170), vec3(0.205, 0.250, 0.190), uDay);
  vec3 mid = mix(vec3(0.165, 0.180, 0.215), vec3(0.275, 0.295, 0.225), uDay);
  vec3 top = mix(vec3(0.300, 0.255, 0.290), vec3(0.415, 0.370, 0.320), uDay);
  vec3 land = mix(low, mid, smoothstep(10.0, 220.0, vH));
  land = mix(land, top, smoothstep(220.0, 620.0, vH));
  // Mapped woods, parks and towns, as quiet changes of tone. Unmapped land stays plain.
  vec2 at = (vWorld.xz - uAreaBox.xy) / uAreaBox.zw;
  vec3 area = uAreaBox.z > 0.0 && all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0))) ? texture2D(uAreas, at).rgb : vec3(0.0);
  area = smoothstep(0.15, 0.85, area + (n2 - 0.5) * 0.25 * close * step(0.02, area));
  // Simplified river outlines can fold over a town beside the river. The town is right.
  area.b *= 1.0 - area.r;
  land = mix(land, land * vec3(0.68, 0.78, 0.74), area.g);
  land = mix(land, cover * mix(vec3(0.52, 0.58, 0.86), vec3(1.0), uDay), covered);
  area.r *= 1.0 - 0.55 * covered;
  float rim = area.r * (1.0 - area.r) * 4.0;
  vec3 street = mix(vec3(0.400, 0.310, 0.290), vec3(0.465, 0.440, 0.405), uDay);
  land = mix(land, street, area.r * mix(0.50, 0.72, smoothstep(5000.0, 12000.0, dist)));
  land = mix(land, street * 1.25, rim * 0.25 * smoothstep(5000.0, 12000.0, dist));
  land *= 1.0 + 0.45 * smoothstep(60000.0, 200000.0, uDist);
  land *= 0.84 + 0.22 * n1 + (0.10 * (n2 - 0.5) + 0.16 * (vnoise(p / 8.0, 512.0) - 0.5) * (1.0 - smoothstep(600.0, 4000.0, dist))) * close;
  land = mix(land, land * vec3(0.72, 0.84, 0.80), smoothstep(0.12, 0.45, length(vGrad)) * uDay * (1.0 - 0.6 * covered));
  float sun = max(dot(n, uSun), 0.0) * smoothstep(-0.02, 0.05, uSun.y);
  float skyLight = 0.55 + 0.45 * n.y;
  vec3 col = land * (skyLight * skyFill() + sun * sunLight());
  col += uAir[7] * pow(1.0 - max(dot(n, -dir), 0.0), 4.0) * sun * 0.10;

  // Atlantic and the rias.
  float rip = vnoise(p / 64.0 + vec2(uTime * 0.05, 0.0), 64.0) - 0.5;
  vec3 rn = normalize(vec3(rip * 0.10, 1.0, (n1 - 0.5) * 0.06));
  vec3 refl = reflect(dir, rn);
  refl.y = abs(refl.y);
  float fres = 0.10 + 0.90 * pow(1.0 - max(dot(-dir, rn), 0.0), 4.0);
  vec3 sea = mix(mix(vec3(0.070, 0.108, 0.180), vec3(0.115, 0.265, 0.345), uDay), sky(refl), fres * 0.85);
  sea += uAir[7] * pow(max(dot(refl, uSun), 0.0), 90.0) * 0.45 * smoothstep(-0.02, 0.05, uSun.y);
  sea = mix(sea, air, 0.94 * smoothstep(30000.0, 180000.0, dist));
  float shore = fwidth(vH) + 0.4;
  float isSea = 1.0 - smoothstep(0.25, 0.25 + 2.0 * shore, vH); // open water is exactly 0 m in part of the source;
  isSea = max(isSea, max(area.b, wet * step(vH, 60.0)));
  col = mix(col, sea, isSea);
  col += uAir[0] * 0.10 * 4.0 * isSea * (1.0 - isSea) * (1.0 - smoothstep(60000.0, 200000.0, dist));

  // Beside a metric capture the land takes on its ground, patch by patch.
  if (uFine > 1.5) {
    vec4 own = texture2D(uPatch, vLocal / uSize);
    float w = smoothstep(0.50, 0.88, vW + (n2 - 0.5) * 0.55 + (vnoise(p / 5.0, 997.0) - 0.5) * 0.35);
    w *= step(0.001, vW);
    vec3 c = own.rgb * uPatchTint * (0.90 + 0.20 * vnoise(p / 1.5, 997.0));
    col = mix(col, c, w * (1.0 - isSea));
  }

  // Light spilled by the path.
  float spill = clamp(uDist * 0.016, 45.0, 900.0);
  col += vec3(1.0, 0.56, 0.24) * exp(-vD / spill) * (0.10 + 0.20 * land.g / 0.2) * (1.0 - uInside) * (1.0 - 0.8 * uDay);

  // Around a place the land takes on the capture's own ground colour, breaks into points of light,
  // and finally lets go.
  for (int k = 0; k < SLOTS; k++) {
    float amt = uPlace[k].w;
    if (amt < 0.001) continue;
    vec2 rel = vWorld.xz - uPlace[k].xy;
    float R = uPlace[k].z;
    float q = length(rel) / R;
    if (q < 4.0) {
      vec2 cell = rel / R * 26.0;
      float grain = vnoise(cell * 0.25 + 40.0, 997.0);
      float edge = 1.0 - smoothstep(0.25, 1.5, q + (grain - 0.5) * 0.9);
      // The scan's ground tone, but never brighter than the land it lies on.
      vec3 own = uPlaceColor[k] * uPatchTint;
      own *= min(1.0, dot(col, vec3(0.5)) * 1.25 / max(dot(own, vec3(0.5)), 0.01));
      col = mix(col, own, edge * amt * 0.6);
      vec2 id = floor(cell);
      float r = hash12(id + 91.0);
      float dot_ = 1.0 - smoothstep(0.05, 0.22, length(fract(cell) - 0.5 - (r - 0.5) * 0.5));
      float ring = (1.0 - smoothstep(1.0, 2.8, q)) * smoothstep(0.55, 1.1, q);
      col += mix(vec3(1.0, 0.70, 0.40), vec3(0.42, 0.30, 0.12), uDay) * dot_ * step(0.84, r) * ring * amt * (0.55 + 0.45 * sin(uTime * 1.3 + r * 40.0)) * 0.45;
      float gone = uPlaceGone[k];
      if (gone > 0.0) {
        float bite = gone * (1.0 - smoothstep(1.1, 2.6, q + (grain - 0.5) * 0.8));
        // First into mist, and only then away, so that it never looks like static.
        col = mix(col, air, smoothstep(0.0, 0.6, bite));
        if (bite > 0.8) discard;
      }
    }
  }
  // Inside a place, the near land dissolves and only the far ridges stay as company.
  if (uInside > 0.001) {
    float keep = mix(1.0, smoothstep(400.0, 1600.0, dist), uInside);
    col = mix(col, air, smoothstep(0.0, 0.6, 1.0 - keep));
    if (keep < 0.2) discard;
    col = mix(col, air, 0.45 * uInside);
  }

  float f = haze(dist, vH);
  float edgeKm = uFine > 0.5 ? 0.0 : smoothstep(15000.0, 32000.0, vD + (n1 - 0.5) * 2500.0);
  col = mix(col, air, clamp(max(f, edgeKm), 0.0, 1.0));
  gl_FragColor = vec4(col + (hash12(gl_FragCoord.xy + 3.0) - 0.5) / 255.0, 1.0);
}`

interface Block {
  bx: number
  bz: number
  h: Float32Array
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
}
/** Square of land around a metric capture, 4 m fine, that runs from its ground out to the survey. */
interface Patch {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  x: number
  z: number
  half: number
  n: number
  step: number
  own: Float32Array
  weight: Float32Array
  form: number
}

const boxOf = (p: Patch): Box => [p.x - p.half, p.z - p.half, p.x + p.half, p.z + p.half]

interface Fine extends Partial<Block> {
  bx: number
  bz: number
  state: 'empty' | 'loading' | 'ready'
  morph: number
  want: boolean
  far: boolean
}

const key = (x: number, z: number) => x + ',' + z
/** A piece of land: x0, z0, x1, z1. */
export type Box = [number, number, number, number]
const meet = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
/** Phones draw every second point of the land, and keep only those. */
const SKIP = PHONE ? 2 : 1

export class Terrain {
  group = new THREE.Group()
  private coarse = new Map<string, Block>()
  private fine = new Map<string, Fine>()
  private index = new Map<string, THREE.BufferAttribute>()
  private inFlight = 0
  private patches = new Map<string, Patch>()
  private none = { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) as THREE.Texture }
  private areas = { value: this.none.value }
  private areaBox = { value: new THREE.Vector4(0, 0, 0, 0) }
  private areaAt = [0, 0]
  private cover = { value: this.none.value }
  private kind = { value: this.none.value }
  private coverBox = { value: new THREE.Vector4(0, 0, 0, 0) }
  private coverAt = [0, 0]
  /** Ground types that come late, on a slow connection, are faded in. */
  private coverOn = { value: 1 }
  private drawn = false
  readonly tint = { value: new THREE.Vector3(1, 1, 1) }
  /** Called when the surface has changed, with where. */
  onChange?: (where: Box[]) => void
  private meta: TerrainMeta
  private credit: TerrainMeta
  /** Blocks are built one a frame. */
  private turn = Promise.resolve()

  constructor(meta: TerrainMeta) {
    this.credit = meta
    this.meta = { ...meta, fine: { ...meta.fine, n: meta.fine.n / SKIP, step: meta.fine.step * SKIP } }
    for (const [bx, bz] of meta.fine.blocks) this.fine.set(key(bx, bz), { bx, bz, state: 'empty', morph: 0, want: false, far: false })
  }

  async loadCoarse() {
    const L = this.meta.coarse
    const buf = await file(DATA_BASE + 'terrain/coarse.bin')
    await Promise.all(
      L.blocks.map(async ([bx, bz, off, len]) => {
        const raw = await inflate(buf.slice(off, off + len))
        const b = this.build(bx, bz, raw, L, 1, false)
        this.coarse.set(key(bx, bz), b)
        this.group.add(b.mesh)
      }),
    )
  }

  /** Real ground types: their colour, for the distance, and the type itself, for the patterns. */
  async loadCover() {
    const res = await patient((turn) => ask(DATA_BASE + 'landcover.json', { turn }))
    if (!res.type.includes('json')) return
    const m: { x: number; z: number; cell: number; width: number; height: number; attribution: string } = JSON.parse(new TextDecoder().decode(res.body))
    const bytes = await file(DATA_BASE + 'landcover.bin')
    // Average colour of each look in ground(), in the order of landcover.json classes.
    const look = [[0.265, 0.31, 0.185], [0.115, 0.185, 0.11], [0.395, 0.375, 0.21], [0.307, 0.353, 0.193], [0.33, 0.285, 0.23], [0.76, 0.665, 0.49], [0.425, 0.405, 0.39], [0.25, 0.285, 0.185], [0.56, 0.48, 0.395], [0.22, 0.29, 0.21]]
    const worker = new Worker(new URL('./cover.worker.ts', import.meta.url), { type: 'module' })
    const made = await new Promise<{ colour: Uint8Array; kind: Uint8Array; w: number; h: number }>((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = () => reject(new Error('ground types'))
      worker.postMessage({ bytes, W: m.width, H: m.height, look, half: PHONE }, [bytes.buffer])
    }).finally(() => worker.terminate())
    const tex = new THREE.DataTexture(made.colour, made.w, made.h)
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 4
    const kind = new THREE.DataTexture(made.kind, m.width, m.height, THREE.RedFormat)
    for (const t of [tex, kind]) {
      t.needsUpdate = true
      // Once it is on the graphics card, the copy here is only a burden.
      t.onUpdate = () => {
        t.image = { width: t.image.width, height: t.image.height, data: null as never }
        t.onUpdate = null as never
      }
    }
    this.cover.value = tex
    this.kind.value = kind
    if (this.drawn) this.coverOn.value = 0
    this.coverBox.value.set(0, 0, m.width * m.cell, m.height * m.cell)
    this.coverAt = [m.x, m.z]
    this.credit.attribution += ' ' + m.attribution
  }

  setAreas(tex: THREE.Texture, x: number, z: number, w: number, h: number) {
    this.areas.value = tex
    this.areaBox.value.set(0, 0, w, h)
    this.areaAt = [x, z]
  }

  /** Something made of land, so that its long shader can be prepared while the land itself is still on its way. */
  samples = () => [new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag }))]

  /** How much of the land around a point is in place, 0 to 1. */
  laid(x: number, z: number) {
    const { size } = this.meta.fine
    const near = [...this.fine.values()].filter((f) => Math.hypot((f.bx + 0.5) * size - x, (f.bz + 0.5) * size - z) < 5500)
    return near.length ? near.reduce((n, f) => n + (f.state === 'ready' ? 0.5 + 0.5 * f.morph : 0), 0) / near.length : 1
  }

  /** True once the finest surface of a block is fully in place. */
  settled(bx: number, bz: number) {
    return this.fine.get(key(bx, bz))?.morph === 1
  }

  private grid(n: number, stride: number) {
    const id = n + ':' + stride
    let a = this.index.get(id)
    if (!a) {
      const w = n + 1
      const out: number[] = []
      for (let j = 0; j < n; j += stride)
        for (let i = 0; i < n; i += stride) {
          const p = j * w + i
          const r = p + stride
          const d = p + stride * w
          out.push(p, d, r, r, d, d + stride)
        }
      a = new THREE.BufferAttribute(w * w > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1)
      this.index.set(id, a)
    }
    return a
  }

  /** `skip`: the file has that many times more points each way than are kept. */
  private build(bx: number, bz: number, raw: Uint8Array, L: { size: number; n: number; step: number; distUnit: number }, skip: number, fine: boolean): Block {
    const A = L.n * skip + 3
    const step = L.step / skip
    const count = A * A
    const full = new Int16Array(count)
    for (let i = 0; i < count; i++) {
      const zig = raw[i] | (raw[count + i] << 8)
      const d = (zig >>> 1) ^ -(zig & 1)
      const x = i % A
      const left = x ? full[i - 1] : 0
      const up = i >= A ? full[i - A] : 0
      const ul = x && i >= A ? full[i - A - 1] : 0
      full[i] = left + up - ul + d
    }
    const w = L.n + 1
    const N = w * w
    const pos = new Float32Array(N * 3)
    const h = new Float32Array(N)
    const g = new Float32Array(N * 2)
    const dist = new Float32Array(N)
    const u = this.meta.heightUnit
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        const a = (j * skip + 1) * A + i * skip + 1
        pos[k * 3] = i * L.step
        pos[k * 3 + 2] = j * L.step
        h[k] = full[a] * u
        g[k * 2] = ((full[a + 1] - full[a - 1]) * u) / (2 * step)
        g[k * 2 + 1] = ((full[a + A] - full[a - A]) * u) / (2 * step)
        dist[k] = raw[2 * count + a] * L.distUnit
      }
    let c = h
    let gc = g
    if (fine) {
      c = new Float32Array(N)
      gc = new Float32Array(N * 2)
      for (let k = 0; k < N; k++) {
        const s = this.coarseAt(bx * L.size + pos[k * 3], bz * L.size + pos[k * 3 + 2])
        c[k] = s[0]
        gc[k * 2] = s[1]
        gc[k * 2 + 1] = s[2]
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aH', new THREE.BufferAttribute(h, 1))
    geo.setAttribute('aC', new THREE.BufferAttribute(c, 1))
    geo.setAttribute('aG', new THREE.BufferAttribute(g, 2))
    geo.setAttribute('aGC', new THREE.BufferAttribute(gc, 2))
    geo.setAttribute('aD', new THREE.BufferAttribute(dist, 1))
    geo.setIndex(this.grid(L.n, fine ? 1 : SKIP))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(L.size / 2, 500, L.size / 2), L.size * 0.75 + 2500)
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { ...U, uAreas: this.areas, uAreaBox: this.areaBox, uCover: this.cover, uKind: this.kind, uCoverBox: this.coverBox, uCoverOn: this.coverOn, uMorph: { value: new Array(9).fill(0) }, uPatch: this.none, uPatchTint: this.tint, uShift: { value: new THREE.Vector2() }, uSize: { value: L.size }, uFine: { value: fine ? 1 : 0 }, uMask: { value: 0 } },
    })
    return { bx, bz, h, mesh: new THREE.Mesh(geo, mat) }
  }

  private coarseAt(x: number, z: number): [number, number, number] {
    const L = this.meta.coarse
    const bx = Math.floor(x / L.size)
    const bz = Math.floor(z / L.size)
    const b = this.coarse.get(key(bx, bz))
    if (!b) return [0, 0, 0]
    const g = b.mesh.geometry.getAttribute('aG').array
    const u = (x - bx * L.size) / L.step
    const v = (z - bz * L.size) / L.step
    // The surface as it is drawn, so that finer land starts exactly from it.
    const q = SKIP
    const i = Math.min(L.n - q, Math.floor(u / q) * q)
    const j = Math.min(L.n - q, Math.floor(v / q) * q)
    const f = (u - i) / q
    const t = (v - j) / q
    const w = (L.n + 1) * q
    const k = j * (L.n + 1) + i
    const mix = (a: ArrayLike<number>, m: number, o: number) =>
      (a[k * m + o] * (1 - f) + a[(k + q) * m + o] * f) * (1 - t) + (a[(k + w) * m + o] * (1 - f) + a[(k + w + q) * m + o] * f) * t
    return [mix(b.h, 1, 0), mix(g, 2, 0), mix(g, 2, 1)]
  }

  /** Height in metres of the surface as currently drawn. */
  height(x: number, z: number) {
    for (const p of this.patches.values()) {
      if (p.form <= 0 || Math.abs(x - p.x) >= p.half || Math.abs(z - p.z) >= p.half) continue
      const u = (x - p.x + p.half) / p.step
      const v = (z - p.z + p.half) / p.step
      const i = Math.floor(u)
      const j = Math.floor(v)
      const w = p.n + 1
      const k = j * w + i
      const a = u - i
      const b = v - j
      const mix = (g: ArrayLike<number>) => (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + w] * (1 - a) + g[k + w + 1] * a) * b
      const base = mix(p.mesh.geometry.getAttribute('aC').array)
      return Math.max(0, base + (mix(p.mesh.geometry.getAttribute('aH').array) - base) * p.form)
    }
    return this.survey(x, z)
  }

  /** The surveyed height alone, without captures. */
  survey(x: number, z: number) {
    const c = this.coarseAt(x, z)[0]
    const L = this.meta.fine
    const bx = Math.floor(x / L.size)
    const bz = Math.floor(z / L.size)
    const f = this.fine.get(key(bx, bz))
    if (!f?.h || f.morph <= 0) return Math.max(0, c)
    const w = L.n + 1
    const u = (x - bx * L.size) / L.step
    const v = (z - bz * L.size) / L.step
    const i = Math.min(L.n - 1, Math.floor(u))
    const j = Math.min(L.n - 1, Math.floor(v))
    const k = j * w + i
    const a = u - i
    const b = v - j
    const h = (f.h[k] * (1 - a) + f.h[k + 1] * a) * (1 - b) + (f.h[k + w] * (1 - a) + f.h[k + w + 1] * a) * b
    return Math.max(0, c + (h - c) * f.morph)
  }

  /** `next`: where a flight is going to land. The land there is made ready before the camera arrives. */
  update(dt: number, fx: number, fz: number, dist: number, ox: number, oz: number, next?: { x: number; z: number; dist: number }) {
    this.drawn = true
    if (this.coverBox.value.z > 0) this.coverOn.value = Math.min(1, this.coverOn.value + dt / 2)
    this.areaBox.value.x = this.areaAt[0] - ox
    this.areaBox.value.y = this.areaAt[1] - oz
    this.coverBox.value.x = this.coverAt[0] - ox
    this.coverBox.value.y = this.coverAt[1] - oz
    const L = this.meta.fine
    const range = (d: number) => (d > 45000 ? 0 : Math.min(PHONE ? 11000 : 19000, 5500 + d * 1.3))
    const reach = range(dist)
    const landing = next ? range(next.dist) : 0
    const changed: Box[] = []
    const queue: [number, Fine][] = []
    for (const f of this.fine.values()) {
      const d = Math.hypot((f.bx + 0.5) * L.size - fx, (f.bz + 0.5) * L.size - fz)
      // Beyond 8 km every second point is enough.
      f.far = d > (PHONE ? 3500 : 8000) + dist
      const e = next ? Math.hypot((f.bx + 0.5) * L.size - next.x, (f.bz + 0.5) * L.size - next.z) : Infinity
      const slack = f.state === 'empty' ? 1 : 1.35
      f.want = d < reach * slack || e < landing * slack
      if (f.want && f.state === 'empty') queue.push([Math.min(d, e), f])
      const to = f.want && f.state === 'ready' ? 1 : 0
      if (f.morph !== to) {
        const before = f.morph
        f.morph = to > f.morph ? Math.min(1, f.morph + dt / 1.1) : Math.max(0, f.morph - dt / 0.6)
        if (f.morph === to || (before < 0.5) !== (f.morph < 0.5)) changed.push([f.bx * L.size, f.bz * L.size, (f.bx + 1) * L.size, (f.bz + 1) * L.size])
      }
      if (!f.want && f.state === 'ready' && f.morph === 0) {
        this.group.remove(f.mesh!)
        f.mesh!.geometry.dispose()
        f.mesh!.material.dispose()
        f.mesh = f.h = undefined
        f.state = 'empty'
      }
    }
    queue.sort((a, b) => a[0] - b[0])
    for (const [, f] of queue) {
      if (this.inFlight >= 4) break
      void this.loadFine(f)
    }
    const masks = new Map<string, number>()
    for (const f of this.fine.values()) {
      if (f.state !== 'ready' || !f.mesh) continue
      const m = f.mesh.material.uniforms.uMorph.value as number[]
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) m[j * 3 + i] = this.fine.get(key(f.bx + i - 1, f.bz + j - 1))?.morph ?? 0
      f.mesh.geometry.setIndex(this.grid(L.n, f.far ? 2 : 1))
      f.mesh.position.set(f.bx * L.size - ox, 0, f.bz * L.size - oz)
      const cx = Math.floor(f.bx / 4)
      const cz = Math.floor(f.bz / 4)
      const k = key(cx, cz)
      masks.set(k, (masks.get(k) ?? 0) | (1 << ((f.bz - cz * 4) * 4 + (f.bx - cx * 4))))
    }
    const S = this.meta.coarse.size
    for (const [k, b] of this.coarse) {
      b.mesh.position.set(b.bx * S - ox, 0, b.bz * S - oz)
      b.mesh.material.uniforms.uMask.value = masks.get(k) ?? 0
    }
    let slot = 0
    for (const p of this.patches.values()) {
      p.mesh.position.set(p.x - p.half - ox, 0, p.z - p.half - oz)
      p.mesh.material.uniforms.uMorph.value[4] = p.form
      p.mesh.visible = p.form > 0
      if (slot < PLACE_SLOTS) U.uCut.value[slot++].set(p.x - ox, p.z - oz, p.half - 8, p.form > 0 ? 1 : 0)
    }
    for (; slot < PLACE_SLOTS; slot++) U.uCut.value[slot].w = 0
    if (changed.length) {
      for (const p of this.patches.values()) if (changed.some((b) => meet(b, boxOf(p)))) this.fit(p)
      this.onChange?.(changed)
    }
  }

  /** Lays a detailed square around a metric capture. Returns how far its ground must be raised to
   *  sit on the survey (0 when position and elevation agree perfectly). */
  addPatch(id: string, x: number, z: number, data: Uint8Array, cell: number, n: number) {
    const w = n + 1
    const N = w * w
    const rgba = data.slice(0, n * n * 4)
    const view = new DataView(data.buffer, data.byteOffset)
    const read = (i: number, j: number, f: (k: number) => number) => {
      // Corner value from the four cells around it.
      let s = 0
      for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) s += f(Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a)))
      return s / 4
    }
    const own = new Float32Array(N)
    let weight = new Float32Array(N)
    const pos = new Float32Array(N * 3)
    const dist = new Float32Array(N)
    const half = (n * cell) / 2
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        own[k] = read(i, j, (q) => view.getInt16(n * n * 4 + q * 2, true) / 100)
        weight[k] = read(i, j, (q) => rgba[q * 4 + 3] / 255)
        pos[k * 3] = i * cell
        pos[k * 3 + 2] = j * cell
        dist[k] = 1e4
      }
    // Outside the capture the weight falls off over about 80 m.
    for (let pass = 0; pass < 24; pass++) {
      const next = weight.slice()
      for (let j = 1; j < n; j++)
        for (let i = 1; i < n; i++) {
          const k = j * w + i
          next[k] = Math.max(weight[k], Math.max(weight[k - 1], weight[k + 1], weight[k - w], weight[k + w]) - 0.05)
        }
      weight = next
    }
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) weight[j * w + i] *= Math.min(1, Math.min(i, j, n - i, n - j) / 10)
    const tex = new THREE.DataTexture(rgba, n, n, THREE.RGBAFormat)
    tex.magFilter = tex.minFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    for (const k of ['aH', 'aC']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(N), 1))
    for (const k of ['aG', 'aGC']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(N * 2), 2))
    geo.setAttribute('aD', new THREE.BufferAttribute(dist, 1))
    geo.setAttribute('aW', new THREE.BufferAttribute(weight, 1))
    geo.setIndex(this.grid(n, 1))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(half, 500, half), half * 1.5 + 1500)
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { ...U, uAreas: this.areas, uAreaBox: this.areaBox, uCover: this.cover, uKind: this.kind, uCoverBox: this.coverBox, uCoverOn: this.coverOn, uPatch: { value: tex }, uPatchTint: this.tint, uShift: { value: new THREE.Vector2((((x - half) % 4096) + 4096) % 4096, (((z - half) % 4096) + 4096) % 4096) }, uMorph: { value: new Array(9).fill(0) }, uSize: { value: half * 2 }, uFine: { value: 2 }, uMask: { value: 0 } },
    })
    const p: Patch = { mesh: new THREE.Mesh(geo, mat), x, z, half, n, step: cell, own, weight, form: 0 }
    this.patches.set(id, p)
    this.group.add(p.mesh)
    this.fit(p)
  }

  /** Ground of the place in metres above the sea, chosen so capture and survey agree on average. */
  baseOf(id: string) {
    const p = this.patches.get(id)
    return p ? (p as Patch & { base: number }).base : undefined
  }
  setPatch(id: string, form: number) {
    const p = this.patches.get(id)
    if (!p || p.form === form) return
    const before = p.form
    p.form = form
    if (form === 0 || form === 1 || before === 0) this.onChange?.([boxOf(p)])
  }
  removePatch(id: string) {
    const p = this.patches.get(id)
    if (!p) return
    this.patches.delete(id)
    this.group.remove(p.mesh)
    p.mesh.geometry.dispose()
    p.mesh.material.uniforms.uPatch.value.dispose()
    p.mesh.material.dispose()
    this.onChange?.([boxOf(p)])
  }

  private routeDistance(x: number, z: number) {
    const L = this.meta.fine
    const f = this.fine.get(key(Math.floor(x / L.size), Math.floor(z / L.size)))
    if (!f?.mesh) return 1e4
    const i = Math.min(L.n - 1, Math.floor((x - f.bx * L.size) / L.step))
    const j = Math.min(L.n - 1, Math.floor((z - f.bz * L.size) / L.step))
    return f.mesh.geometry.getAttribute('aD').array[j * (L.n + 1) + i]
  }

  private fit(p: Patch) {
    const g = p.mesh.geometry
    const at = (k: string) => g.getAttribute(k) as THREE.BufferAttribute
    const w = p.n + 1
    const land = at('aC').array as Float32Array
    const off: number[] = []
    for (let k = 0; k < land.length; k++) {
      land[k] = this.survey(p.x - p.half + (k % w) * p.step, p.z - p.half + Math.floor(k / w) * p.step)
      if (p.weight[k] > 0.97) off.push(land[k] - p.own[k])
    }
    const dist = at('aD').array as Float32Array
    for (let k = 0; k < dist.length; k++) dist[k] = this.routeDistance(p.x - p.half + (k % w) * p.step, p.z - p.half + Math.floor(k / w) * p.step)
    at('aD').needsUpdate = true
    off.sort((a, b) => a - b)
    const base = off[off.length >> 1] ?? this.survey(p.x, p.z)
    ;(p as Patch & { base: number }).base = base
    const h = at('aH').array as Float32Array
    for (let k = 0; k < h.length; k++) {
      const t = Math.min(1, p.weight[k])
      const e = t * t * (3 - 2 * t)
      // Under the capture the land stays a hand's breadth lower, so its own ground is what shows.
      h[k] = land[k] + (base + p.own[k] - 0.5 * e - land[k]) * e
    }
    for (const [src, dst] of [[land, at('aGC').array], [h, at('aG').array]] as [Float32Array, Float32Array][])
      for (let j = 0; j < w; j++)
        for (let i = 0; i < w; i++) {
          const k = j * w + i
          const l = i ? k - 1 : k
          const r = i < p.n ? k + 1 : k
          const u = j ? k - w : k
          const d = j < p.n ? k + w : k
          dst[k * 2] = (src[r] - src[l]) / ((r - l) * p.step)
          dst[k * 2 + 1] = (src[d] - src[u]) / (((d - u) / w) * p.step)
        }
    for (const k of ['aC', 'aH', 'aG', 'aGC']) at(k).needsUpdate = true
  }

  private async loadFine(f: Fine) {
    f.state = 'loading'
    this.inFlight++
    try {
      const raw = await inflate(await file(`${DATA_BASE}terrain/f_${f.bx}_${f.bz}.bin`))
      await (this.turn = this.turn.then(() => new Promise<void>((r) => requestAnimationFrame(() => r()))))
      const b = this.build(f.bx, f.bz, raw, this.meta.fine, SKIP, true)
      f.h = b.h
      f.mesh = b.mesh
      f.state = 'ready'
      this.group.add(b.mesh)
    } catch (e) {
      console.warn('terrain block missing', f.bx, f.bz, e)
      // Until then, or for good, the coarse surface simply stays.
      if (final(e)) this.fine.delete(key(f.bx, f.bz))
      else void later(15000).then(() => (f.state = 'empty'))
    } finally {
      this.inFlight--
    }
  }
}
