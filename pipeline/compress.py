"""Make every scan small enough for GitHub Pages and quick to appear.

    python pipeline/compress.py                    all scans named in journey.json; run it again to carry on
    python pipeline/compress.py --only luma-memory-grave drone-0062
    python pipeline/compress.py --list             sizes so far, nothing is converted

First everything goes that the site never draws. Most of the points of a flight lie outside the ground it covers or the circle that is
shown (site/scripts/shown.mjs). Only what is still over the limit then is thinned. A phone scan is cut in two (site/scripts/shown-phone.mjs):
its subject is not thinned at all, or its lettering and stone would blur (only the few very large ones are, lightly), and what is shown
around it (stand.wide) is thinned to a fixed number. Its ball of sky, its far background and what nobody ever sees go. Each scan is
sorted into a tree from coarse to fine and written as one .rad file, which the site reads piece by piece with Range requests: about
0.9 MB is enough for a first picture. Runs on the processor only. The originals are only ever read.

What was marked in the studio under "Clean up" is taken out of a copy first (site/scripts/clean.mjs), so visitors never
load it. A scan is converted again when its clean-up changes, or the part of it that is shown.

pipeline/preview.py uses all this for a local look at new scans: CAMINO_WEB is the folder of the light files, CAMINO_DATA that of
journey.json, CAMINO_SPLATS one with originals that come before all others.
"""
import argparse, hashlib, json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, "site")
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
WEB = os.environ.get("CAMINO_WEB") or os.path.join(WORK, "web")
DATA = os.environ.get("CAMINO_DATA") or os.path.join(SITE, "public", "data")
OUT = os.path.join(WEB, "splats")
TEMP = os.path.join(WEB, "work") if os.environ.get("CAMINO_WEB") else os.path.join(WORK, "cache", "compress")
MANIFEST = os.path.join(WEB, "manifest.json")
SOURCES = [*filter(None, [os.environ.get("CAMINO_SPLATS")]), os.path.join(ROOT, "public", "splats"), os.path.join(WORK, "prep", "splats"), os.path.join(WORK, "splats")]  # as in build_journey.py: prep wins
THIN = os.path.join(WORK, "tools/splat-transform/node_modules/@playcanvas/splat-transform/bin/cli.mjs")
if not os.path.exists(THIN):  # on GitHub, where the site brings its own copy
    THIN = os.path.join(SITE, "node_modules/@playcanvas/splat-transform/bin/cli.mjs")
SHOWN, SHOWN_RULE = os.path.join(SITE, "scripts/shown.mjs"), [os.path.join(SITE, f) for f in ("scripts/shown.mjs", "scripts/ground.mjs", "src/world/shown.ts")]
SHOWN_PHONE = os.path.join(SITE, "scripts/shown-phone.mjs")
CUT, RULE = os.path.join(SITE, "scripts/clean.mjs"), os.path.join(SITE, "src/studio/clean/cut.js")
from build_journey import SAVED as SCENES  # what was saved in the studio
import parts
SPARK = os.path.join(SITE, "node_modules/@sparkjsdev/spark/dist")
DRONES, LIMIT, AIM = 41, 1000e6, 900e6
MOST, AROUND, MOST_DRONE = 900_000, 200_000, 720_000  # points kept: of the subject of a phone scan, around it, of a drone scan. The scans trained for the shown part have 675,000 and are never thinned
VERSION, VERSION_PHONE = 1, 2  # raise when ENCODER changes what it writes, or one of them if only those scans have to be made again

