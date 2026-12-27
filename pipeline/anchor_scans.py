"""Fix every scan to the map. Writes pipeline/anchors.json, which build_journey.py applies.

  python pipeline/anchor_scans.py drones [--only <place-id>]    (Python from _work/tools/osmvenv; 2 minutes for all)
  python pipeline/anchor_scans.py luma [--only <place-id>]
  python pipeline/anchor_scans.py drones --test                 how far the drone fits can be trusted

Drone scenes already have GPS position, size and heading. GPS is off by 2 to 7 m, so they are slid and turned
a little until what they show agrees with the buildings, roads and water on the map (match_map.py). This needs only the
line-up's points, so it can run before training, and the answer holds for every splat trained later. Scans without a clear
match stay on GPS. Pictures go to out/evidence. Run scan_map.py once before. Luma scans have only a GPS point, so the rest is
an estimate from the recorded phone path: the phone stood at the GPS point about 1.5 m above the
ground, and the best view it recorded faces the way the walk was going. Where the scan and the map
both show clear walls, that heading is turned to the nearest match. Estimates carry
"transformCertain": false. Phone paths are cached in <footage>/_work/cache/luma_poses.
"""
import argparse, gzip, json, math, os, pickle, re, struct, urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np

import match_map, rescue, scan_map
from build_journey import called
from gimbal_gauge import cameras, lean, metres

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site/public/data"
PHONE = 1.5
rot_y = lambda a: np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
FLIP = np.diag([1.0, -1.0, -1.0])


def matrix(q):
    x, y, z, w = np.array(q, float) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def quaternion(m):
    k = np.array([[m[0, 0] - m[1, 1] - m[2, 2], 0, 0, 0], [m[0, 1] + m[1, 0], m[1, 1] - m[0, 0] - m[2, 2], 0, 0],
                  [m[0, 2] + m[2, 0], m[1, 2] + m[2, 1], m[2, 2] - m[0, 0] - m[1, 1], 0],
                  [m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1], m[0, 0] + m[1, 1] + m[2, 2]]]) / 3
    v = np.linalg.eigh(k)[1][:, -1]
    return [round(float(c), 6) for c in v]


def read_spz(path):
    b = np.frombuffer(gzip.open(path).read(), np.uint8)
    version, n = struct.unpack("<II", b[4:12])
    p = b[16:16 + 9 * n].reshape(n, 3, 3).astype(np.int32)
    p = p[..., 0] | p[..., 1] << 8 | p[..., 2] << 16
    p = np.where(p >= 1 << 23, p - (1 << 24), p) / (1 << int(b[13]))
    o = 16 + 9 * n
    alpha = b[o:o + n] / 255
    size = np.exp(b[o + 4 * n:o + 7 * n].reshape(n, 3) / 16 - 10)
    q = b[o + 7 * n:o + 10 * n].reshape(n, 3) / 127.5 - 1 if version == 2 else None
    return p, alpha, size, q


def normals(size, q):
    """Direction each flat splat faces: its thinnest axis."""
    w = np.sqrt(np.maximum(0, 1 - (q ** 2).sum(1)))
    x, y, z = q.T
    cols = np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], 1),
                     np.stack([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], 1),
                     np.stack([2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)], 1)], 1)
    return cols[np.arange(len(q)), size.argmin(1)]


def poses(record, cache):
    f = cache / (record["uuid"] + ".json")
    if not f.exists():
        url = next(a["url"] for a in record["artifacts"] if a["type"] == "sfm_poses")
        b = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60).read()
        f.write_bytes(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)
    j = json.loads(f.read_text(encoding="utf8"))
    return np.array(j["c2w"], float)[:, :3], j["width"] / j["fx"] / 2, j["height"] / j["fy"] / 2


