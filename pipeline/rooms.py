"""The rooms that indoor scans were made in: outline, floor, ceiling, and the soft colours of the walls that are drawn behind the points.

    python pipeline/rooms.py                    colours of every room in rooms.json, and how much of its walls was filmed
    python pipeline/rooms.py --only luma-carts  of these only
    python pipeline/rooms.py --fit luma-carts   a first box for a scan that has none yet, for rooms.json. Look at it before it is kept

rooms.json is kept by hand, places[].room of journey.json without `colours` (see docs/journey-format.md): build_journey.py --rooms puts it into
the journey. `left_out` in it: scans that look better without a room, and why. The colours are small pictures in site/public/data/shells, one square for each
wall in the order of the outline, then the floor, then the ceiling. They are blurred on purpose: a drawn wall stands where nothing was filmed, and must
not look as if it had been. Needs numpy and Pillow, and the originals (as compress.py). A scan is only ever read.
"""
import argparse, gzip, json, math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FITS = os.environ.get("CAMINO_FITS") or os.path.dirname(os.path.abspath(__file__))
KEPT = os.path.join(FITS, "rooms.json")
SHELLS = os.path.join(os.path.dirname(FITS), "site", "public", "data", "shells")  # beside the rooms.json that is read
WALL, CELLS, SOFT, PLAIN = 0.6, 32, 4, 0.4  # as WALL in site/src/world/room.ts; squares along a side; how far each of them is blurred; and brought to the mean of its wall
KEYS = ("outline", "turn", "floor", "top", "cut", "blur", "wall", "clear", "away", "colours", "over", "low", "heart")


def kept(path=None):
    """{id of a place: its room}, checked."""
    path = path or KEPT
    if not os.path.exists(path): return {}
    with open(path, encoding="utf8") as f: out = json.load(f)["rooms"]
    for i, r in out.items():
        if wrong := faults(r): raise ValueError(f"rooms.json, {i}: {wrong}")
    return out


def area(o): return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(o, o[1:] + o[:1])) / 2


def faults(r):
    """What is wrong with a room, or nothing."""
    if more := set(r) - set(KEYS): return f"unknown: {', '.join(sorted(more))}"
    o = r.get("outline") or []
    if not 3 <= len(o) <= 8 or any(len(q) != 2 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in q) for q in o): return "outline needs 3 to 8 corners"
    if abs(area(o)) < 1: return "outline has no room in it"
    for k in ("turn", "floor", "top", "blur"):
        if not isinstance(r.get(k), (int, float)): return f"{k} is missing"
    if "heart" in r and not (len(h := r["heart"]) == 4 and h[0] < h[2] and h[1] < h[3]): return "heart needs its west, north, east and south end"
    if not r["top"] > r["floor"] + 1: return "top is not above floor"
    if not r["blur"] > 0.05 or not 0.1 <= r.get("wall", WALL) <= 3: return "blur or wall makes no sense"


def lay(data, path=None, shells=None):
    """Puts the rooms into a journey, places[].room, and takes old ones out. Changes data."""
    rooms = kept(path); shells = shells or SHELLS
    for p in data["places"]:
        p.pop("room", None); r = rooms.get(p["id"])
        if not r or (p.get("scene") or {}).get("setting") != "indoor" or not p.get("transform"): continue
        colours = f'shells/{p["id"]}.webp'
        if not os.path.exists(os.path.join(shells, p["id"] + ".webp")): raise SystemExit(f'{p["id"]} has a room without colours: python pipeline/rooms.py --only {p["id"]}')
        above = f'shells/{p["id"]}-above.webp'
        p["room"] = {**r, "colours": colours, **({"above": above} if os.path.exists(os.path.join(shells, p["id"] + "-above.webp")) else {})}
    return data


# ---- the points of a scan