ENCODER = r'''
// Written by pipeline/compress.py. Usage: node encode.mjs <spark dist> <in.ply> <out.rad> <base> [x,y,z,radius of the subject]
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pathToFileURL } from 'node:url'

/** Spark's own decoder and tree builder, taken from the package the site already uses. */
async function sparkWasm(dist, cache) {
  const js = fs.readFileSync(path.join(dist, 'spark.module.js'), 'utf8')
  const b64 = js.match(/AGFzbQ[A-Za-z0-9+/]+=*/)[0]
  const map = JSON.parse(fs.readFileSync(path.join(dist, 'spark.module.js.map'), 'utf8'))
  const i = map.sources.findIndex((s) => s.endsWith('spark_rs.js'))
  const glue = path.join(cache, `spark_rs-${process.pid}.mjs`)
  fs.writeFileSync(glue, map.sourcesContent[i])
  const m = await import(pathToFileURL(glue).href)
  fs.unlinkSync(glue)
  m.initSync({ module: new WebAssembly.Module(Buffer.from(b64, 'base64')) })
  return m
}

const h2f = new Float32Array(65536)
for (let i = 0; i < 65536; i++) {
  const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, m = i & 1023
  h2f[i] = e === 31 ? (m ? NaN : s * Infinity) : e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * (m / 1024)
}
const SIZE = 65536, MIN = 8192

/** Order for streaming: each block of 65536 holds whole families, coarse ones first, then octants. */
function blocks(n, tree, pos, size, group) {
  const order = new Uint32Array(n), start = new Uint32Array(n)
  let len = 1
  order[0] = 0
  const count = (i) => tree[i * 4 + 2] & 0xffff, kid = (i) => tree[i * 4 + 3]
  const queue = [[0]]
  while (queue.length) {
    const heap = queue.shift().filter(count)
    if (!heap.length) continue
    const less = (a, b) => size[a] > size[b]
    const down = (i) => { for (;;) { let c = 2 * i + 1; if (c >= heap.length) return; if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c++; if (!less(heap[c], heap[i])) return; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c } }
    const up = (i) => { while (i) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) return; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p } }
    for (let i = heap.length >> 1; i-- > 0;) down(i)
    const end = Math.ceil((len + MIN) / SIZE) * SIZE
    const from = len, fam = []
    while (heap.length) {
      const p = heap[0], c = count(p)
      if (len + c > end) break
      fam.push(p); len += c
      const last = heap.pop(); if (heap.length) { heap[0] = last; down(0) }
      for (let k = 0; k < c; k++) if (count(kid(p) + k)) { heap.push(kid(p) + k); up(heap.length - 1) }
    }
    fam.sort((a, b) => group[a] - group[b])
    let o = from
    for (const p of fam) { start[p] = o; for (let k = 0; k < count(p); k++) order[o++] = kid(p) + k }
    if (heap.length) {
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
      for (const p of heap) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[p * 3 + a]); hi[a] = Math.max(hi[a], pos[p * 3 + a]) }
      const mid = lo.map((v, a) => (v + hi[a]) / 2), oct = Array.from({ length: 8 }, () => [])
      for (const p of heap) oct[(pos[p * 3] > mid[0]) | ((pos[p * 3 + 1] > mid[1]) << 1) | ((pos[p * 3 + 2] > mid[2]) << 2)].push(p)
      for (const k of [0, 1, 3, 2, 6, 7, 5, 4]) if (oct[k].length) queue.push(oct[k])
    }
  }
  if (len !== n) throw new Error(`tree lost points: ${len} of ${n}`)
  return { order, start }
}

const morton = (n, pos) => {
  const out = new Float64Array(n), sp = (v) => { let r = 0; for (let b = 0; b < 16; b++) r += ((v >> b) & 1) * 2 ** (3 * b); return r }
  const tab = Array.from({ length: 65536 }, (_, v) => sp(v))
  // Signed square root spreads the cells towards the middle, where the subject is.
  const q = (x) => Math.max(0, Math.min(65535, Math.round(32768 + Math.sign(x) * Math.sqrt(Math.abs(x)) * 2300)))
  for (let i = 0; i < n; i++) out[i] = tab[q(pos[i * 3])] + 2 * tab[q(pos[i * 3 + 1])] + 4 * tab[q(pos[i * 3 + 2])]
  return out
}

const pad = (b) => Buffer.concat([b, Buffer.alloc((8 - (b.length % 8)) % 8)])
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b }

function encodeRad(e, subject) {
  const n = e.numSplats, { ext0, ext1, lodTree } = e
  const f0 = new Float32Array(ext0.buffer, ext0.byteOffset, ext0.length)
  const pos = new Float32Array(n * 3), size = new Float32Array(n)
  for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) pos[i * 3 + a] = f0[i * 4 + a]; size[i] = h2f[lodTree[i * 4 + 1] >>> 16] }
  // Coarse points are refined by how large they look from the middle of the scan, not by true size:
  // otherwise the first block goes to sky and far background, and the subject arrives as a blur.
  const mids = subject ?? [0, 1, 2].map((a) => { const v = []; for (let i = 0; i < n; i += 7) if (!(lodTree[i * 4 + 2] & 0xffff)) v.push(pos[i * 3 + a]); return v.sort((x, y) => x - y)[v.length >> 1] })
  const away = new Float32Array(n)
  for (let i = 0; i < n; i++) away[i] = Math.hypot(pos[i * 3] - mids[0], pos[i * 3 + 1] - mids[1], pos[i * 3 + 2] - mids[2])
  const near = subject ? subject[3] * 0.6 : away.filter((_, i) => i % 7 === 0).sort()[Math.floor(n / 7 * 0.25)]
  // Where the subject is known, it comes first: what lies around it waits until it is twice as fine.
  for (let i = 0; i < n; i++) size[i] /= Math.max(near, away[i]) * (subject && away[i] > subject[3] * 1.3 ? 2 : 1)
  const { order, start } = blocks(n, lodTree, pos, size, morton(n, pos))
  const conv = new Float32Array(1), bits = new Uint32Array(conv.buffer)
  const toHalf = (v) => {
    conv[0] = v; const x = bits[0], s = (x >>> 16) & 0x8000; let ex = ((x >>> 23) & 255) - 112, m = x & 0x7fffff
    if (ex >= 31) return s | 0x7bff
    if (ex <= 0) return ex < -10 ? s : s | (((m | 0x800000) + (1 << (13 - ex))) >> (14 - ex))
    return s + (ex << 10) + ((m + 0x1000) >> 13)
  }
  const splatEncoding = { rgbMin: 0, rgbMax: 1, lnScaleMin: -12, lnScaleMax: 9, sh1Max: 1, sh2Max: 1, sh3Max: 1, lodOpacity: true }
  const out = []
  for (let base = 0; base < n; base += SIZE) {
    const c = Math.min(SIZE, n - base), props = [], data = []
    let at = 0
    const add = (property, encoding, raw, more = {}) => {
      const z = zlib.deflateRawSync(raw, { level: 9 })
      props.push({ offset: at, bytes: z.length, property, encoding, compression: 'gz', ...more })
      const p = pad(z); data.push(p); at += p.length
    }
    const center = Buffer.alloc(c * 6), alpha = Buffer.alloc(c), rgb = Buffer.alloc(c * 3), scales = Buffer.alloc(c * 3), quat = Buffer.alloc(c * 3), cc = Buffer.alloc(c * 2), cs = Buffer.alloc(c * 4)
    const prev = [0, 0, 0]
    for (let i = 0; i < c; i++) {
      const s = order[base + i], a = ext1[s * 4], b = ext1[s * 4 + 1], d = ext1[s * 4 + 2], q = ext1[s * 4 + 3]
      for (let k = 0; k < 3; k++) { const h = toHalf(pos[s * 3 + k]); center[k * c + i] = h & 255; center[(3 + k) * c + i] = h >> 8 }
      alpha[i] = Math.round(Math.max(0, Math.min(255, h2f[ext0[s * 4 + 3] & 0xffff] * 127.5)))
      const col = [a & 0xffff, a >>> 16, b & 0xffff], ln = [b >>> 16, d & 0xffff, d >>> 16]
      for (let k = 0; k < 3; k++) {
        const v = Math.round(Math.max(0, Math.min(255, h2f[col[k]] * 255))); rgb[k * c + i] = v - prev[k]; prev[k] = v
        const l = h2f[ln[k]]; scales[k * c + i] = l < -30 ? 0 : 1 + Math.round(Math.max(0, Math.min(254, ((l + 12) / 21) * 254)))
      }
      quat[i * 3] = Math.round((q & 1023) / 1023 * 255); quat[i * 3 + 1] = Math.round(((q >>> 10) & 1023) / 1023 * 255); quat[i * 3 + 2] = Math.round((q >>> 20) / 4095 * 255)
      const kids = lodTree[s * 4 + 2] & 0xffff
      cc.writeUInt16LE(kids, i * 2); cs.writeUInt32LE(kids ? start[s] : 0, i * 4)
    }
    add('center', 'f16_lebytes', center)
    add('alpha', 'r8', alpha, { min: 0, max: 2 })
    add('rgb', 'r8_delta', rgb, { min: 0, max: 1 })
    add('scales', 'ln_0r8', scales, { min: -12, max: 9 })
    add('orientation', 'oct88r8', quat)
    add('child_count', 'u16', cc)
    add('child_start', 'u32', cs)
    const meta = Buffer.from(JSON.stringify({ version: 1, base, count: c, payloadBytes: at, maxSh: 0, lodTree: true, splatEncoding, properties: props }))
    const pay = Buffer.alloc(8); pay.writeBigUInt64LE(BigInt(at))
    out.push(Buffer.concat([Buffer.from('RADC'), u32(meta.length), pad(meta), pay, ...data]))
  }
  let offset = 0
  const chunks = out.map((b) => { const r = { offset, bytes: b.length }; offset += b.length; return r })
  const meta = Buffer.from(JSON.stringify({ version: 1, type: 'gsplat', count: n, maxSh: 0, lodTree: true, chunkSize: SIZE, allChunkBytes: offset, chunks, splatEncoding }) + '\n')
  return { file: Buffer.concat([Buffer.from('RAD0'), u32(meta.length), pad(meta), ...out]), chunks }
}

const [, script, dist, src, out, base, middle] = process.argv
const wasm = await sparkWasm(dist, path.dirname(script))
const reader = wasm.decode_to_gsplatarray('ply', undefined)
reader.push(fs.readFileSync(src))
const splats = reader.finish(), points = splats.len()
splats.bhatt_lod(+base)
const tree = splats.to_extsplats_lod(), { file, chunks } = encodeRad(tree, middle?.split(',').map(Number))
// Read it back the way the site will, block by block.
const { meta, chunksStart } = wasm.decode_rad_header(file.subarray(0, 65536))
let seen = 0
for (const c of meta.chunks) {
  const r = wasm.decode_to_packedsplats('rad', undefined, undefined)
  r.push(file.subarray(chunksStart + c.offset, chunksStart + c.offset + c.bytes))
  const back = r.finish()
  if (!back.lodTree || !back.splatEncoding.lodOpacity) throw new Error('block has no tree')
  seen += back.numSplats
}
if (seen !== tree.numSplats) throw new Error(`read back ${seen} of ${tree.numSplats}`)
fs.writeFileSync(out, file)
console.log(JSON.stringify({ points, nodes: tree.numSplats, bytes: file.length, first: chunksStart + chunks[0].bytes, blocks: chunks.length }))
'''


