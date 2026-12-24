"""Fix every scan to the map. Writes pipeline/anchors.json, which build_journey.py applies.

  python pipeline/anchor_scans.py [--only <place-id>]      (Python from _work/tools/osmvenv)

Drone scenes already have GPS position, size and heading; they are slid and turned a little until
their roofs sit on the mapped building outlines. Luma scans have only a GPS point, so the rest is
an estimate from the recorded phone path: the phone stood at the GPS point about 1.5 m above the
ground, and the best view it recorded faces the way the walk was going. Where the scan and the map
both show clear walls, that heading is turned to the nearest match. Estimates carry
"transformCertain": false. Phone paths are cached in <footage>/_work/cache/luma_poses.
"""
import argparse, glob, gzip, json, math, os, pickle, re, struct, urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np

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


def drone(job):
    from shapely.geometry import Polygon
    from PIL import Image, ImageDraw
    r, x, z, shapes, splat = job
    p, alpha, size, _ = read_spz(splat)
    R, off = matrix(r["transform"]["rotation"]), np.array(r["transform"]["offset"])
    w = p[(alpha > .4) & (size.max(1) < 1.5)] @ R.T + off
    H, C = 90, .5
    N = int(2 * H / C)
    w = w[(np.abs(w[:, 0]) < H + 20) & (np.abs(w[:, 2]) < H + 20)]
    def raster(q):
        i = ((q + H) / C).astype(int)
        ok = (i >= 0).all(1) & (i < N).all(1)
        return np.bincount(i[ok, 1] * N + i[ok, 0], minlength=N * N).reshape(N, N)
    from scipy import ndimage
    low = np.full((N // 8 + 1, N // 8 + 1), np.nan)
    ij = np.clip(((w[:, [0, 2]] + H) / (8 * C)).astype(int), 0, N // 8)
    order = np.argsort(ij[:, 1] * 10000 + ij[:, 0])
    for key, grp in zip(*(lambda k: (np.unique(k), np.split(w[order, 1], np.flatnonzero(np.diff(k)) + 1)))((ij[:, 1] * 10000 + ij[:, 0])[order])):
        low[key // 10000, key % 10000] = np.percentile(grp, 5)
    low = ndimage.generic_filter(np.where(np.isnan(low), np.nanmedian(low), low), lambda v: np.percentile(v, 20), 7)
    high = w[w[:, 1] > low[ij[:, 1], ij[:, 0]] + 3.5][:, [0, 2]]
    seen = ndimage.binary_closing(raster(w[:, [0, 2]]) > 0, iterations=3)
    im = Image.new("L", (N, N)); d = ImageDraw.Draw(im)
    count = 0
    for g in shapes:
        q = [((a - x + H) / C, (b - z + H) / C) for a, b in g]
        if any(0 <= u < N and 0 <= v < N for u, v in q): d.polygon(q, fill=255); count += 1
    base = np.array(im) > 0
    osm = np.where(base, 1.0, -1.0)
    best = {}
    for deg in np.arange(-4, 4.1, .5):
        t = math.radians(deg); rot = np.array([[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]])
        roof = ndimage.binary_closing(raster(high @ rot.T) > 1, iterations=1)
        mask = np.where(seen, np.where(roof, 1.0, -1.0), 0)
        cc = np.fft.ifft2(np.fft.fft2(osm) * np.conj(np.fft.fft2(mask))).real / max(1, seen.sum())
        cc = np.fft.fftshift(cc)[N // 2 - 24:N // 2 + 25, N // 2 - 24:N // 2 + 25]
        j, i = np.unravel_index(cc.argmax(), cc.shape)
        best[deg] = (float(cc[j, i]), (i - 24) * C, (j - 24) * C, float(cc[24, 24]))
    deg, (score, dx, dz, before) = max(best.items(), key=lambda b: b[1][0])
    edge = max(abs(dx), abs(dz)) >= 11.5 or abs(deg) >= 4
    ok = count >= 5 and score > .35 and score - best[0.0][3] > .01 and not edge
    note = f"{r['id']}: {count} buildings, match {best[0.0][3]:.2f} -> {score:.2f}, shift {dx:+.1f} m east {-dz:+.1f} m north, turn {deg:+.1f} deg, {'applied' if ok else 'left on GPS'}"
    if not ok: return r["id"], None, note
    Y = rot_y(math.radians(deg))
    return r["id"], {"transform": {"rotation": quaternion(Y @ R), "scale": 1, "offset": [round(float(v), 2) for v in Y @ off + [dx, 0, dz]]}}, note


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--footage", default=os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
    a.add_argument("--only")
    a = a.parse_args()
    work = Path(a.footage) / "_work"
    cache = work / "cache/luma_poses"; cache.mkdir(parents=True, exist_ok=True)
    J = json.loads((DATA / "journey.json").read_text(encoding="utf8"))
    T = json.loads((DATA / "terrain.json").read_text(encoding="utf8"))
    info = json.loads((DATA / "splat-info.json").read_text(encoding="utf8"))
    xz = lambda c: np.array([(c[0] - T["origin"][0]) * T["mPerLon"], -(c[1] - T["origin"][1]) * T["mPerLat"]])
    shapes = [s[1] for f in ("galicia", "portugal") for s in pickle.load(open(work / f"osm/{f}.pickle", "rb")) if s[0] == "building"]
    corner = np.array([s[0] for s in shapes])
    near = lambda c, r: [shapes[i] for i in np.flatnonzero(np.hypot(*(corner - c).T) < r)]
    raw = json.loads((ROOT / "public/rawRequest.json").read_text(encoding="utf8"))
    raw = raw["response"] if isinstance(raw, dict) else raw
    by = {(x["title"].strip(), x["date"]): x for x in raw}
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
            jobs.append((luma, (p, by[p["name"], p["date"]], info[p["assets"][0]["url"]], heading(p, c), streets(c), str(cache))))
    for f in glob.glob(str(work / "places/*/result.json")):
        r = json.load(open(f))
        if not a.only or a.only == r["id"]:
            c = xz(r["position"])
            jobs.append((drone, (r, c[0], c[1], near(c, 200), str(work / r["asset"]["url"]))))
    file = ROOT / "pipeline/anchors.json"
    out = json.loads(file.read_text(encoding="utf8")) if a.only and file.exists() else {"places": {}}
    with ProcessPoolExecutor(6) as pool:
        futures = [(j[1][0].get("name", j[1][0]["id"]), pool.submit(*j)) for j in jobs]
        for name, f in futures:
            try: pid, anchor, note = f.result()
            except Exception as e: print(f"{name}: FAILED {type(e).__name__} {e}"); continue
            print(note)
            if anchor: out["places"][pid] = anchor
            else: out["places"].pop(pid, None)
    file.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
