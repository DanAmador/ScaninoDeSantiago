import * as THREE from 'three'
import { DATA_BASE, PHONE } from '../config'
import type { TerrainMeta } from '../journey'
import { smooth } from './way'
import { ask, file, final, later, patient } from '../net'
import { inflate } from './inflate'
import type { Grade } from './setup'
import { GLSL, PLACE_SLOTS, U } from './shared'
import { W, WATER } from './water/glsl'
import { waters } from './water/waters'

/** How far the land has gone down to a shoreline that is coming in: uCoastBox.w, the first half of it. sunkBy() is the same. */
const SUNK = 'min(1.0, uCoastBox.w * 2.0)'
const sunkBy = (w: number) => Math.min(1, w * 2)
const vert = /* glsl */ `
${GLSL}
attribute float aH, aC, aD;
attribute vec2 aG, aGC;
attribute float aW, aL; // aL: metres by which the shoreline lowers it, see lowered()
varying float vW;
uniform float uMorph[9];
uniform float uSize, uFine, uLow;
uniform sampler2D uCoast;
uniform vec4 uCoastBox;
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
  float c = aC, own = aH + aL * uLow;
  vGrad = mix(aGC, aG, w);
  vec4 wp = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
  // The coarse heights smear cliffs out over the water. Where the survey says open sea, it lies flat. The finer land and the patches of the
  // scans bring that along in their heights, so that path, plants and houses ask for the same land that is drawn. Here it is only done for the
  // land far away, which nothing stands on: lowered() below is the same sum.
  vec2 qc = (wp.xz - uCoastBox.xy) / uCoastBox.z;
  float about = mix(c, own, w);
  if (uCoastBox.w > 0.0 && about < 60.0 && all(greaterThan(qc, vec2(0.03))) && all(lessThan(qc, vec2(0.97)))) {
    float v = (textureLod(uCoast, qc, 0.0).r * 255.0 - 128.0) / 127.0, bay = smoothstep(0.22, 0.34, textureLod(uCoast, qc, 6.0).r);
    float off = sign(v) * v * v * 400.0, sunk = ${SUNK};
    if (uFine < 1.5) c = mix(c, min(c, max(0.0, -off - 6.0) + 200.0 * smoothstep(-45.0, -70.0, off)), sunk * max(bay, smoothstep(14.0, 8.0, c)));
    vGrad *= 1.0 - sunk * max(bay, smoothstep(14.0, 8.0, about)) * smoothstep(-2.0, 6.0, off);
  }
  float h = mix(c, own, w);
  vH = h;
  vW = uFine > 1.5 ? aW * w : 0.0;
  vD = aD;
  vLocal = position.xz;
  wp.y += (vH > 0.0 ? h : max(h, 0.0)) * uExag;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`