def scans():
    journey = json.load(open(os.path.join(DATA, "journey.json"), encoding="utf8"))
    found, missing = [], []
    for p in journey["places"]:
        splat = next((a for a in p.get("assets", []) if a["type"] == "splat"), None)
        if not splat:
            continue
        name = os.path.basename(splat["url"])
        path = next((f for f in (os.path.join(d, name) for d in SOURCES) if os.path.isfile(f)), None)
        found.append((p["id"], path)) if path else missing.append((p["id"], name))
    return found, missing


def cuts():
    """What the clean-up of the studio takes out of each scan: the job for clean.mjs, only where there is something to do."""
    try:
        said = json.load(open(SCENES, encoding="utf8")).get("places", {})
    except FileNotFoundError:
        return {}
    journey = json.load(open(os.path.join(DATA, "journey.json"), encoding="utf8"))
    out = {}
    for p in journey["places"]:
        clean = said.get(p["id"], {}).get("scene", {}).get("clean", {})
        shapes = [s for s in clean.get("shapes", []) if not s.get("off")]
        if p.get("transform") and (shapes or clean.get("loose")):
            out[p["id"]] = {"transform": p["transform"], "shapes": shapes, "loose": clean.get("loose", 0)}
    return out


def views():
    """The job for shown.mjs, for every drone scan: where it stands, how much of it is shown, and its water. For phone scans that for
    shown-phone.mjs: subject and surroundings, and the ground measured there (site/scripts/bubble.mjs)."""
    read = lambda n: json.load(open(os.path.join(DATA, n), encoding="utf8"))
    journey, water = read("journey.json"), read("water.json") if os.path.exists(os.path.join(DATA, "water.json")) else {}
    info = read("splat-info.json") if os.path.exists(os.path.join(DATA, "splat-info.json")) else {}
    out = {}
    for p in journey["places"]:
        if not p.get("transform"): continue
        s, stand = p.get("scene") or {}, p.get("stand") or {}
        if p.get("transformCertain") is False:
            if not stand.get("focus") or not stand.get("edge"): continue
            job = {"phone": True, "place": {"id": p["id"], "transform": p["transform"], "transformCertain": False, "stand": stand, "scene": {"setting": s.get("setting")}}}
            # "Show only up to" of the studio, in the measure of the scan before it was made larger there.
            # Under the ball of a sphere the scan keeps its own measures, and goes further only where the ball does: within() in wide.ts.
            if s.get("clean", {}).get("ball"): job["place"]["scene"] |= {"sphere": s["sphere"], "clean": {"ball": True, **{k: v for k, v in s["clean"].items() if k == "soft"}}}
            elif reach := s.get("clean", {}).get("reach"):
                hand = s.get("shift") or {}; clean = job["place"]["scene"]["clean"] = {"reach": reach / (hand.get("size") or 1)}
                if m := s["clean"].get("middle"): q = parts.spun([m[0], 0, m[1]], hand, -1); clean["middle"] = [round(q[0], 4), round(q[2], 4)]
                # Where less is shown than the subject, it is that much round the chosen middle: standing() in shapes.ts.
                if m and clean["reach"] <= stand["edge"]: job["place"]["stand"] = {**stand, "focus": [clean["middle"][0], stand["focus"][1], clean["middle"][1]]}
            patch = os.path.join(DATA, "patches", p["id"] + ".bin")
            around = next((info.get(a["url"], {}).get("around") for a in p.get("assets", []) if a["type"] == "splat"), None)
            if around and os.path.exists(patch): job |= {"around": around, "patch": patch}
            out[p["id"]] = job
            continue
        scene = {"clean": {k: v for k, v in s.get("clean", {}).items() if k in ("reach", "middle", "soft", "largest")}, "shift": {k: v for k, v in s.get("shift", {}).items() if k in ("turn", "size")}}
        # As cover() in splats.ts lays the land under the ball of a sphere: whole inside of it.
        if s.get("clean", {}).get("ball"): scene["clean"] |= {"reach": scene["clean"]["reach"] / .85, "soft": .15}
        if "water" in s: scene["water"] = s["water"]
        out[p["id"]] = {"place": {"id": p["id"], "transform": p["transform"], "scene": scene},
                        "water": {k: {p["id"]: water[k][p["id"]]} for k in ("places", "frames") if p["id"] in water.get(k, {})}}
    return out