def points(path, t):
    """Place in metres east, up and south, how solid, colour and sizes of every point. path: .spz, t: places[].transform."""
    import numpy as np
    with gzip.open(path) as f: b = f.read()
    n, frac, a = int.from_bytes(b[8:12], "little"), b[13], np.frombuffer(b, np.uint8)
    q = a[16:16 + 9 * n].reshape(n, 3, 3).astype(np.int32); v = q[..., 0] | q[..., 1] << 8 | q[..., 2] << 16
    v = np.where(v >= 1 << 23, v - (1 << 24), v) / (1 << frac); o = 16 + 9 * n
    solid = a[o:o + n] / 255; o += n
    colour = .5 + .28209479 * (a[o:o + 3 * n].reshape(n, 3) / 255 - .5) / .15; o += 3 * n
    size = np.exp(a[o:o + 3 * n].reshape(n, 3) / 16 - 10) * t.get("scale", 1)
    x, y, z, w = np.array(t["rotation"]) / np.linalg.norm(t["rotation"])
    m = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    return v @ m.T * t.get("scale", 1) + t.get("offset", [0, 0, 0]), solid, colour.clip(0, 1), size


def along(v, turn):
    """As along() in room.ts."""
    import numpy as np
    c, s = math.cos(turn), math.sin(turn)
    return np.stack([v[:, 0] * c + v[:, 2] * s, v[:, 1], v[:, 2] * c - v[:, 0] * s], 1)


def fit(v, solid, size, focus):
    """A box round the walls: the turn at which most points lie in straight lines, and where the outermost of those lines are. Rough."""
    import numpy as np
    big = size.max(1); away = np.hypot(v[:, 0] - focus[0], v[:, 2] - focus[2]); some = (solid > .35) & (big < .2)
    reach = float(np.percentile(away[some], 85)) * 1.2; near = some & (away < reach)
    h, e = np.histogram(v[near][:, 1], np.arange(-3, 20, .1)); floor = round(float(e[np.argmax(np.where(e[:-1] < focus[1], h, 0))]), 2)
    high = e[:-1] > floor + 1.8; top = round(float(e[np.argmax(np.where(high, h, 0))]) + .1, 2)
    walls = near & (v[:, 1] > floor + .3 * (top - floor)) & (v[:, 1] < floor + .9 * (top - floor)); step = .1; edges = np.arange(-reach * 1.5, reach * 1.5, step)
    score = lambda a: sum((np.histogram(along(v[walls], a)[:, k], edges)[0].astype(float) ** 2).sum() for k in (0, 2))
    turn = max((math.radians(d) for d in range(90)), key=score); u = along(v[walls], turn); ends = []
    for k in (0, 2):
        h, _ = np.histogram(u[:, k], edges); firm = np.flatnonzero(h > .15 * h.max()); ends.append((round(float(edges[firm[0]]), 2), round(float(edges[firm[-1]] + step), 2)))
    (x0, x1), (z0, z1) = ends
    return {"outline": [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], "turn": round(turn, 4), "floor": floor, "top": top, "blur": 1.5}