def luma(job):
    place, record, info, path_az, walls, cache = job
    c2w, tan_x, tan_y = poses(record, Path(cache))
    p, alpha, size, q = read_spz(ROOT / "public" / place["assets"][0]["url"])
    up = FLIP @ matrix(info.get("upright", [0, 0, 0, 1]))
    # Phones are held level more often than not, so their sideways axes lie flat: this finds "up".
    side = c2w[:, :, 0] @ up.T
    val, vec = np.linalg.eigh(side.T @ side / len(side))
    level = vec[:, 0] * np.sign(-(c2w[:, :, 1] @ up.T).mean(0) @ vec[:, 0])  # which end is up: the phone's own top
    tilt = math.degrees(math.acos(np.clip(level[1], -1, 1)))
    fixed = (6 < tilt < 60 or tilt > 120) and val[0] < .025 and val[1] > .08
    if fixed:
        axis = np.cross(level, [0, 1, 0]); axis /= np.linalg.norm(axis); h = math.radians(tilt) / 2
        up = matrix([*(axis * math.sin(h)), math.cos(h)]) @ up
    keep = (alpha > .35) & (size.max(1) < .5)
    pts = p[keep] @ up.T
    cam, look = c2w[:, :, 3] @ up.T, c2w[:, :, 2] @ up.T
    # Ground: low points around the phone's path.
    mid = np.median(cam, 0)
    flat = np.hypot(*(pts[:, [0, 2]] - mid[[0, 2]]).T)
    reach = max(1.0, np.percentile(np.hypot(*(cam[:, [0, 2]] - mid[[0, 2]]).T), 80))
    around = pts[(flat < reach + 1) & (pts[:, 1] < np.percentile(cam[:, 1], 60))]
    ground = np.percentile(around[:, 1], 6) if len(around) > 500 else -info["ground"]
    tall = np.median(cam[:, 1]) - ground
    scale = float(np.clip(PHONE / max(tall, .1), .8, 2.8))
    # Best recorded view: it sees most of the scan, level, and from not too close.
    some = pts[np.random.default_rng(1).choice(len(pts), min(len(pts), 40000), replace=False)]
    best, view = -1, None
    for i in range(0, len(cam), max(1, len(cam) // 60)):
        r = up @ c2w[i, :, :3]
        d = (some - cam[i]) @ r
        ok = (d[:, 2] > .4) & (np.abs(d[:, 0]) < tan_x * d[:, 2]) & (np.abs(d[:, 1]) < tan_y * d[:, 2])
        if ok.sum() < 50: continue
        depth = float(np.median(d[ok, 2]))
        level = math.exp(-(math.asin(np.clip(look[i, 1], -1, 1)) / .45) ** 2)
        score = ok.mean() * level * min(1, depth * scale / 3)
        if score > best: best, view = score, (i, depth)
    i, depth = view
    # What the phone was circling: the point its lines of sight pass closest to. Look at that.
    P = np.eye(3) - look[:, :, None] * look[:, None]
    target = np.linalg.lstsq(P.sum(0), (P @ cam[:, :, None]).sum(0)[:, 0], rcond=None)[0]
    miss = np.median(np.linalg.norm((P @ (target - cam)[:, :, None])[:, :, 0], axis=1) / np.linalg.norm(target - cam, axis=1))
    to = target - cam[i]; away = np.linalg.norm(to); d = to @ (up @ c2w[i, :, :3])
    circled = miss < .3 and d[2] > .5 and abs(d[0]) < tan_x * d[2] and abs(d[1]) < tan_y * d[2] and away < 3 * depth
    f = to / away if circled else look[i]
    if circled: depth = away
    yaw = path_az - math.atan2(-f[0], -f[2])
    # Turn to the walls of the map, never more than 45 degrees.
    snapped = 0.0
    n = normals(size[keep], q[keep]) @ up.T
    s = np.sort(size[keep], 1)
    wall = (np.abs(n[:, 1]) < .25) & (s[:, 0] < s[:, 1] * .35) & (pts[:, 1] > ground + .4 / scale)
    weight = np.minimum(s[wall, 1] * s[wall, 2], .01) * alpha[keep][wall]
    a = np.arctan2(n[wall, 0], n[wall, 2])
    own = (weight * np.exp(4j * a)).sum() / max(weight.sum(), 1e-9)
    if abs(own) > .18 and walls and walls[0] > .3:
        turn = (walls[1] - (np.angle(own) / 4 + yaw)) % (math.pi / 2)
        snapped = turn - math.pi / 2 if turn > math.pi / 4 else turn
        yaw += snapped
    R = rot_y(yaw)
    offset = -scale * (R @ np.array([mid[0], ground, mid[2]]))
    dist = float(np.clip(depth * scale, 2.2, 14))
    eye = scale * (R @ cam[i]) + offset
    face = R @ f
    pitch = float(np.clip(math.asin(np.clip(-face[1], -1, 1)), -.1, .5))
    az = math.atan2(-face[0], -face[2])
    focus = eye - dist * np.array([math.sin(az) * math.cos(pitch), math.sin(pitch), math.cos(az) * math.cos(pitch)])
    return place["id"], {
        "transform": {"rotation": quaternion(R @ up), "scale": round(scale, 4), "offset": [round(float(v), 3) for v in offset]},
        "transformCertain": False,
        "view": {"azimuth": round(az, 4), "pitch": round(pitch, 3), "distance": round(dist, 2), "focus": [round(float(v), 2) for v in focus]},
    }, f"{place['name'][:26]:26} phone {tall:5.2f} units up, scale {scale:4.2f}, walls {abs(own):.2f}/{walls[0] if walls else 0:.2f}, turned {math.degrees(snapped):+4.0f}, tilt {tilt:4.1f} ({val[0]:.3f} {val[1]:.2f}){' levelled' if fixed else ''}{', circled' if circled else ''}"


# How clear a match has to be. Laid on the maps of other places no scan gets this far; see --test.
LEAD, AGREE, LOOSE = .34, .65, 1.5   # against the next best answer; share of the halves; metres between halves and whole
MAP = 1.0                         # metres: how well OpenStreetMap itself is drawn
# Looked at closely: GPS is already right to about this many metres, whatever the match says. At the fort 0057 the match
# is nearly clear, keeps to its answer, and is 4 m wrong. So look at out/evidence before trusting a new place.
GPS_FITS = {"drone-0057": 1.0}
# Found on the map, but the turn did not hold when the scan was pushed and matched again: a turn set by hand.
TURNS = {"drone-0038": {"turn": -1.0, "within": 2.0}, "drone-0062": {"turn": 0, "within": 2.0}}


def lineup(pid, prep, old=False):
    """Folder with the scan's points and gauge.txt: the best line-up, one placed by gimbal_gauge.py, or an earlier run."""
    d = prep / pid
    if old: return prep.parent / "places" / pid / "ds/sparse/0"
    if (ROOT / "out" / pid / "sparse/0/gauge.txt").exists(): return ROOT / "out" / pid / "sparse/0"
    f = d / "lineup.json"
    return d / "align" / json.loads(f.read_text(encoding="utf8")).get("best", "-") / "joined" if f.exists() else d / "-"


def solid_points(folder):
    """(east, north, up), colour of points seen by three or more frames; and longitude, latitude of the origin."""
    b, o = (folder / "points3D.bin").read_bytes(), 8
    n = struct.unpack_from("<Q", b)[0]; p, c, keep = np.empty((n, 3)), np.empty((n, 3), np.uint8), np.zeros(n, bool)
    for i in range(n):
        _, x, y, z, r, g, l, e, t = struct.unpack_from("<Q3d3BdQ", b, o); p[i], c[i], keep[i] = (x, y, z), (r, g, l), t >= 3 and e < 1.5
        o += 51 + 8 * t
    g = rescue.gauge(str(folder))
    return p[keep], c[keep], (float(g["origin_lon"]), float(g["origin_lat"]))


def rise(lean):
    """Small turn that lifts the east and the north side by these degrees. Axes east, north, up."""
    a, b = np.radians(lean); w = np.array([b, -a, 0]); t = np.linalg.norm(w)
    if t < 1e-9: return np.eye(3)
    x, y, z = w / t; k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + math.sin(t) * k + (1 - math.cos(t)) * k @ k


def clockwise(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), math.sin(a), 0], [-math.sin(a), math.cos(a), 0], [0, 0, 1]])