def shown_sign(view):
    """A short name for the part that is shown. The same as long as the same points would stay."""
    if not view: return None
    if not view.get("phone"): return hashlib.md5((json.dumps(view, sort_keys=True) + "".join(open(f, encoding="utf8").read() for f in SHOWN_RULE)).encode()).hexdigest()[:10]
    # The patch by what is in it, not by where it lies. Turning the camera elsewhere or another colour is no reason.
    p, patch = view["place"], view.get("patch")
    stand = {k: v for k, v in p["stand"].items() if k in ("edge", "focus", "tall", "top")}
    wide = {k: v for k, v in (p["stand"].get("wide") or {}).items() if k in ("r", "close", "core", "top", "over", "blur")}
    said = [p["transform"], p["scene"], stand, wide, hashlib.md5(open(patch, "rb").read()).hexdigest() if patch and (wide or p["scene"].get("clean")) else None]
    return hashlib.md5((json.dumps(said, sort_keys=True) + open(SHOWN_PHONE, encoding="utf8").read()).encode()).hexdigest()[:10]


def sign(job):
    """A short name for a clean-up. The same as long as the same points would go."""
    if not job:
        return None
    rule = open(RULE, encoding="utf8").read()
    return hashlib.md5((json.dumps(job, sort_keys=True) + rule).encode()).hexdigest()[:10]