def fill(c, w):
    """Colours for cells without any, from those around: from ever larger squares."""
    import numpy as np; from PIL import Image
    if min(w.shape) <= 1 or w.min() > .5: return np.where(w[..., None] > 0, c / np.maximum(w, 1e-6)[..., None], 0)
    half = tuple((s + 1) // 2 for s in w.shape); C, W = np.zeros(half + (3,)), np.zeros(half); i, j = np.indices(w.shape) // 2
    np.add.at(C, (i, j), c); np.add.at(W, (i, j), w)
    low = fill(C * np.minimum(1, 1 / np.maximum(W, 1e-6))[..., None], np.minimum(1, W))
    up = np.stack([np.asarray(Image.fromarray(low[..., k].astype("float32")).resize(w.shape[::-1], Image.BICUBIC)) for k in range(3)], -1); a = np.minimum(1, w)[..., None]
    return (c / np.maximum(w, 1e-6)[..., None] * a + up * (1 - a)).clip(0, 1)


def soften(im, by):
    import numpy as np
    k = np.exp(-.5 * (np.arange(-3 * int(by + 1), 3 * int(by + 1) + 1) / by) ** 2); k /= k.sum(); r = len(k) // 2
    for ax in (0, 1):
        pad = np.pad(im, [(r, r) if a == ax else (0, 0) for a in range(im.ndim)], "edge")
        im = np.apply_along_axis(lambda v: np.convolve(v, k, "valid"), ax, pad)
    return im


def bake(r, v, solid, colour, size):
    """The picture of its walls, floor and ceiling, and the share of each that was filmed."""
    import numpy as np
    u, o, N = along(v, r["turn"]), np.array(r["outline"], float), CELLS; n, wall, tall = len(o), r.get("wall", WALL), r["top"] - r["floor"]
    x, y, z = u.T; ok = (solid > .3) & (size.max(1) < r["blur"]); flat = np.sort(size, 1); cover = 6.28 * flat[:, 1] * flat[:, 2] * solid
    lo, hi = o.min(0), o.max(0); faces, seen = [], []
    def face(a, b, near, cell):
        m = ok & near & (a > 0) & (a < 1) & (b > 0) & (b < 1); i, j = (a[m] * N).astype(int), (b[m] * N).astype(int)
        w, c, much = np.zeros((N, N)), np.zeros((N, N, 3)), np.minimum(cover[m] / cell, 1.5); np.add.at(w, (j, i), much); np.add.at(c, (j, i), colour[m] * much[:, None])
        k = np.minimum(1, 1 / np.maximum(w, 1e-6)); faces.append(fill(c * k[..., None], np.minimum(w, 1) * (w > .15))); seen.append(w)
    for i in range(n):
        a, e = o[i], o[(i + 1) % n] - o[i]; long = np.hypot(*e); off = np.abs((x - a[0]) * e[1] - (z - a[1]) * e[0]) / long
        face(((x - a[0]) * e[0] + (z - a[1]) * e[1]) / long ** 2, (y - r["floor"]) / tall, off < max(.12 * min(hi - lo), wall), long * tall / N / N)
    for h in (r["floor"], r["top"]): face((x - lo[0]) / (hi - lo)[0], (z - lo[1]) / (hi - lo)[1], np.abs(y - h) < max(.12 * tall, .25), np.prod(hi - lo) / N / N)
    # Where next to nothing was seen: the plain colour of the walls.
    firm = [f[w > 1] for f, w in zip(faces[:n], seen)]; firm = np.concatenate(firm); plain = np.median(firm if len(firm) > 200 else np.concatenate([f.reshape(-1, 3) for f in faces]), 0)
    out = []
    for f, w in zip(faces, seen):
        sure = np.clip(1.6 * soften(np.minimum(1, w), 3), 0, 1)[..., None]; f = soften(f * sure + plain * (1 - sure), SOFT); out.append(f * (1 - PLAIN) + f.mean((0, 1)) * PLAIN)
    return (np.concatenate(out, 1).clip(0, 1) * 255).round().astype("uint8"), [round(float((w > 1).mean()), 2) for w in seen]


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--only", nargs="+", metavar="ID"); a.add_argument("--fit", nargs="+", metavar="ID"); a.add_argument("--out", default=SHELLS, help="folder of the pictures")
    a = a.parse_args(); import compress
    rooms = kept(); found, missing = compress.scans(); files = dict(found)
    with open(os.path.join(compress.DATA, "journey.json"), encoding="utf8") as f: places = {p["id"]: p for p in json.load(f)["places"]}
    for i in a.fit or a.only or rooms:
        if i not in files: sys.exit(f"no original for {i}")
        v, solid, colour, size = points(files[i], places[i]["transform"])
        if a.fit: print(json.dumps({i: fit(v, solid, size, places[i]["stand"]["focus"])})); continue
        from PIL import Image
        picture, seen = bake(rooms[i], v, solid, colour, size); os.makedirs(a.out, exist_ok=True); to = os.path.join(a.out, i + ".webp")
        Image.fromarray(picture).save(to, lossless=True, method=6); n = len(rooms[i]["outline"])
        print(f"{i}: filmed of the walls {seen[:n]}, floor {seen[n]}, ceiling {seen[n + 1]}; {os.path.getsize(to)} bytes")


if __name__ == "__main__": main()