def drone(job):
    """Fit one drone scan to the map. Returns (id, entry for anchors.json, a line to print, two small pictures)."""
    pid, folder, clips, shapes, trial = job
    folder = Path(folder); p, colour, origin = solid_points(folder)
    path = np.array([c[2] for c in cameras(folder)]); near = np.hypot(*(p[:, :2] - np.median(path[:, :2], 0)).T) < 260
    p, colour = p[near], colour[near]
    if trial: about = np.median(p, 0); p = (p - about) @ clockwise(trial[0]).T + about + [*trial[1:], 0]
    ground = match_map.Ground(p, origin); land, lean_, say = ground.against_land(), (0.0, 0.0), ""
    # Level: the gimbal knows it to a degree. A larger error is only put right when the real slope says the same.
    e, n, even = lean(cameras(folder), clips); size = math.hypot(e, n)
    if land and size > 1.2 and (e * land[2] + n * land[3]) > .8 * size * math.hypot(*land[2:]) and math.hypot(*land[2:]) > .4 * size:
        lean_ = (e, n) if even > .2 else ((e + land[2]) / 2, (n + land[3]) / 2)
        about = np.array([*ground.mid, np.median(p[:, 2])]); p = (p - about) @ rise(lean_).T + about
        ground = match_map.Ground(p, origin); land = ground.against_land(); say = f", levelled by {math.hypot(*lean_):.1f} deg"
    at, look, tile, _, _ = match_map.picture(p, colour, ground)
    r = match_map.match(at, look, tile, shapes, origin, ground.mid)
    long = math.hypot(*r["shift"])
    clear = pid not in GPS_FITS and r["lead"] >= LEAD and r["agree"] >= AGREE and r["loose"] < LOOSE and not r["edge"] and long < 12.5 and abs(r["turn"]) < 3
    mx, my = metres(origin[1])
    used = [k for k, s in zip(match_map.CLASSES, r["share"]) if match_map.CLASSES.index(k) in match_map.TRUST and s > .01]
    high = float(match_map.terrain(np.array([origin[0] + ground.mid[0] / mx]), np.array([origin[1] + ground.mid[1] / my]))[0])
    out = {"by": "map" if clear else "gps", "about": [round(origin[0] + ground.mid[0] / mx, 7), round(origin[1] + ground.mid[1] / my, 7)],
           "turn": round(r["turn"], 2) if clear else 0, "shift": [round(v, 2) for v in r["shift"]] if clear else [0, 0],
           "lean": [round(v, 2) for v in lean_], "within": round(math.hypot(r["loose"], MAP), 1) if clear else None,
           "height": round(high, 1) if math.isfinite(high) else None,
           "land": round(land[0], 2) if land else None, "landSpread": round(land[1], 1) if land else None,
           "why": {"lead": round(r["lead"], 2), "agree": round(r["agree"], 2), "loose": round(r["loose"], 2), "best": [round(v, 2) for v in (r["turn"], *r["shift"])], "from": used}}
    if clear and trial is None: out.update(TURNS.get(pid, {}))
    note = (f"{pid}: {'moved' if clear else 'left on GPS; best guess was'} {r['shift'][0]:+.1f} m east {r['shift'][1]:+.1f} m north, turned {out['turn'] if clear else r['turn']:+.1f} deg, "
            f"lead {r['lead']:.2f}, halves agree {r['agree']:.0%}, by {', '.join(used) or 'nothing'}{say}; land minus scan {'unknown' if land is None else f'{land[0]:.1f} m, varying {land[1]:.1f} m'}")
    seen = None if trial else [evidence(p, colour, origin, ground.mid, shapes, *v) for v in ((0, (0, 0)), (out["turn"], out["shift"]))]
    return pid, out, note, seen