def load():
    try:
        return json.load(open(MANIFEST, encoding="utf8"))
    except FileNotFoundError:
        return {}


def save(done):
    with open(MANIFEST + ".part", "w", encoding="utf8") as f:
        json.dump(done, f, indent=1, sort_keys=True)
    os.replace(MANIFEST + ".part", MANIFEST)


def stale():
    """Scans whose .rad was made from another version of the original. The site would draw those old points
    with the new position and ground, so build_journey.py asks for this after every change."""
    done, jobs, seen = load(), cuts(), views()
    old = lambda i, p: i in done and (done[i]["stamp"].split()[1:3] != stamp(p, 0, 0).split()[1:3] or done[i].get("cut") != sign(jobs.get(i))
                                      or "shown" in done[i] and done[i]["shown"] != shown_sign(seen.get(i))
                                      or phone(seen.get(i)) and done[i]["stamp"].split()[0] != stamp(p, 0, 0, True).split()[0])
    return [i for i, p in scans()[0] if old(i, p)]


def phone(view):
    return bool(view and view.get("phone"))


def stamp(path, points, base, phone=False):
    s = os.stat(path)
    return f"{f'p{VERSION_PHONE}' if phone else f'v{VERSION}'} {s.st_size} {int(s.st_mtime)} {points} {base}"