const frag = /* glsl */ `
precision highp float;
${GLSL}
${WATER}
uniform float uSize, uFine;
uniform int uMask, uSelf;
uniform vec4 uCut[SLOTS];
uniform sampler2D uPatch;
uniform vec3 uPatchTint;
uniform vec4 uPatchLook;
uniform float uMelt;
uniform vec3 uDisc;
// The squares that lie under this one: what they lend to the land goes on in it. Their colours with how far they reach, and for each: where this
// square begins in it, its size, how far it has come; its colour settings; its disc; its melt.
uniform int uUnders;
uniform sampler2D uUnder0, uUnder1;
uniform vec4 uUnderAt[2], uUnderLook[2], uUnderDisc[2];
uniform vec2 uShift;
uniform sampler2D uAreas;
uniform vec4 uAreaBox;
uniform sampler2D uCover, uKind;
uniform vec4 uCoverBox;
uniform float uCoverOn;
uniform sampler2D uCoast;
uniform vec4 uCoastBox; // west, north, size, how far it has come in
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
// The same without cells or edges, for ground seen from close by: how high it is, -0.5 to 0.5, and how it slopes. Every size of it is turned
// another way, so that no rows show. The turns are whole numbers: that way it repeats every 4096 m like the others.
vec3 turf(vec2 p, mat2 turn, float k) {
  vec2 q = turn * p * k, i = floor(q), f = q - i;
  float period = 4096.0 * k;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = L(vec2(0,0)), b = L(vec2(1,0)), c = L(vec2(0,1)), d = L(vec2(1,1)), e = a - b - c + d;
  return vec3(a - 0.5 + (b - a) * u.x + (c - a) * u.y + e * u.x * u.y, (du * (vec2(b, c) - a + e * u.yx)) * turn);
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
    // Long strips rather than honeycombs, and neighbours of one family of colours.
    vec4 c = cells(vec2(p.x + p.y, p.y * 2.0 - p.x) + (n2 - 0.5) * 46.0, 256.0);
    vec3 col = id == 2
      ? (c.w < 0.3 ? vec3(0.455, 0.415, 0.225) : c.w < 0.5 ? vec3(0.400, 0.335, 0.215) : c.w < 0.8 ? vec3(0.325, 0.350, 0.185) : vec3(0.400, 0.395, 0.235))
      : mix(vec3(0.262, 0.325, 0.172), vec3(0.352, 0.382, 0.215), c.w);
    float turn = c.w * 6.283;
    float along = dot(p, vec2(cos(turn), sin(turn)));
    if (id == 2) col *= 1.0 + 0.16 * sin(along * 0.42) * fine;
    else col *= 0.93 + 0.14 * vnoise(vec2(p.x + p.y, p.y * 4.0) / 32.0, 128.0);
    return mix(col, vec3(0.130, 0.205, 0.105), (1.0 - smoothstep(0.01, 0.07, c.z)) * (0.25 + 0.6 * smoothstep(0.3, 0.7, n2)) * detail);
  }
  if (id == 4) { // scrub and heath: heather and gorse
    float a = vnoise(p / 16.0, 256.0), b = vnoise(p / 64.0 + 5.0, 64.0);
    vec3 col = mix(vec3(0.255, 0.270, 0.165), vec3(0.350, 0.275, 0.300), smoothstep(0.42, 0.62, b));
    return mix(col, vec3(0.540, 0.445, 0.160), smoothstep(0.66, 0.80, a) * detail);
  }
  if (id == 5 || id == 6) { // beach: pale sand with ripples, and rock where it is steep: broken grey layers
    float bare = id == 6 ? 1.0 : smoothstep(0.40, 0.75, steep);
    float w = sin((p.x * 0.8 + p.y * 0.3 + n2 * 22.0) * 0.30);
    vec3 sand = vec3(0.700, 0.630, 0.500) * (1.0 + 0.05 * w * fine);
    if (bare <= 0.0) return sand;
    vec4 c = cells(p + (vec2(n2, vnoise(p / 16.0 + 7.0, 256.0)) - 0.5) * 30.0, 64.0);
    float whole = smoothstep(0.0, 0.35, c.z); // one bank of it runs into the next
    bump += c.xy * 0.8 * detail * bare * whole;
    return mix(sand, mix(vec3(0.330, 0.325, 0.330), vec3(0.520, 0.490, 0.450), mix(0.4, c.w, whole)) * (0.86 + 0.14 * sin(vH * 0.9 + n2 * 5.0)), bare);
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
/** Beside a metric capture the land takes on its ground, patch by patch. own: its colour here, vW: how far it reaches. */
vec3 lend(vec3 col, vec4 own, float vW, vec4 look, float melt, vec3 disc, vec2 at, vec2 p, float n2, float zone, float isSea) {
  own.rgb = graded(own.rgb, look);
  float w = smoothstep(0.50, 0.88, vW + (n2 - 0.5) * 0.55 + (vnoise(p / 5.0, 997.0) - 0.5) * 0.35);
  // The beach that is seen in the photographs is sand, also where the scan has only a guess at its colour.
  w *= step(0.001, vW) * (1.0 - 0.85 * clamp(-zone, 0.0, 1.0) * (1.0 - isSea));
  // What the drone saw of far fields through mist is pale and without colour. The land knows better there.
  float faint = smoothstep(0.42, 0.60, dot(own.rgb, vec3(0.30, 0.55, 0.15))) * (1.0 - smoothstep(0.05, 0.16, max(own.r, max(own.g, own.b)) - min(own.r, min(own.g, own.b)))) * melt * (1.0 - smoothstep(0.90, 1.0, vW));
  w *= 1.0 - faint;
  // The surroundings of a phone scan come and go in a circle that opens, see wide.ts.
  float open = disc.z > 0.0 ? 1.0 - smoothstep(0.75, 1.1, distance(at, disc.xy) / disc.z + (vnoise(p / 5.0, 997.0) - 0.5) * 0.2) : 1.0;
  w *= open;
  vec3 c = own.rgb * uPatchTint * (0.90 + 0.20 * vnoise(p / 1.5, 997.0));
  // Further out only its tone lingers in the land, so that there is no line where the scan ends.
  float bleed = smoothstep(0.0, 0.8, vW) * 0.35 * (1.0 - faint) * open;
  col = mix(col, own.rgb * uPatchTint * mix(1.0, dot(col, vec3(0.333)) / max(dot(own.rgb, vec3(0.333)), 0.05), 0.5), bleed * (1.0 - w) * (1.0 - isSea));
  return mix(col, c, w * (1.0 - isSea));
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
  // Where the squares of two scans meet, the one on top is drawn and only it, see stacked(). It carries on the heights of what it covers, so
  // there is nothing to see through where it ends. Two squares never both make room: that left a hole.
  else for (int k = 0; k < SLOTS; k++) {
    vec2 a = abs(vWorld.xz - uCut[k].xy);
    if (k > uSelf && uCut[k].w > 0.5 && max(a.x, a.y) < uCut[k].z) discard;
  }
  // How far the ground of any scan reaches here.
  float lent = vW;
  vec4 under0 = vec4(0.0), under1 = vec4(0.0);
  if (uUnders > 0) { under0 = texture2D(uUnder0, (vLocal + uUnderAt[0].xy) / uUnderAt[0].z); under0.a *= uUnderAt[0].w; lent = max(lent, under0.a); }
  if (uUnders > 1) { under1 = texture2D(uUnder1, (vLocal + uUnderAt[1].xy) / uUnderAt[1].z); under1.a *= uUnderAt[1].w; lent = max(lent, under1.a); }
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
  // The greens and browns of the scans around here. Colour alone tells which of them this is.
  float dry = smoothstep(-0.02, 0.05, cover.r - cover.g);
  cover *= mix(mix(uLook[0], uLook[1], smoothstep(0.18, 0.31, dot(cover, vec3(0.3, 0.55, 0.15)))), uLook[2], dry);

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
  // Close to the ground it is mottled, clumps in patches and tufts in clumps, each as long as it is some pixels wide.
  vec3 rx = dFdx(vWorld), rz = dFdy(vWorld);
  vec2 wx = rx.xz, wz = rz.xz;
  float px1 = sqrt(length(wx) * length(wz));
  float tuft = 0.0, foot = 1.0 - smoothstep(0.08, 0.5, px1);
  if (foot > 0.0) {
    float stony = smoothstep(-0.03, 0.05, land.r - land.g);
    float clump = 1.0 - smoothstep(0.12, 0.45, px1), blade = 1.0 - smoothstep(0.05, 0.19, px1), grain = 1.0 - smoothstep(0.02, 0.075, px1), hair = 1.0 - smoothstep(0.006, 0.02, px1);
    // The finer ones are bent by the larger ones, or they would show as squares.
    vec3 a = turf(p, mat2(2, -1, 1, 2), 0.125) * foot, b = vec3(0.0), c = b, d = b, e = b; // patches of 3.6 m
    if (clump > 0.0) b = turf(p, mat2(3, -4, 4, 3), 0.15625) * clump; // 1.3 m
    if (blade > 0.0) c = turf(p + vec2(b.x, a.x) * 0.6, mat2(1, 2, -2, 1), 1.0) * blade; // 45 cm
    if (grain > 0.0) d = turf(p + vec2(c.x, b.x) * 0.16, mat2(5, -12, 12, 5), 0.5) * grain; // 15 cm
    if (hair > 0.0) e = turf(p + vec2(d.x, c.x) * 0.05, mat2(8, -15, 15, 8), 1.5) * hair; // 4 cm
    float dab = a.x * 0.9 + b.x * 0.9, small = c.x * 0.8 + d.x * 1.1 + e.x;
    land *= 1.0 + mix(0.26, 0.18, stony) * dab + mix(0.36, 0.20, stony) * small;
    // Greens lean to yellow and to blue, patch by patch.
    land *= mix(vec3(1.0), vec3(1.0 + 0.15 * dab, 1.0, 1.0 - 0.18 * dab), 1.0 - stony);
    vec2 s = a.yz * 0.10 + b.yz * 0.03 + c.yz * 0.11 + d.yz * 0.025 + e.yz * 0.006;
    n = normalize(n - vec3(s.x, 0.0, s.y) * mix(1.0, 0.6, stony));
    tuft = dab;
  }
  float sun = max(dot(n, uSun), 0.0) * smoothstep(-0.02, 0.05, uSun.y);
  float skyLight = 0.55 + 0.45 * n.y;
  vec3 col = land * (skyLight * skyFill() + sun * sunLight());
  col += uAir[7] * pow(1.0 - max(dot(n, -dir), 0.0), 4.0) * sun * 0.10;

  // Atlantic and the rias.
  float shore = fwidth(vH) + 0.4;
  float isSea = 1.0 - smoothstep(0.25, 0.25 + 2.0 * shore, vH); // open water is exactly 0 m in part of the source;
  // The map of ground types knows water only by squares of 64 m, which reach up the banks.
  isSea = max(isSea, max(area.b, wet * step(vH, 60.0) * (1.0 - smoothstep(0.10, 0.22, length(vGrad)))));
  vec2 qc = (vWorld.xz - uCoastBox.xy) / uCoastBox.z;
  // First the land goes down, then the water comes: on land that is still high it would lie on a slope.
  float surveyed = smoothstep(0.55, 1.0, uCoastBox.w) * (vH < 400.0 ? smoothstep(0.0, 0.03, min(min(qc.x, qc.y), min(1.0 - qc.x, 1.0 - qc.y))) : 0.0);
  vec3 sea = vec3(0.0);
  float inland = 0.0, force = 1.0, zone = 0.0;
  // Dry land needs none of this.
  if (isSea > 0.0 || surveyed > 0.0) {
    // Rivers and lakes are calmer than the open sea, and so is a bay with much land around it.
    inland = smoothstep(1.5, 5.0, vH);
    float bay = textureLod(uCoast, qc, 6.0).r;
    inland *= 1.0 - surveyed * smoothstep(0.22, 0.34, bay);
    float calm = inland;
    if (surveyed > 0.0) calm = max(calm, surveyed * (1.0 - smoothstep(0.24, 0.38, bay)));
    force = 1.0 - calm;
    calm += inland;
    if (surveyed > 0.0) zone = surveyed * (textureLod(uCoast, qc, 0.0).g * 255.0 - 128.0) / 127.0;
    float gone, high;
    vec2 wave;
    sea = openSea(vWorld.xz, wx, wz, dir, calm, wave, gone, high);
    sea = mix(sea, air, 0.94 * smoothstep(30000.0, 180000.0, dist));
  }
  if (surveyed > 0.0) {
    // In a bay with land around it only low land goes down for the water, see near(). What still stands there on a slope is its bank.
    float bay = textureLod(uCoast, qc, 6.0).r;
    vec3 lie = cross(rx, rz);
    float bank = smoothstep(0.20, 0.24, bay) * smoothstep(0.12, 0.26, max(length(lie.xz) / max(abs(lie.y), 1e-6), length(vGrad)));
    // The surveyed water's edge: metres out to sea (+) or inland (-).
    float v = (textureLod(uCoast, qc, 0.0).r * 255.0 - 128.0) / 127.0;
    // Beside a scan its edge is known to the metre.
    float loose = close * (uFine > 1.5 ? 1.0 - 0.75 * smoothstep(0.0, 0.4, lent) : 1.0);
    float off = sign(v) * v * v * 400.0 + (n2 - 0.5) * 7.0 * loose + (vnoise(p / 8.0, 512.0) - 0.5) * 4.0 * loose;
    float px = max(fwidth(off), 0.6);
    float swash;
    vec3 water = shoreSea(sea, vWorld.xz, wx, wz, dir, off, force, zone, swash);
    float sunny = max(uSun.y, 0.0) * smoothstep(-0.02, 0.05, uSun.y);
    vec3 lightHere = skyFill() + sunny * sunLight();
    // Where the coarse map had water on dry land: sand near the edge, else grass.
    // The width of the shore is one number for a whole triangle, which would show in the colours of the coast.
    float was = max(1.0 - smoothstep(0.25, 0.25 + 2.0 * mix(shore, 0.7, surveyed), vH), wet);
    float beach = (1.0 - smoothstep(14.0, 60.0, -off + (n1 - 0.5) * 50.0)) * (1.0 - smoothstep(5.0, 9.0, vH)) * (1.0 - smoothstep(0.10, 0.25, length(vGrad)));
    vec3 shoreland = mix(col, vec3(0.265, 0.315, 0.17) * uLook[1] * lightHere * (0.86 + 0.28 * n2 + 0.3 * tuft * foot), was * (1.0 - beach));
    vec3 sand = vec3(0.335, 0.31, 0.265) * (0.93 + 0.14 * vnoise(p / 5.0, 997.0) + 0.10 * tuft * foot) * lightHere;
    float dune = max(-zone, 0.0);
    sand = mix(sand, vec3(0.70, 0.645, 0.56) * (0.94 + 0.12 * vnoise(p / 5.0, 997.0)) * lightHere, dune);
    beach = max(beach, smoothstep(0.1, 0.5, dune));
    sand = mix(sand, sand * mix(vec3(0.60, 0.60, 0.62), vec3(0.78, 0.76, 0.74), dune), 1.0 - smoothstep(1.0, 13.0, -off + 1.6 * swash));
    shoreland = mix(shoreland, sand, beach * mix(0.75, 1.0, max(was, dune)));
    // Where the sea breaks there is rock, dark as far as it is wet.
    float crag = smoothstep(0.1, 0.5, zone) * (1.0 - smoothstep(8.0, 40.0, -off + (n1 - 0.5) * 24.0));
    if (crag > 0.0) {
      vec4 c = cells(p + (n2 - 0.5) * 6.0, 8.0);
      vec3 rock = mix(vec3(0.215, 0.185, 0.160), vec3(0.345, 0.310, 0.270), c.w) * (0.45 + 0.55 * smoothstep(0.0, 0.35, c.z)) * (0.75 + 0.5 * vnoise(p / 2.0, 2048.0));
      shoreland = mix(shoreland, rock * mix(0.55, 1.0, smoothstep(2.0, 16.0, -off + swash)) * lightHere, crag);
    }
    // Shallow water shows the sand; then lines of surf that run in, broken by noise.
    water = mix(water, sand, (1.0 - inland) * 0.6 * exp(-max(off, 0.0) / 5.0) * (1.0 - smoothstep(0.6, 0.8, water.r)));
    // Between two corners of the land the bank may begin before the surveyed edge. The open sea ends there, where it would climb it.
    float there = smoothstep(-px, px, off) * (1.0 - max(smoothstep(0.22, 0.34, bay), bank) * smoothstep(1.0, 1.8, vH));
    col = mix(col, shoreland, surveyed);
    sea = mix(sea, water, surveyed);
    isSea = mix(isSea, there, surveyed);
  }
  // Where a scan shows a bank, there is one, whatever the map says.
  if (uFine > 1.5) isSea *= 1.0 - smoothstep(0.02, 0.2, lent) * smoothstep(0.8, 2.0, vH);
  col = mix(col, sea, isSea);
  col += uAir[0] * (1.0 - surveyed) * 0.10 * 4.0 * isSea * (1.0 - isSea) * (1.0 - smoothstep(60000.0, 200000.0, dist));

  if (uUnders > 0) col = lend(col, under0, under0.a, uUnderLook[0], uUnderDisc[0].w, uUnderDisc[0].xyz, vLocal + uUnderAt[0].xy, p, n2, zone, isSea);
  if (uUnders > 1) col = lend(col, under1, under1.a, uUnderLook[1], uUnderDisc[1].w, uUnderDisc[1].xyz, vLocal + uUnderAt[1].xy, p, n2, zone, isSea);
  if (uFine > 1.5) col = lend(col, texture2D(uPatch, vLocal / uSize), vW, uPatchLook, uMelt, uDisc, vLocal, p, n2, zone, isSea);

  // Light spilled by the path.
  float spill = clamp(uDist * 0.016, 45.0, 900.0);
  col += vec3(1.0, 0.56, 0.24) * exp(-vD / spill) * (0.10 + 0.20 * land.g / 0.2) * (1.0 - 0.8 * uDay);

  // Dry sand at noon stays below white, as an eye would see it, and loses some of its yellow.
  float shine = dot(col, vec3(0.3, 0.55, 0.15)), over = max(shine - 0.56, 0.0) * (1.0 - isSea);
  col = mix(col, vec3(shine), min(over * 1.1, 0.4)) * ((shine - over + over * 0.42) / max(shine, 1e-3));

  // Around a small capture the land takes on the colour of its ground, dab by dab, and is shaded where the two touch.
  for (int k = 0; k < SLOTS; k++) {
    float amt = uPlace[k].w;
    if (amt < 0.001 || amt > 1.5) continue; // more: it brings its own ground, see splats.ts
    vec2 rel = vWorld.xz - uPlace[k].xy;
    float R = uPlace[k].z, q = length(rel) / R;
    if (q < 3.2) {
      float grain = vnoise(rel / R * 6.5 + 40.0, 997.0) + 0.6 * tuft;
      float edge = 1.0 - smoothstep(0.7, 2.5, q + (grain - 0.5) * 0.9);
      vec3 own = uPlaceColor[k] * uPatchTint;
      // Not much lighter or darker than the land: that is what shows as a ring.
      float weigh = dot(col, vec3(0.5)) / max(dot(own, vec3(0.5)), 0.01);
      own *= clamp(1.0, 0.72 * weigh, 1.25 * weigh) * (1.0 + 0.22 * tuft);
      col = mix(col, own, edge * amt * 0.72);
      col *= 1.0 - 0.07 * amt * (1.0 - smoothstep(0.5, 1.0, q));
    }
  }

  // Between the rooms of a building lies one calm floor, see hall.ts.
  if (uHall.w > 0.0) {
    vec2 q = (vWorld.xz - uHall.xy) / (2.0 * uHall.z) + 0.5;
    if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) {
      float in_ = textureLod(uHallMap, q, 0.0).r;
      // Large slabs, hardly seen, so that it is a floor and not a sheet of paper; and a darker line where the building ends.
      vec2 slab = (vWorld.xz - uHall.xy) / 1.6;
      vec2 off_ = abs(fract(slab) - 0.5), wide_ = max(fwidth(slab), vec2(1e-4));
      float joint = max(smoothstep(0.485 - wide_.x, 0.495, off_.x) / (1.0 + 20.0 * wide_.x), smoothstep(0.485 - wide_.y, 0.495, off_.y) / (1.0 + 20.0 * wide_.y));
      vec3 stone = vec3(0.47, 0.435, 0.385) * (0.97 + 0.06 * hash12(floor(slab) + 7.0)) * (1.0 - 0.14 * joint);
      stone *= mix(0.62, 1.0, smoothstep(0.45, 0.95, in_));
      col = mix(col, stone * (skyFill() + 0.75 * max(uSun.y, 0.0) * smoothstep(-0.02, 0.05, uSun.y) * sunLight()), smoothstep(0.15, 0.45, in_) * uHall.w);
    }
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
  /** The map under its corners, its slope, and how much higher a corner of its rim lies so that the map nowhere looks out over it, see edge(). */
  land: Float32Array
  lean: Float32Array
  lift?: Float32Array
  /** Heights of what is drawn there without it (the map, or squares that lie under it), and with it. */
  from: Float32Array
  to: Float32Array
  /** How far the land follows its ground. */
  weight: Float32Array
  /** Corners where the whole scan has ground, shown or not. */
  known: number[]
  form: number
  /** The shoreline under its corners, for the square it was read from. */
  sea?: { of: Uint8Array; off: Float32Array; open: Float32Array }
  /** By the sea: how high its origin lies above it, see water/waters.ts. */
  tide?: number
  up: number
  /** Metres that the land lies below the ground of the scan. */
  sink: number
  /** The same for each corner of a drone scan: less towards its rim, see rim(). */
  sinks?: Float32Array
  /** The surroundings of a phone scan, see wide.ts. */
  wide: boolean
  /** How far the land follows its ground: on the walk, and for whoever looks closer. */
  reach?: Float32Array[]
}

/** Land that belongs to no scan keeps its colours, see GRADED. */
const PLAIN = { value: new THREE.Vector4(1, 0, 1, 1) }
const boxOf = (p: Patch): Box => [p.x - p.half, p.z - p.half, p.x + p.half, p.z + p.half]

interface Fine extends Partial<Block> {
  bx: number
  bz: number
  /** What the shoreline takes off its heights, how far that has come in, and for which shoreline it was worked out last. */
  l?: Float32Array
  /** The same before the banks were made flat for the water, see bank(): the scans take their height from that. */
  l0?: Float32Array
  /** The coarse heights under its corners. */
  from?: Float32Array
  /** How far it and the eight blocks around it have come in. */
  near?: number[]
  /** Not all of them are there. */
  partly?: boolean
  /** The coarse land under it with that shoreline, as far as somebody has asked. */
  c?: { tide: string; to: Float32Array }
  low: number
  shore?: string
  state: 'empty' | 'loading' | 'ready'
  morph: number
  want: boolean
  far: boolean
}

/** The ground a scan lends to the land around it, without the odd roof, car or patch of sky that a cell
 *  at the very edge happened to catch: those would show as pale and red blots. */
function calm(rgba: Uint8Array, n: number) {
  const r = 5
  // Colour times cover, and cover, summed along rows and then columns.
  let a = new Float32Array(n * n * 4)
  let sum = [0, 0, 0, 0]
  for (let i = 0; i < n * n; i++) {
    const w = 0.02 + (rgba[i * 4 + 3] / 255) ** 4
    for (let k = 0; k < 4; k++) sum[k] += a[i * 4 + k] = w * (k < 3 ? rgba[i * 4 + k] : 1)
  }
  const mean = sum.map((v) => v / sum[3])
  const level = (mean[0] + mean[1] + mean[2]) / 3
  for (const [step, line] of [[4, n * 4], [n * 4, 4]]) {
    const b = new Float32Array(a.length)
    for (let l = 0; l < n; l++)
      for (let k = 0; k < 4; k++) {
        const at = (i: number) => a[l * line + Math.min(n - 1, Math.max(0, i)) * step + k]
        let s = 0
        for (let i = -r; i < r; i++) s += at(i)
        for (let i = 0; i < n; i++) {
          s += at(i + r)
          b[l * line + i * step + k] = s
          s -= at(i - r)
        }
      }
    a = b
  }
  for (let i = 0; i < n * n; i++) {
    const c = [0, 1, 2].map((k) => a[i * 4 + k] / a[i * 4 + 3])
    const most = Math.min(1, (level * 1.12) / ((c[0] + c[1] + c[2]) / 3 || 1))
    for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.min(255, c[k] * most)
  }
}

/** Height inside one cell of a grid, on the two triangles it is drawn with: close to the ground nothing may float or sink. */
const facet = (h: (k: number) => number, k: number, w: number, a: number, b: number) => {
  const [q, r] = [h(k + 1), h(k + w)]
  if (a + b <= 1) { const o = h(k); return o + a * (q - o) + b * (r - o) }
  const o = h(k + w + 1)
  return o + (1 - a) * (r - o) + (1 - b) * (q - o)
}
const key = (x: number, z: number) => x + ',' + z
/** Metres that the water runs up inland, and how much higher it may lie there than further out: higher, and it climbs the bank; lower, and the bank is
 *  taken away up to the next corner of the land, with the houses that stand there. */
const RUN = 2
const LIFT = 1.2
/** By the open sea more: there the shader ends the water where it would climb, see `there`. */
const OPEN = 3
/** Metres around the eye within which everything goes with land that moves, in every picture. */
const AROUND = 200
/** Not at the very edge of a square of the shoreline, as in the shader. */
const within = (c: Square, x: number, z: number) => x > c.x + 0.03 * c.size && z > c.z + 0.03 * c.size && x < c.x + 0.97 * c.size && z < c.z + 0.97 * c.size
/** Height h, `off` metres out at sea, after the shoreline took from it: the same sum as in the shader. */
const sinks = (h: number, off: number, open: number) => h + (Math.min(h, Math.max(0, -off - 6) + 200 * (1 - smooth(-70, -45, off))) - h) * open
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1], [1, 1], [-1, -1]]
/** A square of n by n values at a point of it, 0 to 1 both ways, evenly between them. Beyond the middle of the outermost ones they go on
 *  as they are: past them there is nothing to read, and a height that is no number takes the camera with it. */
const read = (d: ArrayLike<number>, n: number, q: number, r: number) => {
  const u = Math.min(n - 1.001, Math.max(0, q * n - 0.5)), v = Math.min(n - 1.001, Math.max(0, r * n - 0.5))
  const i = Math.floor(u), j = Math.floor(v)
  const f = u - i, g = v - j, k = j * n + i
  return (d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + n] * (1 - f) + d[k + n + 1] * f) * g
}
/** A piece of land: x0, z0, x1, z1. */
export type Box = [number, number, number, number]
const meet = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
/** Phones draw every second point of the land, and keep only those. */
const SKIP = PHONE ? 2 : 1

/** Average colour of each look in ground(), in the order of the classes in landcover.json. */
const LOOK = [[0.265, 0.31, 0.185], [0.115, 0.185, 0.11], [0.395, 0.375, 0.21], [0.307, 0.353, 0.193], [0.32, 0.285, 0.22], [0.5, 0.455, 0.375], [0.425, 0.405, 0.39], [0.25, 0.285, 0.185], [0.42, 0.4, 0.35], [0.22, 0.29, 0.21]]

/** A piece of surveyed shoreline: distance to the water's edge, squeezed into bytes (pipeline/bake_coast.py). */
/** raw: as it was fetched, data: with the shores of the scans in it. */
interface Square { name: string; x: number; z: number; size: number; n: number; data?: Uint8Array<ArrayBuffer>; raw?: Uint8Array<ArrayBuffer> }
interface Excerpt { x: number; z: number; cell: number; n: number; data: Uint8Array }
/** A square cut out of the map of ground types, which itself is twelve megabytes. */
function excerpt(kind: Uint8Array, m: { x: number; z: number; cell: number; width: number; height: number }, at: { x: number; z: number; half: number }): Excerpt {
  const n = Math.ceil((2 * at.half) / m.cell)
  const [i0, j0] = [Math.floor((at.x - at.half - m.x) / m.cell), Math.floor((at.z - at.half - m.z) / m.cell)]
  const data = new Uint8Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[j * n + i] = (kind[(j0 + j) * m.width + i0 + i] ?? 0) / 10
  return { x: m.x + i0 * m.cell, z: m.z + j0 * m.cell, cell: m.cell, n, data }
}

/** Newer versions of three make another program for a shape without positions, so a sample has one. */
export const SAMPLE = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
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
  /** moving: it goes on changing in the next pictures. */
  onChange?: (where: Box[], moving?: boolean) => void
  private meta: TerrainMeta
  private credit: TerrainMeta
  /** Blocks are built one a frame. */
  private turn = Promise.resolve()

  constructor(meta: TerrainMeta) {
    this.credit = meta
    this.meta = { ...meta, fine: { ...meta.fine, n: meta.fine.n / SKIP, step: meta.fine.step * SKIP } }
    for (const [bx, bz] of meta.fine.blocks) this.fine.set(key(bx, bz), { bx, bz, state: 'empty', morph: 0, low: 0, want: false, far: false })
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

  /** Around these points the ground types stay readable here as well: middle and half width in metres. */
  keep: { x: number; z: number; half: number }[] = []
  private kept: Excerpt[] = []
  /** Type of ground as in landcover.json, 0 where nothing is known. */
  kindAt(x: number, z: number) {
    for (const k of this.kept) {
      const i = Math.floor((x - k.x) / k.cell)
      const j = Math.floor((z - k.z) / k.cell)
      if (i >= 0 && j >= 0 && i < k.n && j < k.n) return k.data[j * k.n + i]
    }
    return 0
  }
  /** The paint of the ground at a point, before light falls on it. */
  toneAt(x: number, z: number): readonly number[] {
    const c = this.squares?.find((q) => x > q.x && z > q.z && x < q.x + q.size && z < q.z + q.size)
    // Close to the water it is sand, whatever the coarse map says.
    if (c?.data && Math.abs(this.seaward(c, x, z)) < 40) return LOOK[5]
    return LOOK[this.kindAt(x, z)] ?? LOOK[0]
  }

  // ---- the shoreline where it was surveyed: squares of 8 km, one at a time
  private coast = { value: this.none.value }
  private coastBox = { value: new THREE.Vector4(0, 0, 1, 0) }
  private squares?: Square[]
  private square?: Square
  private shaped = -1
  private stale = 0
  async loadCoast() {
    const m: { squares: Square[]; attribution: string } = JSON.parse(new TextDecoder().decode(await file(DATA_BASE + 'coast.json')))
    this.squares = m.squares
  }
  /** Metres out to sea at a point of a square, negative inland. */
  seaward(c: Square, x: number, z: number) {
    const [i, j] = [x - c.x, z - c.z].map((v) => Math.min(c.n - 1, Math.max(0, Math.floor((v / c.size) * c.n))))
    const v = (c.data![j * c.n + i] - 128) / 127
    return Math.sign(v) * v * v * 400
  }
  /** The same, evenly between the cells, as the shaders see it. Not at the very edge of the square. */
  private out(c: Square, x: number, z: number) {
    const v = (read(c.data!, c.n, (x - c.x) / c.size, (z - c.z) / c.size) - 128) / 127
    return Math.sign(v) * v * v * 400
  }
  /** How high a corner may stand so that the water, which the waves carry a little inland, does not climb the slope from it
   *  to the next corners. They are up to 45 m apart, and the edge of the water lies anywhere between them. */
  private bank(x: number, z: number, h: number, own: number, step: number, lift: number) {
    const c = this.square!
    // No water within reach, or the corner is low enough for any.
    if (own < -step * 1.42 || h <= lift) return h
    let far = 1
    for (let e = 0; e < 8; e++) {
      const a = SIDES[e][0], b = SIDES[e][1]
      // To the sides the next corner is nearer.
      if (own < -step * Math.hypot(a, b)) continue
      let was = own
      for (let k = 1; k <= 4 && (k - 1) / 4 < far; k++) {
        const now = this.out(c, x + (a * step * k) / 4, z + (b * step * k) / 4) + RUN
        if (now > 0) { far = Math.min(far, (k - 1 + (was < 0 ? -was / (now - was) : 0)) / 4); break }
        was = now
      }
    }
    return far < 1 ? Math.min(h, lift / (1 - far)) : h
  }
  /** The mean of every 64 by 64 cells of the shoreline, as the shaders read it: it tells a bay from the open sea. */
  private bays?: { of: Uint8Array; n: number; mean: Float32Array }
  /** The shoreline that the patches follow now. */
  private fitted?: string
  /** Which shoreline the heights have to follow now, once it is here. */
  private tide?: string
  private ebb() {
    this.tide = this.square?.data?.length && this.shaped >= 0 && this.coast.value !== this.none.value ? this.square.name + this.shaped : undefined
  }
  /** The coarse heights smear cliffs and quays out over the water. Where the survey says water, the land lies flat, and a little way
   *  inland it may only rise slowly, or the triangle to the next point would lift the water. undefined: not surveyed here. */
  private lowered(x: number, z: number, h: number): number | undefined {
    const c = this.square
    if (!c?.data?.length || !within(c, x, z)) return
    if (h <= 0 || h >= 60) return h
    const off = this.out(c, x, z)
    return off < -70 ? h : sinks(h, off, this.near(x, z, h))
  }
  /** How open the sea is here, 0 to 1: by the open sea its shoreline counts for land of any height, in bays and along rivers only for low land. */
  private sea(x: number, z: number) {
    const c = this.square!, data = c.data!
    if (this.bays?.of !== data) {
      const n = c.n / 64
      const mean = new Float32Array(n * n)
      for (let j = 0, k = 0; j < c.n; j++) for (let i = 0; i < c.n; i++, k++) mean[(j >> 6) * n + (i >> 6)] += data[k] / 4096
      this.bays = { of: data, n, mean }
    }
    return smooth(0.22, 0.34, read(this.bays!.mean, this.bays!.n, (x - c.x) / c.size, (z - c.z) / c.size) / 255)
  }
  private near = (x: number, z: number, h: number) => (h <= 8 ? 1 : Math.max(this.sea(x, z), 1 - smooth(8, 14, h)))
  private liftAt = (x: number, z: number) => LIFT + (OPEN - LIFT) * smooth(0.8, 1, this.sea(x, z))
  /** Brings the shoreline into the heights of a block. What another square has said about the rest of it stays. */
  private wash(f: Fine) {
    const c = this.square!
    const L = this.meta.fine
    f.shore = this.tide
    const [x0, z0] = [f.bx * L.size, f.bz * L.size]
    if (!meet([x0, z0, x0 + L.size, z0 + L.size], [c.x, c.z, c.x + c.size, c.z + c.size])) return false
    const w = L.n + 1
    const now = f.h!.slice()
    const plain = now.slice()
    /** How far out in the water a corner is, counting RUN. Only for land that a shoreline can concern. */
    const out = new Float32Array(w * w).fill(-400)
    const shores: number[] = []
    for (let j = 0, k = 0; j < w; j++) for (let i = 0; i < w; i++, k++) {
      const h = now[k]
      const x = x0 + i * L.step, z = z0 + j * L.step
      if (!within(c, x, z)) { if (f.l) plain[k] = h + f.l0![k], now[k] = h + f.l[k]; continue }
      // The shader paints no surveyed water higher up.
      if (h <= 0 || h >= 400) continue
      const off = this.out(c, x, z)
      if (off < -70) continue
      out[k] = off + RUN
      if (h < 60) {
        const open = this.near(x, z, h)
        plain[k] = now[k] = sinks(h, off, open)
        if (open > 0.5) now[k] = this.bank(x, z, now[k], out[k], L.step, this.liftAt(x, z))
      }
      // Corners on the edge of the block have to come out as in the next one, which knows only its own heights.
      if (i && j && i < L.n && j < L.n && out[k] > -L.step * 1.42) shores.push(k)
    }
    // Rivers and ponds lie higher than the sea. Their water falls no steeper than 1 in 11, or it would stand like a wall where the land was lowered
    // to the sea and the river above it was not. Twice there and back carries that as far as it has to go.
    const fall = 0.09 * L.step
    /** A cliff of the open sea stays as it is. */
    const joined = (k: number, n: number) => f.h![k] < 60 || was[n] > was[k] - 15
    let was = now
    for (let pass = 0; pass < 4; pass++) for (let q = 0; q < shores.length; q++) {
      const k = shores[pass % 2 ? shores.length - 1 - q : q]
      if (out[k] > 0) for (const [a, b] of SIDES) if (out[k + a + b * w] > 0 && joined(k, k + a + b * w)) now[k] = Math.min(now[k], now[k + a + b * w] + fall)
    }
    // Nor may a bank lift it.
    was = now.slice()
    for (const k of shores) if (out[k] <= 0) for (let e = 0, lift = this.liftAt(x0 + (k % w) * L.step, z0 + Math.floor(k / w) * L.step); e < 8; e++) {
      const [a, b] = SIDES[e]
      const n = k + a + b * w
      if (now[k] <= was[n] + lift || !joined(k, n)) continue
      if (out[n] > 0) now[k] = Math.min(now[k], was[n] + lift / (1 - out[k] / (out[k] - out[n])))
      // A brook may run between two corners and touch neither.
      else if (out[k] + out[n] > -L.step * 1.42 && this.out(c, x0 + ((k % w) + a / 2) * L.step, z0 + (Math.floor(k / w) + b / 2) * L.step) > -RUN) now[k] = was[n] + lift
    }
    let any = false
    for (let k = 0; k < now.length; k++) {
      const to = now[k] - f.h![k]
      if (!f.l && !to) continue
      if (!f.l) f.l0 = new Float32Array(w * w), f.mesh!.geometry.setAttribute('aL', new THREE.BufferAttribute((f.l = new Float32Array(w * w)), 1))
      if (f.l[k] !== to) any = true
      f.l[k] = to
      f.l0![k] = plain[k] - f.h![k]
    }
    if (any) f.mesh!.geometry.getAttribute('aL').needsUpdate = true
    return any
  }
  /** Out at sea or in the water's edge, as far as that was surveyed. */
  wetAt(x: number, z: number) {
    const c = this.square
    return !!c?.data && x > c.x && z > c.z && x < c.x + c.size && z < c.z + c.size && this.seaward(c, x, z) > -6
  }
  private shore(dt: number, fx: number, fz: number, dist: number, ox: number, oz: number) {
    // The square whose middle is nearest; the one that is there already is given up a little later.
    const away = (c: Square) => Math.max(Math.abs(fx - c.x - c.size / 2), Math.abs(fz - c.z - c.size / 2)) / c.size / (c === this.square ? 1.25 : 1)
    const best = dist < 16000 ? this.squares?.reduce((a, b) => (away(b) < away(a) ? b : a)) : undefined
    const near = best && away(best) < 0.75 ? best : undefined
    const box = this.coastBox.value
    if (near && near !== this.square && box.w === 0) {
      this.square = near
      near.data ??= new Uint8Array()
      if (!near.data.length) void file(`${DATA_BASE}coast/${near.name}.bin`).then(inflate).then((d) => (near.data = d), (e) => { console.warn('no shoreline', e); near.data = undefined; this.square = undefined; this.squares = undefined })
      this.coast.value.dispose()
      this.coast.value = this.none.value
    }
    const c = this.square
    if (!c?.data?.length) return
    // The shore of a scan was moved in the studio, or its water came late.
    if (this.shaped !== waters.version && this.coast.value !== this.none.value && (this.stale += dt) > 0.3) {
      this.stale = 0
      this.coast.value.dispose()
      this.coast.value = this.none.value
    }
    if (this.coast.value === this.none.value) {
      // Shores that the scans know better are drawn into it: from here on there is only one sea.
      const both = waters.shape((c.raw ??= c.data), c)
      this.shaped = waters.version
      c.data = c.raw.map((_, k) => both[k * 2])
      const t = new THREE.DataTexture(both, c.n, c.n, THREE.RGFormat)
      t.magFilter = THREE.LinearFilter
      // Its average over half a kilometre tells a bay from the open sea.
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.generateMipmaps = true
      t.unpackAlignment = 1
      t.needsUpdate = true
      this.coast.value = t
    }
    box.set(c.x - ox, c.z - oz, c.size, Math.min(1, Math.max(0, box.w + (near === c ? dt : -dt) / 2.2)))
  }

  /** Real ground types: their colour, for the distance, and the type itself, for the patterns. */
  async loadCover() {
    const res = await patient((turn) => ask(DATA_BASE + 'landcover.json', { turn }))
    if (!res.type.includes('json')) return
    const m: { x: number; z: number; cell: number; width: number; height: number; attribution: string } = JSON.parse(new TextDecoder().decode(res.body))
    const bytes = await file(DATA_BASE + 'landcover.bin')
    const worker = new Worker(new URL('./cover.worker.ts', import.meta.url), { type: 'module' })
    const made = await new Promise<{ colour: Uint8Array; kind: Uint8Array; w: number; h: number }>((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = () => reject(new Error('ground types'))
      worker.postMessage({ bytes, W: m.width, H: m.height, look: LOOK, half: PHONE }, [bytes.buffer])
    }).finally(() => worker.terminate())
    const tex = new THREE.DataTexture(made.colour, made.w, made.h)
    tex.magFilter = THREE.LinearFilter
    tex.minFilter = THREE.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.anisotropy = 4
    this.kept = this.keep.map((k) => excerpt(made.kind, m, k))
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
  samples = () => [new THREE.Mesh(SAMPLE, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag }))]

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
  /** The same with its shoreline: something can be built on it. */
  firm(bx: number, bz: number) {
    const f = this.fine.get(key(bx, bz))
    if (f?.morph !== 1 || (f.l && f.low < 1)) return false
    const c = this.square
    const { size } = this.meta.fine
    return !c || (!!f.shore && f.shore === this.tide) || !meet([bx * size, bz * size, (bx + 1) * size, (bz + 1) * size], [c.x, c.z, c.x + c.size, c.z + c.size])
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

  /** Land that no water lowers: one row of zeros for all. */
  private level(n: number) {
    return this.zeros.get(n) ?? this.zeros.set(n, new THREE.BufferAttribute(new Float32Array(n), 1)).get(n)!
  }
  private zeros = new Map<number, THREE.BufferAttribute>()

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
    geo.setAttribute('aL', this.level(N))
    geo.setIndex(this.grid(L.n, fine ? 1 : SKIP))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(L.size / 2, 500, L.size / 2), L.size * 0.75 + 2500)
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { ...U, ...W, uAreas: this.areas, uAreaBox: this.areaBox, uCover: this.cover, uKind: this.kind, uCoverBox: this.coverBox, uCoverOn: this.coverOn, uCoast: this.coast, uCoastBox: this.coastBox, uMorph: { value: new Array(9).fill(0) }, uPatch: this.none, uPatchTint: this.tint, uPatchLook: PLAIN, uShift: { value: new THREE.Vector2() }, uSize: { value: L.size }, uFine: { value: fine ? 1 : 0 }, uLow: { value: 0 }, uMask: { value: 0 }, uDisc: { value: new THREE.Vector3() }, ...this.noUnders() },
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

  /** The squares of all scans, from the lowest to the one on top: a phone scan lies on a drone scan, a small one on a large one. That never changes while
   *  they are here, or the land would jump. */
  private stacked() {
    return [...this.patches.values()].sort((a, b) => +a.wide - +b.wide || b.half - a.half)
  }
  /** Is this a spot where the square is drawn and nothing under it? */
  private inside = (p: Patch, x: number, z: number) => Math.max(Math.abs(x - p.x), Math.abs(z - p.z)) < p.half - 2 * p.step
  /** The topmost of these squares at a point. */
  private topmost(all: Patch[], x: number, z: number) {
    for (let i = all.length - 1; i >= 0; i--) if (all[i].form > 0 && this.inside(all[i], x, z)) return all[i]
  }
  /** The height at which a square is drawn. */
  private onto(p: Patch, x: number, z: number) {
    const u = (x - p.x + p.half) / p.step
    const v = (z - p.z + p.half) / p.step
    const i = Math.floor(u)
    const j = Math.floor(v)
    const { from, to } = p
    return facet((q) => Math.max(0, from[q] + (to[q] - from[q]) * p.form), j * (p.n + 1) + i, p.n + 1, u - i, v - j)
  }
  /** Something evenly between the corners of a square. */
  private between(p: Patch, x: number, z: number, f: (k: number) => number) {
    const u = (x - p.x + p.half) / p.step, v = (z - p.z + p.half) / p.step
    const i = Math.min(p.n - 1, Math.max(0, Math.floor(u))), j = Math.min(p.n - 1, Math.max(0, Math.floor(v)))
    const k = j * (p.n + 1) + i, a = u - i, b = v - j
    return (f(k) * (1 - a) + f(k + 1) * a) * (1 - b) + (f(k + p.n + 1) * (1 - a) + f(k + p.n + 2) * a) * b
  }

  /** Height in metres of the surface as currently drawn. */
  height(x: number, z: number) {
    let h: number | undefined
    for (let i = this.order.length - 1; i >= 0; i--) {
      const p = this.order[i], d = Math.max(Math.abs(x - p.x), Math.abs(z - p.z))
      if (p.form <= 0 || d >= p.half) continue
      h = Math.max(h ?? 0, this.onto(p, x, z))
      if (d < p.half - 2 * p.step) return h
      // In its outermost cells what lies around it is drawn as well: one sees the higher of the two.
    }
    return h === undefined ? this.survey(x, z) : Math.max(h, this.survey(x, z))
  }
  private order: Patch[] = []
  /** The squares that lie under this one and are there. */
  private beneath(p: Patch) {
    return this.order.slice(0, Math.max(0, this.order.indexOf(p))).filter((q) => q.form > 0 && meet(boxOf(p), boxOf(q)))
  }
  /** The land of one square has changed: those that lie on it follow. */
  private follow(p: Patch) {
    const at = this.order.indexOf(p)
    for (const q of this.order.slice(at + 1)) if (meet(boxOf(p), boxOf(q))) this.shape(q)
  }

  private odd = false
  private rest = false
  /** Time that the land has not moved for yet. */
  private held = 0
  private last?: Fine
  /** Goes up when the land has got another shape, not at every step on the way there. */
  version = 0
  private changed(where: Box[], moving = false) {
    if (!moving) this.version++
    this.onChange?.(where, moving)
  }
  /** The height of the map alone as it is drawn, without captures. plain: before its banks were made flat for the water. */
  survey(x: number, z: number, plain = false) {
    const L = this.meta.fine
    const bx = Math.floor(x / L.size)
    const bz = Math.floor(z / L.size)
    // Mostly the same block is asked for many times in a row.
    const f = this.last?.bx === bx && this.last.bz === bz ? this.last : (this.last = this.fine.get(key(bx, bz)))
    const far = () => {
      const c = this.coarseAt(x, z)[0]
      return c + ((this.lowered(x, z, c) ?? c) - c) * sunkBy(this.coastBox.value.w)
    }
    if (!f?.h || f.morph <= 0) return Math.max(0, far())
    const w = L.n + 1
    const u = (x - bx * L.size) / L.step
    const v = (z - bz * L.size) / L.step
    const i = Math.min(L.n - 1, Math.floor(u))
    const j = Math.min(L.n - 1, Math.floor(v))
    const k = j * w + i
    const a = u - i
    const b = v - j
    // Every corner stays above the sea by itself, as in the shader.
    const { h: own, low } = f
    const l = plain ? f.l0 : f.l
    if (f.partly) return facet((q) => {
      const h = own[q] + (l ? l[q] * low : 0)
      const share = this.share(f, (q % w) / L.n, Math.floor(q / w) / L.n)
      if (share === 1) return Math.max(0, h)
      const c = this.under(f, q)
      return Math.max(0, c + (h - c) * share)
    }, k, w, a, b)
    // By far the most common case, so written out: facet() without a function for its corners.
    const e = l ? low : 0, d = l ?? own
    const q = Math.max(0, own[k + 1] + d[k + 1] * e), r = Math.max(0, own[k + w] + d[k + w] * e)
    if (a + b <= 1) { const o = Math.max(0, own[k] + d[k] * e); return o + a * (q - o) + b * (r - o) }
    const o = Math.max(0, own[k + w + 1] + d[k + w + 1] * e)
    return o + (1 - a) * (r - o) + (1 - b) * (q - o)
  }
  /** The slope that light and paint see on the map around: that of the survey, evenly from corner to corner, whatever the water took. */
  private lean(x: number, z: number, out: number[]) {
    const L = this.meta.fine
    const bx = Math.floor(x / L.size), bz = Math.floor(z / L.size)
    const f = this.fine.get(key(bx, bz))
    if (!f?.mesh || f.morph <= 0) { const c = this.coarseAt(x, z); out[0] = c[1], out[1] = c[2]; return }
    const { aG, aGC } = f.mesh.geometry.attributes
    const own = aG.array, from = aGC.array
    const w = L.n + 1
    const u = (x - bx * L.size) / L.step, v = (z - bz * L.size) / L.step
    const i = Math.min(L.n - 1, Math.floor(u)), j = Math.min(L.n - 1, Math.floor(v))
    const k = j * w + i, a = u - i, b = v - j
    // The three corners of its triangle, and how much each counts.
    const under = a + b <= 1
    out[0] = out[1] = 0
    for (let c = 0; c < 3; c++) {
      const q = c === 0 ? (under ? k : k + w + 1) : c === 1 ? k + 1 : k + w
      const m = c === 0 ? Math.abs(1 - a - b) : c === 1 ? (under ? a : 1 - b) : under ? b : 1 - a
      const s = f.partly ? this.share(f, (q % w) / L.n, Math.floor(q / w) / L.n) : 1
      for (let e = 0; e < 2; e++) out[e] += m * (from[q * 2 + e] * (1 - s) + own[q * 2 + e] * s)
    }
  }
  /** How much of its own height a corner of a block has by now: `w` in the shader. */
  private share(f: Fine, x: number, z: number) {
    let w = f.near![4]
    if (x > 0.25 && x < 0.75 && z > 0.25 && z < 0.75) return w
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const m = f.near![j * 3 + i]
      if (m >= w) continue
      const d = Math.max(i < 1 ? x : i > 1 ? 1 - x : 0, j < 1 ? z : j > 1 ? 1 - z : 0)
      if (d < 0.25) w = Math.min(w, m + (1 - m) * smooth(0, 0.25, d))
    }
    return w
  }
  /** The coarse land under a corner of a block, from which it comes in. */
  private under(f: Fine, k: number) {
    const L = this.meta.fine
    const c = f.from![k]
    const { tide } = this
    if (!tide) return c
    if (f.c?.tide !== tide) f.c = { tide, to: new Float32Array((L.n + 1) ** 2).fill(NaN) }
    const { to } = f.c
    if (Number.isNaN(to[k])) to[k] = this.lowered(f.bx * L.size + (k % (L.n + 1)) * L.step, f.bz * L.size + Math.floor(k / (L.n + 1)) * L.step, c) ?? c
    return c + (to[k] - c) * sunkBy(this.coastBox.value.w)
  }

  /** `next`: where the camera is going to come down. The land there is made ready before the camera arrives. */
  update(dt: number, fx: number, fz: number, dist: number, ox: number, oz: number, next: { x: number; z: number; dist: number }[] = []) {
    this.drawn = true
    this.shore(dt, fx, fz, dist, ox, oz)
    this.ebb()
    if (this.coverBox.value.z > 0) this.coverOn.value = Math.min(1, this.coverOn.value + dt / 2)
    this.areaBox.value.x = this.areaAt[0] - ox
    this.areaBox.value.y = this.areaAt[1] - oz
    this.coverBox.value.x = this.coverAt[0] - ox
    this.coverBox.value.y = this.coverAt[1] - oz
    const L = this.meta.fine
    const range = (d: number) => (d > 45000 ? 0 : Math.min(PHONE ? 11000 : 19000, 5500 + d * 1.3))
    const reach = range(dist)
    const changed: Box[] = []
    /** Land that is on its way to another height. Around the eye all that stands on it goes with it, further off it follows at half way and at the end. */
    const moving: Box[] = []
    const going = (f: Fine, before: number, now: number, end: boolean, over: number) => {
      const box: Box = [f.bx * L.size - over, f.bz * L.size - over, (f.bx + 1) * L.size + over, (f.bz + 1) * L.size + over]
      if (end || (before < 0.5) !== (now < 0.5)) changed.push(box)
      else if (dist < 600 && meet(box, [fx - AROUND, fz - AROUND, fx + AROUND, fz + AROUND])) moving.push([Math.max(box[0], fx - AROUND), Math.max(box[1], fz - AROUND), Math.min(box[2], fx + AROUND), Math.min(box[3], fz + AROUND)])
    }
    // As with the patches, see setPatch().
    this.held += dt
    const go = PHONE && dist < 600 && (this.rest = !this.rest) ? 0 : this.held
    this.held -= go
    const queue: [number, Fine][] = []
    const { tide } = this
    let wash: Fine | undefined
    if (tide) {
      let best = Infinity
      for (const f of this.fine.values()) if (f.state === 'ready' && f.shore !== tide) {
        const d = Math.hypot((f.bx + 0.5) * L.size - fx, (f.bz + 0.5) * L.size - fz)
        if (d < best) best = d, wash = f
      }
    }
    for (const f of this.fine.values()) {
      const d = Math.hypot((f.bx + 0.5) * L.size - fx, (f.bz + 0.5) * L.size - fz)
      // Far away every second point is enough, and seen from low down the far land is a thin strip.
      // Never where one stands: heights are read from the full surface (height()).
      f.far = d > (PHONE ? 3500 + dist : Math.min(8000 + dist, 4500 + 6 * dist))
      const off = next.map((q) => Math.hypot((f.bx + 0.5) * L.size - q.x, (f.bz + 0.5) * L.size - q.z))
      const slack = f.state === 'empty' ? 1 : 1.35
      f.want = d < reach * slack || off.some((e, i) => e < range(next[i].dist) * slack)
      if (f.want && f.state === 'empty') queue.push([Math.min(d, ...off), f])
      const to = f.want && f.state === 'ready' ? 1 : 0
      if (go && f.morph !== to) {
        const before = f.morph
        f.morph = to > f.morph ? Math.min(1, f.morph + go / 1.1) : Math.max(0, f.morph - go / 0.6)
        // A quarter of its neighbours comes in with it, see share().
        going(f, before, f.morph, f.morph === to, L.size / 4)
      }
      // One block in a picture, or the walk would halt for a moment: the nearest first.
      if (f === wash) {
        const had = !!f.l
        // One that is only just coming in brings it along.
        if (f.morph === 0) this.wash(f), (f.low = f.l ? 1 : 0)
        else if (this.wash(f) && had) changed.push([f.bx * L.size, f.bz * L.size, (f.bx + 1) * L.size, (f.bz + 1) * L.size])
      }
      if (go && f.l && f.low < 1) {
        const before = f.low
        f.low = Math.min(1, f.low + go / 1.1)
        going(f, before, f.low, f.low === 1, 0)
      }
      if (!f.want && f.state === 'ready' && f.morph === 0) {
        this.group.remove(f.mesh!)
        f.mesh!.geometry.dispose()
        f.mesh!.material.dispose()
        f.mesh = f.h = f.l = f.l0 = f.from = f.c = f.near = f.shore = undefined
        f.low = 0
        f.state = 'empty'
      }
    }
    queue.sort((a, b) => a[0] - b[0])
    for (const [, f] of queue) {
      if (this.inFlight >= 4) break
      void this.loadFine(f)
    }
    for (const f of this.fine.values()) if (f.mesh) {
      const m = (f.near = f.mesh.material.uniforms.uMorph.value as number[])
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) m[j * 3 + i] = this.fine.get(key(f.bx + i - 1, f.bz + j - 1))?.morph ?? 0
      f.partly = m.some((v) => v < 1)
    }
    // The patches draw the shoreline finer than the map does.
    if (tide !== this.fitted) {
      this.fitted = tide
      for (const p of this.patches.values()) changed.push(boxOf(p))
    }
    if (moving.length) {
      for (const p of this.order) if (moving.some((b) => meet(b, boxOf(p)))) this.fit(p, true)
      this.changed(moving, true)
    }
    const masks = new Map<string, number>()
    for (const f of this.fine.values()) {
      if (f.state !== 'ready' || !f.mesh) continue
      f.mesh.material.uniforms.uLow.value = f.low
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
    // Those that show, in their order. Were there ever more than places, the lowest would go without: the map is drawn under them then.
    const shown = this.order.filter((p) => p.form > 0)
    for (const p of this.order) {
      const u = p.mesh.material.uniforms
      p.mesh.position.set(p.x - p.half - ox, 0, p.z - p.half - oz)
      u.uMorph.value[4] = p.form
      p.mesh.visible = p.form > 0
      const slot = shown.indexOf(p) - Math.max(0, shown.length - PLACE_SLOTS)
      u.uSelf.value = p.form > 0 && slot >= 0 ? slot : -1
      if (p.form > 0 && slot >= 0) U.uCut.value[slot].set(p.x - ox, p.z - oz, p.half - 2 * p.step, p.wide ? 2 : 1)
      // The colours of the two nearest to it that it covers.
      const low = shown.length > 1 && p.form > 0 ? this.beneath(p).slice(-2) : []
      u.uUnders.value = low.length
      for (const k of [0, 1]) {
        const q = low[k], at = k ? u.uUnder1 : u.uUnder0
        at.value = q ? q.mesh.material.uniforms.uPatch.value : this.none.value
        if (!q) continue
        const v = q.mesh.material.uniforms, d = v.uDisc.value
        u.uUnderAt.value[k].set(p.x - p.half - q.x + q.half, p.z - p.half - q.z + q.half, q.half * 2, q.form)
        u.uUnderLook.value[k].copy(v.uPatchLook.value)
        u.uUnderDisc.value[k].set(d.x, d.y, d.z, v.uMelt.value)
      }
    }
    for (let slot = shown.length; slot < PLACE_SLOTS; slot++) U.uCut.value[slot].w = 0
    if (changed.length) {
      for (const p of this.order) if (changed.some((b) => meet(b, boxOf(p)))) this.fit(p)
      this.changed(changed)
    }
  }

  /** Lays a detailed square around a metric capture. Returns how far its ground must be raised to
   *  sit on the survey (0 when position and elevation agree perfectly). */
  addPatch(id: string, x: number, z: number, data: Uint8Array, cell: number, n: number, { tide, up = 0, whole = data, closer = whole, follow, sink = 0.5, wide = false }: { tide?: number; /** Metres higher than measured, by hand. */ up?: number; /** The same patch with all of its cover, not only where the scan is shown: that decides its height. */ whole?: Uint8Array; /** The same with the cover for whoever looks closer. */ closer?: Uint8Array; /** The land takes its shape from all of the scan, for steep coasts where the survey is far too flat. */ follow?: boolean; /** Metres that the land stays below the scan. */ sink?: number; /** The surroundings of a phone scan. */ wide?: boolean } = {}) {
    const w = n + 1
    const N = w * w
    const rgba = data.slice(0, n * n * 4)
    const view = new DataView(data.buffer, data.byteOffset)
    const half = (n * cell) / 2
    // Where it meets the square of another drone scan that is here already, it takes the same corners. Then either carries on the ground of the other as
    // it is. With corners that lay in between it cut off tops and filled hollows of steep ground: up to 32 cm in the dune of the windmill.
    const box: Box = [x - half, z - half, x + half, z + half]
    const next = wide ? undefined : [...this.patches].find(([other, q]) => other !== id && !q.wide && q.step === cell && meet(box, boxOf(q)))?.[1]
    /** How far the square moves for that, in cells: half a cell at most. Its ground stays where it is. */
    const [di, dj] = next ? [next.x - x, next.z - z].map((d) => d / cell - Math.round(d / cell)) : [0, 0]
    x += di * cell
    z += dj * cell
    /** Something evenly between the middles of the four cells around a point. */
    const mixed = (u: number, v: number, f: (k: number) => number) => {
      const i = Math.floor(u), j = Math.floor(v), at = (a: number, b: number) => f(Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a)))
      return (at(i, j) * (i + 1 - u) + at(i + 1, j) * (u - i)) * (j + 1 - v) + (at(i, j + 1) * (i + 1 - u) + at(i + 1, j + 1) * (u - i)) * (v - j)
    }
    const read = (i: number, j: number, f: (k: number) => number) => mixed(i - 0.5 + di, j - 0.5 + dj, f)
    const own = new Float32Array(N)
    let weight = new Float32Array(N)
    let cover = new Float32Array(N)
    const pos = new Float32Array(N * 3)
    const dist = new Float32Array(N)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        own[k] = read(i, j, (q) => view.getInt16(n * n * 4 + q * 2, true) / 100)
        weight[k] = read(i, j, (q) => rgba[q * 4 + 3] / 255)
        cover[k] = read(i, j, (q) => whole[q * 4 + 3] / 255)
        pos[k * 3] = i * cell
        pos[k * 3 + 2] = j * cell
        dist[k] = 1e4
      }
    // Outside the capture the weight falls off over about 80 m. In the two outermost cells there is nothing of it: there the square ends, see edge().
    const spread = (weight: Float32Array<ArrayBuffer>, less = wide ? 0.09 : 0.05) => {
      for (let pass = 0; pass < 24; pass++) {
        const next = weight.slice()
        for (let j = 1; j < n; j++)
          for (let i = 1; i < n; i++) {
            const k = j * w + i
            next[k] = Math.max(weight[k], Math.max(weight[k - 1], weight[k + 1], weight[k - w], weight[k + w]) - less)
          }
        weight = next
      }
      for (let j = 0; j < w; j++)
        for (let i = 0; i < w; i++) weight[j * w + i] *= Math.min(1, Math.max(0, Math.min(i, j, n - i, n - j) - 2) / 8)
      return weight
    }
    const known: number[] = []
    cover.forEach((v, k) => v > 0.97 && known.push(k))
    const sinks = wide ? undefined : this.rim(weight, w, sink)
    const near = wide ? spread(weight) : undefined
    // Its colour ends soon after its rim: grass and leaves of the scan make a plain paint.
    weight = wide ? spread(weight, 0.18) : spread(weight)
    if (follow) cover = spread(cover)
    const far = wide ? spread(cover.map((_, k) => read(k % w, Math.floor(k / w), (q) => closer[q * 4 + 3] / 255)) as Float32Array<ArrayBuffer>) : cover
    /** Its shape may reach further than its colour. Not where few photos looked: there its ground is full of spikes. */
    const shape = follow ? this.even(own, w).map((sure, k) => Math.max(sure * cover[k], weight[k])) : near ?? weight
    calm(rgba, n)
    if (di || dj) { const c = rgba.slice(); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) rgba[(j * n + i) * 4 + e] = mixed(i + di, j + dj, (k) => c[k * 4 + e]) }
    // What covers this square paints its colours too, and has to know how far they reach.
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * w + i; rgba[(j * n + i) * 4 + 3] = (Math.min(1, weight[k]) + Math.min(1, weight[k + 1]) + Math.min(1, weight[k + w]) + Math.min(1, weight[k + w + 1])) * 63.75 }
    const tex = new THREE.DataTexture(rgba, n, n, THREE.RGBAFormat)
    tex.magFilter = tex.minFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    for (const k of ['aH', 'aC']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(N), 1))
    for (const k of ['aG', 'aGC']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array(N * 2), 2))
    geo.setAttribute('aD', new THREE.BufferAttribute(dist, 1))
    geo.setAttribute('aW', new THREE.BufferAttribute(weight, 1))
    geo.setAttribute('aL', this.level(N))
    geo.setIndex(this.grid(n, 1))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(half, 500, half), half * 1.5 + 1500)
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { ...U, ...W, uAreas: this.areas, uAreaBox: this.areaBox, uCover: this.cover, uKind: this.kind, uCoverBox: this.coverBox, uCoverOn: this.coverOn, uCoast: this.coast, uCoastBox: this.coastBox, uPatch: { value: tex }, uPatchTint: this.tint, uPatchLook: { value: new THREE.Vector4(1, 0, 1, 1) }, uShift: { value: new THREE.Vector2((((x - half) % 4096) + 4096) % 4096, (((z - half) % 4096) + 4096) % 4096) }, uMorph: { value: new Array(9).fill(0) }, uSize: { value: half * 2 }, uMelt: { value: wide ? 0 : 1 }, uFine: { value: 2 }, uLow: { value: 0 }, uMask: { value: 0 }, uSelf: { value: -1 }, uDisc: { value: new THREE.Vector3() }, ...this.noUnders() },
    })
    const p: Patch = { mesh: new THREE.Mesh(geo, mat), x, z, half, n, step: cell, own, land: new Float32Array(N), lean: new Float32Array(N * 2), from: geo.getAttribute('aC').array as Float32Array, to: geo.getAttribute('aH').array as Float32Array, weight: shape, known, form: 0, tide, up, sink, sinks, wide, ...(near && { reach: [near, far] }) }
    this.patches.set(id, p)
    this.order = this.stacked()
    this.group.add(p.mesh)
    this.fit(p)
  }
  private noUnders = () => ({ uUnders: { value: 0 }, uUnder0: { value: this.none.value }, uUnder1: { value: this.none.value }, uUnderAt: { value: [0, 1].map(() => new THREE.Vector4(0, 0, 1, 0)) }, uUnderLook: { value: [0, 1].map(() => new THREE.Vector4(1, 0, 1, 1)) }, uUnderDisc: { value: [0, 1].map(() => new THREE.Vector4()) } })

  /** How deep the land may lie under each corner. In the middle of a scan nothing shows that it is lower, but where the scan ends one would look
   *  under it: there it stood on the land like a tile. So over the last 12 m the land comes up to it. */
  private rim(cover: Float32Array, w: number, sink: number) {
    const from = cover.map((v) => (v > 0.97 ? 9 : 0))
    for (let pass = 0; pass < 4; pass++) {
      const was = from.slice()
      for (let k = 0; k < from.length; k++) {
        const i = k % w, j = Math.floor(k / w)
        from[k] = Math.min(was[k], 1 + Math.min(i ? was[k - 1] : 0, i < w - 1 ? was[k + 1] : 0, j ? was[k - w] : 0, j < w - 1 ? was[k + w] : 0))
      }
    }
    return from.map((d) => Math.min(sink, 0.12) + Math.max(0, sink - 0.12) * smooth(0.5, 3.5, d))
  }
  /** How far a measured ground can be believed, 0 to 1 for each corner: a slope is fine however steep, spikes are not. */
  private even(own: Float32Array, w: number) {
    const near = (v: Float32Array, r: number, start: number, add: (a: number, b: number) => number) => {
      // First along the rows, then across them.
      for (const [one, other] of [[1, w], [w, 1]]) {
        const out = new Float32Array(v.length)
        for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
          let s = start
          for (let d = -r; d <= r; d++) s = add(s, v[j * other + Math.min(w - 1, Math.max(0, i + d)) * one])
          out[j * other + i * one] = s
        }
        v = out
      }
      return v
    }
    const sum = (a: number, b: number) => a + b
    const mean = near(own, 2, 0, sum)
    const rough = near(own.map((h, k) => Math.abs(h - mean[k] / 25)), 3, 0, Math.max)
    return near(rough.map((r) => 1 - smooth(1.2, 3, r)), 4, 0, sum).map((v) => v / 81)
  }

  /** Ground of the place in metres above the sea, chosen so capture and survey agree on average. */
  baseOf(id: string) {
    const p = this.patches.get(id)
    return p ? (p as Patch & { base: number }).base : undefined
  }
  /** A phone scan with its surroundings opens for whoever looks closer, or closes again. */
  open(id: string, on: boolean) {
    const p = this.patches.get(id)
    const next = p?.reach?.[+on]
    if (!p || !next || p.weight === next) return
    p.weight = next
    this.shape(p)
    if (p.form > 0) this.follow(p)
    this.changed([boxOf(p)])
  }
  /** How far round a point the ground of a phone scan shows its colours now. */
  spread(id: string, x: number, z: number, r: number) {
    const p = this.patches.get(id)
    p?.mesh.material.uniforms.uDisc.value.set(x - p.x + p.half, z - p.z + p.half, r)
  }
  /** look: the colour settings of the scan, which count for the ground it lends as well. */
  setPatch(id: string, form: number, look?: Grade) {
    const p = this.patches.get(id)
    if (!p) return
    if (look) p.mesh.material.uniforms.uPatchLook.value.set(...look)
    if (p.form === form) return
    // While it comes and goes everything on it moves with it. That takes 2 ms, so on phones land and all move in every other picture.
    const moving = form > 0 && form < 1 && p.form > 0
    if (moving && PHONE && (this.odd = !this.odd)) return
    p.form = form
    p.mesh.material.uniforms.uMorph.value[4] = form
    this.follow(p)
    this.changed([boxOf(p)], moving)
  }
  removePatch(id: string) {
    const p = this.patches.get(id)
    if (!p) return
    this.patches.delete(id)
    // The hole in the land under it closes with it. Its slot is only given out afresh in the next picture, and until then one looked
    // through the land into the sky.
    const slot = p.mesh.material.uniforms.uSelf.value
    if (slot >= 0) U.uCut.value[slot].w = 0
    p.form = 0
    this.follow(p)
    this.order = this.stacked()
    for (const q of this.order) q.mesh.material.uniforms.uUnders.value = 0
    this.group.remove(p.mesh)
    p.mesh.geometry.dispose()
    p.mesh.material.uniforms.uPatch.value.dispose()
    p.mesh.material.dispose()
    this.changed([boxOf(p)])
  }

  private routeDistance(x: number, z: number) {
    const L = this.meta.fine
    const f = this.fine.get(key(Math.floor(x / L.size), Math.floor(z / L.size)))
    if (!f?.mesh) return 1e4
    const i = Math.min(L.n - 1, Math.floor((x - f.bx * L.size) / L.step))
    const j = Math.min(L.n - 1, Math.floor((z - f.bz * L.size) / L.step))
    return f.mesh.geometry.getAttribute('aD').array[j * (L.n + 1) + i]
  }

  /** quick: only its height, while the land moves. */
  private fit(p: Patch, quick = false) {
    const g = p.mesh.geometry
    const at = (k: string) => g.getAttribute(k) as THREE.BufferAttribute
    const w = p.n + 1
    const { land } = p
    for (let k = 0; k < land.length; k++) land[k] = this.survey(p.x - p.half + (k % w) * p.step, p.z - p.half + Math.floor(k / w) * p.step)
    // Over all of the scan: the middle of a small circle is far too low on a steep cape, where the survey is too flat.
    const off = p.tide !== undefined ? [] : (quick ? p.known.filter((_, q) => q % 8 === 0) : p.known).map((k) => this.survey(p.x - p.half + (k % w) * p.step, p.z - p.half + Math.floor(k / w) * p.step, true) - p.own[k])
    const dist = at('aD').array as Float32Array
    const slope = [0, 0]
    if (!quick) for (let k = 0; k < dist.length; k++) {
      const x = p.x - p.half + (k % w) * p.step, z = p.z - p.half + Math.floor(k / w) * p.step
      dist[k] = this.routeDistance(x, z)
      this.lean(x, z, slope)
      p.lean.set(slope, k * 2)
    }
    p.lift = this.edge(p, (x, z) => this.survey(x, z), land, p.lift)
    at('aD').needsUpdate = !quick
    off.sort((a, b) => a - b)
    const base = (p.tide ?? off[off.length >> 1] ?? this.survey(p.x, p.z, true)) + p.up
    ;(p as Patch & { base: number }).base = base
    this.shape(p, quick)
    if (p.form > 0) this.follow(p)
  }
  /** Where a square ends, what lies around it begins, and between the two one must not be able to look under the land. Their triangles are not the same, so
   *  heights that agree at the corners are a few centimetres apart between them. So the square lies as high as the other or higher along the line
   *  where the other stops, and goes down under it in its outermost cell. This gives how much each corner on that line has to be raised. */
  private edge(p: Patch, at: (x: number, z: number) => number, h: Float32Array, lift: Float32Array = new Float32Array(h.length)) {
    const w = p.n + 1, [x0, z0] = [p.x - p.half, p.z - p.half]
    lift.fill(0)
    for (const line of [2, p.n - 2]) for (const [one, other] of [[1, w], [w, 1]]) for (let i = 2; i < p.n - 2; i++) {
      const k = line * other + i * one
      let most = 0
      for (const t of [0.02, 0.2, 0.4, 0.6, 0.8, 0.98]) {
        const [a, b] = [(i + t) * p.step, line * p.step]
        // A hair to the outside, where the other is still drawn.
        const c = b + (line === 2 ? -1e-3 : 1e-3)
        most = Math.max(most, at(x0 + (one === 1 ? a : c), z0 + (one === 1 ? c : a)) - Math.max(0, h[k]) * (1 - t) - Math.max(0, h[k + one]) * t)
      }
      for (const q of [k, k + one]) lift[q] = Math.max(lift[q], most + (h[q] > 0 ? 0.01 : 0))
    }
    return lift
  }
  /** Brings the land to the ground of the scan, as far out as its weight says. quick: as above. */
  private shape(p: Patch, quick = false) {
    const g = p.mesh.geometry
    const at = (k: string) => g.getAttribute(k) as THREE.BufferAttribute
    const w = p.n + 1
    const land = at('aC').array as Float32Array
    const X = (k: number) => p.x - p.half + (k % w) * p.step, Z = (k: number) => p.z - p.half + Math.floor(k / w) * p.step
    // What it lies on: the map, and the squares under it as they are drawn now.
    const low = this.beneath(p)
    /** Whose square lies there under each corner, and how much of a say the ground of its scan has. */
    const on_ = low.length ? new Array<Patch | undefined>(land.length) : undefined
    const say = low.length ? new Float32Array(land.length) : undefined
    land.set(p.land)
    if (on_ && say) for (let k = 0; k < land.length; k++) {
      const q = (on_[k] = this.topmost(low, X(k), Z(k)))
      if (!q) continue
      land[k] = this.onto(q, X(k), Z(k))
      // A phone saw its own spot better than a drone did from the air.
      for (const l of low) if (this.inside(l, X(k), Z(k))) say[k] = Math.max(say[k], l.form * (p.wide && !l.wide ? 0.25 : 1) * this.between(l, X(k), Z(k), (c) => smooth(0, 1, l.weight[c])))
    }
    const lift = low.length ? this.edge(p, (x, z) => { const q = this.topmost(low, x, z); return q ? this.onto(q, x, z) : this.survey(x, z) }, land) : p.lift
    if (lift) for (let k = 0; k < land.length; k++) land[k] += lift[k]
    /** How far the land follows the ground of this scan: less where one under it knows better. */
    const much = (k: number) => {
      const t = Math.min(1, p.weight[k]), e = t * t * (3 - 2 * t)
      return say?.[k] ? (e * e ** 8) / (e ** 8 + say[k] ** 8) : e
    }
    const { base } = p as Patch & { base: number }
    const h = at('aH').array as Float32Array
    // The slope that light and paint see is that of the land before the water took from it, as on the map around: or its square would show.
    const plain = new Float32Array(h.length)
    const c = this.square?.data?.length ? this.square : undefined
    if (p.sea?.of !== c?.data) {
      p.sea = c && { of: c.data!, off: new Float32Array(h.length).fill(-400), open: new Float32Array(h.length) }
      if (c) for (let k = 0; k < h.length; k++) {
        const x = p.x - p.half + (k % w) * p.step, z = p.z - p.half + Math.floor(k / w) * p.step
        if (within(c, x, z)) p.sea!.off[k] = this.out(c, x, z), p.sea!.open[k] = this.sea(x, z)
      }
    }
    const { sea } = p
    const own = at('aW').array
    for (let k = 0; k < h.length; k++) {
      const e = much(k)
      // Under the capture the land stays a little lower, so its own ground is what shows.
      const on = land[k] + (base + p.own[k] - (p.sinks?.[k] ?? p.sink) * e - land[k]) * e
      // Here the shoreline is drawn finer than the map has it, but not at the edge, where the two meet, and not where a scan gives the ground.
      const i = k % w, j = Math.floor(k / w)
      const free = (1 - Math.min(1, own[k])) * Math.min(1, Math.max(0, Math.min(i, j, p.n - i, p.n - j) - 3) / 10)
      plain[k] = on
      h[k] = free > 0 && sea && sea.off[k] > -70 && on > 0 && on < 60 ? on + (sinks(on, sea.off[k], Math.max(sea.open[k], 1 - smooth(8, 14, on))) - on) * free : on
    }
    if (!quick) {
      const was = at('aGC').array, now = at('aG').array, slope = [0, 0]
      for (let k = 0; k < h.length; k++) {
        const i = k % w, j = Math.floor(k / w)
        const l = i ? k - 1 : k, r = i < p.n ? k + 1 : k, u = j ? k - w : k, d = j < p.n ? k + w : k
        const q = on_?.[k]
        slope[0] = p.lean[k * 2], slope[1] = p.lean[k * 2 + 1]
        if (q) for (const e of [0, 1]) {
          const [a, b] = ['aGC', 'aG'].map((n) => q.mesh.geometry.getAttribute(n).array)
          slope[e] = this.between(q, X(k), Z(k), (c) => a[c * 2 + e] + (b[c * 2 + e] - a[c * 2 + e]) * q.form)
        }
        const a = slope[0], b = slope[1]
        // Only as far as the ground of the scan has a say does its own slope count: the triangles of the map would show as faces of rock.
        const rest = 1 - much(k)
        was[k * 2] = a
        was[k * 2 + 1] = b
        now[k * 2] = (plain[r] - plain[l] + (land[l] - land[r]) * rest) / ((r - l) * p.step) + a * rest
        now[k * 2 + 1] = (plain[d] - plain[u] + (land[u] - land[d]) * rest) / (((d - u) / w) * p.step) + b * rest
      }
    }
    // Its outermost corners go down under what is around it, see edge().
    for (let k = 0; k < h.length; k++) { const i = k % w, j = Math.floor(k / w); if (!(i && j && i < p.n && j < p.n)) h[k] -= 1.5, land[k] -= 1.5 }
    for (const k of quick ? ['aC', 'aH'] : ['aC', 'aH', 'aG', 'aGC']) at(k).needsUpdate = true
  }

  private async loadFine(f: Fine) {
    f.state = 'loading'
    this.inFlight++
    try {
      const raw = await inflate(await file(`${DATA_BASE}terrain/f_${f.bx}_${f.bz}.bin`))
      await (this.turn = this.turn.then(() => new Promise<void>((r) => requestAnimationFrame(() => r()))))
      const b = this.build(f.bx, f.bz, raw, this.meta.fine, SKIP, true)
      f.h = b.h
      f.from = b.mesh.geometry.getAttribute('aC').array as Float32Array
      f.mesh = b.mesh
      if (this.tide) this.wash(f), (f.low = f.l ? 1 : 0)
      f.state = 'ready'
      this.group.add(b.mesh)
    } catch (e) {
      console.warn('terrain block missing', f.bx, f.bz, e)
      // Until then, or for good, the coarse surface simply stays.
      if (final(e)) this.fine.delete(key(f.bx, f.bz)), (this.last = undefined)
      else void later(15000).then(() => (f.state = 'empty'))
    } finally {
      this.inFlight--
    }
  }
}