LINES = {"building": (255, 70, 220), "highway": (255, 225, 0), "natural": (0, 215, 255), "waterway": (0, 150, 255), "barrier": (0, 240, 120), "railway": (255, 150, 60)}


def evidence(p, colour, origin, mid, shapes, turn, shift, half=85, size=760):
    """The scan's points from above with the map drawn over them."""
    from PIL import Image, ImageDraw
    c = half * 2 / size; q = (p[:, :2] - mid) @ clockwise(turn)[:2, :2].T + shift
    i = np.floor((q + half) / c).astype(int); ok = ((i > 0) & (i < size - 1)).all(1); i, z, tone = i[ok], p[ok, 2], colour[ok]
    order = np.argsort(z); im = np.full((size, size, 3), 22, np.uint8); tone = np.clip(tone[order] * 1.35, 0, 255).astype(np.uint8)
    for dx in (0, 1):
        for dy in (0, 1): im[size - 1 - i[order, 1] - dy, i[order, 0] + dx] = tone
    im = Image.fromarray(im); d = ImageDraw.Draw(im); m = metres(origin[1])
    for kind, t, area, _, pts in sorted(shapes, key=lambda s: s[0] == "building"):
        if kind not in LINES or t.get("tunnel", "no") != "no": continue
        w = (pts - origin) * m - mid
        d.line([((a + half) / c, size - 1 - (b + half) / c) for a, b in w], fill=LINES[kind], width=2)
    return np.array(im)