def run(*cmd):
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf8", errors="replace")
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip()[-600:])
    return r.stdout


def convert(id, path, points, base, job=None, view=None):
    cut, note, part_, far, less, thinned = (os.path.join(TEMP, id + end) for end in (".cut.spz", ".cut.json", ".shown.spz", ".far.spz", ".near.ply", ".far.ply"))
    ply, part = os.path.join(TEMP, id + ".ply"), os.path.join(TEMP, id + ".rad")
    t = time.time()
    thin = lambda sources, to, *how: run("node", THIN, "-w", "-g", "cpu", *sources, "-N", "-H", "0", *how, "--ply-logit-opacity", to)
    try:
        source, cleaned, middle = path, {}, []
        if job:
            with open(note, "w", encoding="utf8") as f:
                json.dump(job, f)
            told = json.loads(run("node", CUT, path, note, cut))
            cleaned = {"gone": told["gone"], "cut": sign(job)}
            source = cut
            # What stays is kept as fine as before, so what goes makes the file smaller.
            if not view: points = max(1000, round(points * (1 - told["gone"] / told["points"])))
        if view:
            with open(note, "w", encoding="utf8") as f: json.dump(view, f)
        if phone(view):
            most, around = points
            told = json.loads(run("node", SHOWN_PHONE, source, note, part_, far, path))
            cleaned |= {k: told[k] for k in ("near", "far", "hidden")} | {"unseen": told["points"] - told["near"] - told["far"], "shown": shown_sign(view)}
            middle, sources = [",".join(map(str, told["middle"]))], [part_]
            if told["near"] > most:
                thin([part_], less, "--decimate-adaptive", str(most))
                sources = [less]
            if told["far"] > around:
                thin([far], thinned, "--decimate-adaptive", str(around))
                sources.append(thinned)
            elif told["far"]: sources.append(far)
            thin(sources, ply)
        else:
            few = False
            if view:
                told = json.loads(run("node", SHOWN, source, note, part_, path))
                cleaned |= {"unseen": told["unseen"], "shown": shown_sign(view)}
                few, source = told["points"] - told["unseen"] <= points, part_
            thin([source], ply, *([] if few else ["--decimate-adaptive", str(points)]))
        info = json.loads(run("node", os.path.join(TEMP, "encode.mjs"), SPARK, ply, part, str(base), *middle).strip().splitlines()[-1])
        os.replace(part, os.path.join(OUT, id + ".rad"))
    finally:
        for f in (ply, part, cut, note, part_, far, less, thinned):
            if os.path.exists(f):
                os.remove(f)
    return {**info, **cleaned, "source": os.path.basename(path), "was": os.path.getsize(path), "seconds": round(time.time() - t)}