def sheet(seen, names, entries, file, wide=4, side=330):
    """All places on one page: on GPS alone on the left, as used on the right."""
    from PIL import Image, ImageDraw, ImageFont
    try: font, big = (ImageFont.truetype("segoeui.ttf", n) for n in (15, 26))
    except OSError: font = big = ImageFont.load_default()
    ids = sorted(seen, key=lambda i: (entries[i]["by"] != "map", i)); w, h = side * 2 + 14, side + 50
    page = Image.new("RGB", (wide * w + 10, 60 + -(-len(ids) // wide) * h), (12, 12, 14)); d = ImageDraw.Draw(page)
    d.text((12, 12), "Drone scans from above, 170 m across. Left: GPS alone. Right: as used. Pink buildings, yellow roads and paths, blue coast and water, green walls.", font=big, fill=(235, 235, 235))
    for k, i in enumerate(ids):
        x, y, e = 10 + k % wide * w, 60 + k // wide * h, entries[i]
        for j in (0, 1): page.paste(Image.fromarray(seen[i][j]).resize((side, side), Image.LANCZOS), (x + j * (side + 2), y + 42))
        moved = f"moved {e['shift'][0]:+.1f} m E, {e['shift'][1]:+.1f} m N, {e['turn']:+.1f} deg, good to {e['within']} m" if e["by"] == "map" else f"no clear match, left on GPS, good to about {e['within']} m"
        d.text((x, y), f"{i[6:]} {names.get(i, '')}", font=font, fill=(255, 255, 255))
        d.text((x, y + 19), moved, font=font, fill=(130, 230, 150) if e["by"] == "map" else (240, 180, 90))
    file.parent.mkdir(parents=True, exist_ok=True); page.save(file, quality=88)


def drones(a, work, names):
    """Fit all lined-up drone places. Needs no training: only the line-up's points."""
    prep = work / "prep"; maps = pickle.load(open(scan_map.file(), "rb"))
    todo = [d.name for d in sorted(prep.glob("drone-*")) if (lineup(d.name, prep, a.old) / "gauge.txt").exists() and d.name in maps and (not a.only or d.name == a.only)]
    clips = {i: {c[-6:-2]: c for c in json.loads((prep / i / "frames.json").read_text())["clips"]} for i in todo}
    job = lambda i, shapes=None, trial=None: (i, str(lineup(i, prep, a.old)), clips[i], shapes or maps[i], trial)
    with ProcessPoolExecutor(a.jobs) as pool:
        if a.test: return test(pool, job, todo, maps, prep, a)
        done = {}
        for pid, out, note, seen in pool.map(drone, map(job, todo)): done[pid] = (out, seen); print(note, flush=True)
    return done


def test(pool, job, ids, maps, prep, a):
    """Is a match to be trusted? Lay every scan on maps of other places, and push it away from its answer by known amounts."""
    rng = np.random.default_rng(7); base = {r[0]: r[1] for r in pool.map(drone, [job(i, None, (0, 0, 0)) for i in ids])}
    origin = {i: np.array([float(rescue.gauge(str(lineup(i, prep, a.old)))[k]) for k in ("origin_lon", "origin_lat")]) for i in ids}
    wrong, moved = [], []
    for i in ids:
        for o in rng.choice([o for o in ids if o != i], min(3, len(ids) - 1), replace=False):
            to = origin[i] - origin[o]; wrong.append(job(i, [(k, t, r, [h + to for h in hs], p + to) for k, t, r, hs, p in maps[o]], (0, 0, 0)))
        for _ in range(2):
            t, d = rng.uniform(0, 2 * math.pi), rng.uniform(3, 7); moved.append(job(i, None, (rng.uniform(-2.5, 2.5), d * math.cos(t), d * math.sin(t))))
    false = [r for r in pool.map(drone, wrong) if r[1]["by"] == "map"]
    print(f"other places' maps: {len(false)} of {len(wrong)} wrongly accepted", *[r[2] for r in false], sep="\n  ")
    rows, lost, late = [], 0, 0
    for j, (pid, out, _, _) in zip(moved, pool.map(drone, moved)):
        if base[pid]["by"] != "map": late += out["by"] == "map"; continue
        if out["by"] != "map": lost += 1; continue
        # The push and its correction together must give the first answer again, in the middle of the scan and 100 m from it.
        gap = [math.dist((clockwise(out["turn"]) @ clockwise(j[4][0]) @ v)[:2] + j[4][1:] + out["shift"],
                         (clockwise(base[pid]["turn"]) @ v)[:2] + base[pid]["shift"]) for v in (np.zeros(3), np.array([100, 0, 0.]))]
        rows.append((pid, *gap, out["turn"] + j[4][0] - base[pid]["turn"]))
    g = np.array([r[1:] for r in rows])
    print(f"pushed 3 to 7 m and up to 2.5 degrees: {len(rows)} found again, {lost} no longer clear; {late} accepted that were not before\n"
          f"  off by {np.median(g[:, 0]):.2f} m in the middle (median), {np.percentile(g[:, 0], 90):.2f} (90%), {g[:, 0].max():.2f} (worst); "
          f"100 m out {np.median(g[:, 1]):.2f}, {np.percentile(g[:, 1], 90):.2f}, {g[:, 1].max():.2f}; turn {np.median(abs(g[:, 2])):.2f}, {abs(g[:, 2]).max():.2f} deg")


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--footage", default=os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
    a.add_argument("what", nargs="?", choices=["all", "drones", "luma"], default="all")
    a.add_argument("--only"); a.add_argument("--jobs", type=int, default=4)
    a.add_argument("--test", action="store_true"); a.add_argument("--old", action="store_true", help="the earlier line-ups in _work/places, kept apart under \"earlier\"")
    a = a.parse_args()
    work = Path(a.footage) / "_work"
    cache = work / "cache/luma_poses"; cache.mkdir(parents=True, exist_ok=True)
    J = json.loads((DATA / "journey.json").read_text(encoding="utf8"))
    T = json.loads((DATA / "terrain.json").read_text(encoding="utf8"))
    file = ROOT / "pipeline/anchors.json"
    out = {"places": {}, "drones": {}, **(json.loads(file.read_text(encoding="utf8")) if file.exists() else {})}
    save = lambda: file.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf8")
    if a.what != "luma" and not (a.only or "drone").startswith("luma"):
        names = {p["id"]: p["name"] for p in J["places"]}; done = drones(a, work, names)
        if a.test: return
        key = "earlier" if a.old else "drones"
        fresh = {i: v[0] for i, v in done.items()}; every = {**out.get(key, {}), **fresh}
        # What GPS alone is worth here: two in three of the clear matches had to move less than this.
        far = [math.hypot(*v["shift"]) for v in [*every.values(), *(out["drones"].values() if a.old else ())] if v["by"] == "map"]
        for i, v in every.items():
            if v["by"] == "gps": v["within"] = GPS_FITS.get(i) or (round(float(np.percentile(far, 68)), 1) if len(far) > 5 else 5.0)
        out[key] = every if a.only else {i: v for i, v in every.items() if i in fresh}
        if a.old: return save()
        from PIL import Image
        for i, (_, seen) in done.items():
            (ROOT / "out/evidence").mkdir(parents=True, exist_ok=True); Image.fromarray(np.hstack(seen)).save(ROOT / f"out/evidence/{i}.jpg", quality=88)
        if not a.only: sheet({i: v[1] for i, v in done.items()}, names, every, ROOT / "out/evidence/all.jpg")
        save(); print(f"{sum(v['by'] == 'map' for v in every.values())} of {len(every)} drone scans fitted to the map")
    if a.what == "drones" or (a.only or "luma").startswith("drone"): return
    info = json.loads((DATA / "splat-info.json").read_text(encoding="utf8"))
    xz = lambda c: np.array([(c[0] - T["origin"][0]) * T["mPerLon"], -(c[1] - T["origin"][1]) * T["mPerLat"]])
    shapes = [s[1] for f in ("galicia", "portugal") for s in pickle.load(open(work / f"osm/{f}.pickle", "rb")) if s[0] == "building"]
    corner = np.array([s[0] for s in shapes])
    near = lambda c, r: [shapes[i] for i in np.flatnonzero(np.hypot(*(corner - c).T) < r)]
    raw = json.loads((ROOT / "public/rawRequest.json").read_text(encoding="utf8"))
    raw = raw["response"] if isinstance(raw, dict) else raw
    by = {(called(x["title"]), x["date"]): x for x in raw}
    lines = {s["id"]: np.array([xz(c) for c in s["coordinates"]]) for s in J["stages"]}

    def heading(place, c):
        l = lines[place["stage"]]; i = int(np.hypot(*(l - c).T).argmin())
        lo = hi = i
        while lo > 0 and np.hypot(*(l[lo] - l[i])) < 40: lo -= 1
        while hi < len(l) - 1 and np.hypot(*(l[hi] - l[i])) < 40: hi += 1
        d = l[hi] - l[lo]
        return math.atan2(-d[0], -d[1])

    def streets(c):
        total, vec = 0, 0
        for g in near(c, 80):
            g = np.array(g); e = np.diff(g, axis=0); length = np.hypot(*e.T)
            far = np.hypot(*(g[:-1] + e / 2 - c).T)
            w = length * np.exp(-(far / 30) ** 2)
            total += w.sum(); vec += (w * np.exp(4j * np.arctan2(e[:, 0], e[:, 1]))).sum()
        return (float(abs(vec) / total), float(np.angle(vec) / 4)) if total > 15 else None

    jobs = []
    for p in J["places"]:
        if p["id"].startswith("luma") and (not a.only or a.only == p["id"]):
            c = xz(p["position"])
            jobs.append((luma, (p, by[p["id"], p["date"]], info[p["assets"][0]["url"]], heading(p, c), streets(c), str(cache))))
    if not a.only: out["places"] = {}
    with ProcessPoolExecutor(a.jobs) as pool:
        futures = [(j[1][0]["name"], pool.submit(*j)) for j in jobs]
        for name, f in futures:
            try: pid, anchor, note = f.result()
            except Exception as e: print(f"{name}: FAILED {type(e).__name__} {e}"); continue
            print(note); out["places"][pid] = anchor
    save()


if __name__ == "__main__":
    main()