def report(done, ids):
    here = {i: done[i] for i in ids if i in done}
    size = sum(d["bytes"] for d in here.values())
    print(f"\n{len(here)} of {len(ids)} scans done, {size / 1e6:.0f} MB (were {sum(d['was'] for d in here.values()) / 1e6:.0f} MB)")
    if not here or os.environ.get("CAMINO_WEB"):  # a preview holds only a few scans, which says nothing about them all
        return
    mean = lambda drone: (lambda v: sum(v) / len(v) if v else size / len(here))([d["bytes"] for i, d in here.items() if i.startswith("drone-") == drone])
    phones = sum(not i.startswith("drone-") for i in ids)
    a, b = phones * mean(False), DRONES * mean(True)
    print(f"projection: {phones} phone scans {a / 1e6:.0f} MB + {DRONES} drone scans {b / 1e6:.0f} MB = {(a + b) / 1e6:.0f} MB "
          f"(aim {AIM / 1e6:.0f}, limit {LIMIT / 1e6:.0f})" + ("" if a + b <= AIM else "  OVER THE AIM: lower --points"))


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--only", nargs="+", metavar="ID", help="place ids")
    a.add_argument("--points", type=int, default=MOST, help="points kept of the subject of a phone scan")
    a.add_argument("--around", type=int, default=AROUND, help="points kept of what is shown around it")
    a.add_argument("--drone-points", type=int, default=MOST_DRONE, help="points kept per drone scan, after what is never shown is gone")
    a.add_argument("--base", type=float, default=3, help="how much coarser each level is; higher is smaller but rougher from afar")
    a.add_argument("--jobs", type=int, default=3, help="scans at a time, about 2 GB of memory each")
    a.add_argument("--list", action="store_true")
    a = a.parse_args()
    if away := [os.path.basename(f) for f in (*SHOWN_RULE, SHOWN_PHONE, CUT, RULE, SPARK) if not os.path.exists(f)]:
        sys.exit(f"This does not work from here: {', '.join(away)} is not in {SITE}. Run it from _work/studio: python pipeline/compress.py")
    found, missing = scans()
    for id, name in missing:
        print("no file for", id, name)
    ids, done, jobs, seen = [i for i, _ in found], load(), cuts(), views()
    from phone_eyes import eyes
    for i, e in eyes(json.load(open(os.path.join(DATA, "journey.json"), encoding="utf8"))["places"]).items():
        if i in seen: seen[i]["eyes"] = e
    most = lambda i: (a.points, a.around) if phone(seen.get(i)) else a.drone_points if i in seen else a.points
    mark = lambda i, p: stamp(p, "+".join(map(str, most(i))) if phone(seen.get(i)) else most(i), a.base, phone(seen.get(i)))
    if a.list:
        return report(done, ids)
    if a.only:
        for i in set(a.only) - set(ids):
            sys.exit(f"unknown scan: {i}")
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(TEMP, exist_ok=True)
    with open(os.path.join(TEMP, "encode.mjs"), "w", encoding="utf8", newline="\n") as f:
        f.write(ENCODER)
    todo = [(i, p) for i, p in found if (not a.only or i in a.only)
            and not (done.get(i, {}).get("stamp") == mark(i, p) and done[i].get("cut") == sign(jobs.get(i)) and done[i].get("shown") == shown_sign(seen.get(i)) and os.path.isfile(os.path.join(OUT, i + ".rad")))]
    print(f"{len(todo)} to convert")
    failed = 0

    def one(job):
        id, path = job
        try:
            was = mark(id, path)
            return id, {**convert(id, path, most(id), a.base, jobs.get(id), seen.get(id)), "stamp": was}, None
        except Exception as e:
            return id, None, e

    with ThreadPoolExecutor(a.jobs) as pool:
        for id, info, error in pool.map(one, todo):
            if error:
                failed += 1
                print("FAILED", id, error, flush=True)
                continue
            done[id] = info
            save(done)
            print(f"{id:36} {info['was'] / 1e6:5.1f} -> {info['bytes'] / 1e6:4.1f} MB, first picture {info['first'] / 1e6:.2f} MB, {info['seconds']} s"
                  + (f", {info['points']:,} points, {info['unseen']:,} never shown" + (f", subject {info['near']:,}" if "near" in info else "") if "unseen" in info else "") + (f", {info['gone']} points cleaned away" if "gone" in info else ""), flush=True)
    report(done, ids)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
