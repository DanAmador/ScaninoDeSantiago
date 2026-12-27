"""Joins a splat trained from a phone recording with Luma's scan of the same place: near and good from the new one, the rest from Luma's.

    python pipeline/join_phone.py luma-vakner              writes _work/join-phone/out/luma-vakner/: the joined splat, result.json, join.jpg
    python pipeline/join_phone.py luma-vakner --look       the same, and draws it again afterwards to measure seam and holes (some minutes)

A phone walks close round its subject. There its splat is much sharper than Luma's, but further out it soon turns into blurs, and the far
trees are missing. So every spot is given to one of the two, never to both: no surface is there twice. The border runs round the subject,
in each direction where the new scan gets thinner than Luma's. It is ragged on purpose, so that no line shows, and Luma's colours are
matched to the new ones as both look in drawn pictures. What does not belong there is taken out of the new part (blurs, single points,
bits of sky), and Luma fills the gaps. Luma's ball of sky stays at the end of the file, as in every scan of theirs.

It refuses if the new splat does not stand in the axes of Luma's, or if its position is not sure. Processor only. Both splats are only read.
The result has the form phone_splats.py takes: CAMINO_PHONES=<the out folder> python pipeline/phone_splats.py --take luma-vakner
"""
import argparse, gzip, json, os, re, struct, subprocess, sys, tempfile

import numpy as np
from scipy.spatial import cKDTree

from build_journey import called

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
RESULTS = os.environ.get("CAMINO_PHONES") or os.path.join(WORK, "phone-train", "results")
OUT = os.environ.get("CAMINO_JOINED") or os.path.join(WORK, "join-phone", "out")
DATA = os.environ.get("CAMINO_DATA") or os.path.join(ROOT, "site", "public", "data")
BALL, SUBJECT = 50_000, 1.19   # Luma's points of sky; how far the subject reaches in units of stand.edge, as in shown-phone.mjs
SECTORS = 24
LIGHT = np.array([.3, .59, .11])


class Refused(Exception): """It cannot be joined, in words for the owner."""


# 1. Files

def read_spz(path):
    b = np.frombuffer(gzip.open(path).read(), np.uint8); magic, version, n = struct.unpack("<III", b[:12].tobytes()); o = 16
    if magic != 0x5053474e or version not in (2, 3): raise Refused(f"{os.path.basename(path)} is not a splat file this program knows.")
    p = b[o:o + 9 * n].reshape(n, 3, 3).astype(np.int32); p = p[..., 0] | p[..., 1] << 8 | p[..., 2] << 16; p = np.where(p >= 1 << 23, p - (1 << 24), p) / (1 << int(b[13])); o += 9 * n
    alpha = b[o:o + n]; o += n; rgb = (b[o:o + 3 * n].reshape(n, 3) / 255 - .5) / .15 * .28209479 + .5; o += 3 * n; size = b[o:o + 3 * n].reshape(n, 3); o += 3 * n
    if version == 2: v = b[o:o + 3 * n].reshape(n, 3) / 127.5 - 1; q = np.c_[v, np.sqrt(np.maximum(0, 1 - (v ** 2).sum(1)))]
    else:   # the three smaller parts in 10 bits each, the number of the largest on top
        c = np.frombuffer(b[o:o + 4 * n].tobytes(), "<u4").copy(); big = (c >> 30).astype(int); q = np.zeros((n, 4))
        for k in (3, 2, 1, 0):
            u = big != k; mag = (c & 511) / 511 * np.sqrt(.5); q[u, k] = np.where(c >> 9 & 1, -mag, mag)[u]; c = np.where(u, c >> 10, c)
        q[np.arange(n), big] = np.sqrt(np.maximum(0, 1 - (q ** 2).sum(1)))
    return {"n": n, "xyz": p, "alpha": alpha, "rgb": rgb, "size": size, "q": q}   # q: x y z w. size: as in the file, exp(size / 16 - 10)


def write_spz(path, s):
    """Version 3, without the colours that change with the direction: the site does not use them."""
    n = len(s["xyz"]); p = np.clip(np.rint(s["xyz"] * 4096), -(1 << 23), (1 << 23) - 1).astype(np.int64) & 0xffffff; q = s["q"] / np.linalg.norm(s["q"], axis=1)[:, None]
    big = abs(q).argmax(1); q = q * np.where(q[np.arange(n), big] < 0, -1, 1)[:, None]; c = big.astype(np.uint32)
    for k in range(4): c = np.where(k != big, c << 10 | (q[:, k] < 0).astype(np.uint32) << 9 | np.rint(np.minimum(1, abs(q[:, k]) * np.sqrt(2)) * 511).astype(np.uint32), c).astype(np.uint32)
    parts = [np.stack([p & 255, p >> 8 & 255, p >> 16 & 255], -1).astype(np.uint8), s["alpha"], np.clip(np.rint(((s["rgb"] - .5) / .28209479 * .15 + .5) * 255), 0, 255).astype(np.uint8), s["size"], c.astype("<u4")]
    with gzip.open(path + ".part", "wb", 6) as f: f.write(struct.pack("<IIIBBBB", 0x5053474e, 3, n, 0, 12, 0, 0) + b"".join(x.tobytes() for x in parts))
    os.replace(path + ".part", path)


def spun(q):
    x, y, z, w = (np.asarray(q, float) / np.linalg.norm(q, axis=-1, keepdims=True)).T; return np.moveaxis(np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]), (0, 1), (-2, -1))


def measured(s, place):
    """Adds what is needed in the metres of the site: m (east, up, south), big (largest side), d and a (distance from the subject and direction, 0 south, 90 east)."""
    t, f = place["transform"], np.array(place["stand"]["focus"]); s["m"] = s["xyz"] @ spun(t["rotation"]).T * t["scale"] + t.get("offset", [0, 0, 0]); s["big"] = np.exp(s["size"].max(1) / 16 - 10.) * t["scale"]
    x = s["m"] - f; s["d"] = np.hypot(x[:, 0], x[:, 2]); s["a"] = np.degrees(np.arctan2(x[:, 0], x[:, 2])) % 360; r = np.linalg.norm(s["xyz"][-BALL:], axis=1)
    s["ball"] = np.zeros(s["n"], bool); s["ball"][-BALL:] = s["n"] > BALL + 1000 and np.ptp(r) < .01 * r.max(); return s


# 2. Where the border runs

def ring(table, a):
    """A table by direction, read in between."""
    n = len(table); mid = (np.arange(n) + .5) * 360 / n; return np.interp(np.asarray(a), np.r_[mid[-1] - 360, mid, mid[0] + 360], np.r_[table[-1], table, table[0]])


def border(new, luma, u, core, most):
    """How far out the new scan is used, by direction: up to where it has less than half of Luma's firm points."""
    edges = np.arange(core, most + 2 * u, u); count = lambda s: np.histogram2d(s["a"][s["firm"]], s["d"][s["firm"]], [np.linspace(0, 360, SECTORS + 1), edges])[0]
    soft = lambda h: (np.roll(h, 1, 0) + 2 * h + np.roll(h, -1, 0)) / 4; two = lambda h: h[:, :-1] + h[:, 1:]; n, l = (two(soft(count(s))) for s in (new, luma)); bad = (n < .5 * l) & (l > 30)
    r = np.where(bad.any(1), edges[bad.argmax(1)], most); r = np.clip(r, core + u, most); mean = lambda r: (np.roll(r, 1) + r + np.roll(r, -1)) / 3
    return np.clip(mean(np.minimum(r, mean(r) + u)), core + u, most)


def noise(p, cell):
    """Smooth and random between -0.5 and 0.5, the same at the same spot for both scans."""
    g = np.random.default_rng(1).random((64, 64, 64)); q = p / cell; i = np.floor(q).astype(int); t = q - i; t = t * t * (3 - 2 * t); out = 0
    for k in np.ndindex(2, 2, 2): out = out + g[tuple(((i + k) % 64).T)] * np.where(k, t, 1 - t).prod(1)
    return out - .5


def over_ground(scans, u, edge, of):
    """How high the points `of` lie over the ground under them. The ground: the lowest firm points of both scans in each patch of a step's width."""
    cell = .6 * u; p = np.concatenate([s["m"][s["firm"] & (s["h"] < edge)] for s in scans]); c = np.floor(p[:, [0, 2]] / cell).astype(int); order = np.lexsort((p[:, 1], c[:, 1], c[:, 0])); c, y = c[order], p[order, 1]
    first = np.flatnonzero(np.r_[True, (np.diff(c, axis=0) != 0).any(1)]); many = np.diff(np.r_[first, len(c)]); use = many > 5; first, many = first[use], many[use]; c, y = c[first] + .5, y[first + many // 10]
    y = np.median(y[cKDTree(c).query(c, k=min(5, len(c)))[1].reshape(len(c), -1)], 1); far, k = cKDTree(c * cell).query(of[:, [0, 2]], k=min(4, len(c)), workers=4); far, k = far.reshape(len(of), -1), k.reshape(len(of), -1); w = 1 / (far + .1 * cell)
    return of[:, 1] - (y[k] * w).sum(1) / w.sum(1), far[:, 0] < 2 * u


# 3. Pictures of both, for the colours and for checking

def packed(s, keep, place, tag, rgb=None):
    t = place["transform"]; A = (spun(t["rotation"]) @ spun(s["q"][keep])) * (np.exp(s["size"][keep] / 16 - 10.) * t["scale"])[:, None, :]; V = A @ A.transpose(0, 2, 1)
    return np.c_[s["m"][keep], V[:, 0, 0], V[:, 0, 1], V[:, 0, 2], V[:, 1, 1], V[:, 1, 2], V[:, 2, 2], np.clip(s["rgb"][keep] if rgb is None else rgb[keep], 0, 1), s["alpha"][keep] / 255, np.full(len(s["m"][keep]), tag)].astype("f4")


def drawn(jobs, views):
    """Pictures of several sets of points at the same time: [view, row, column, (colour 3, cover, depth, share of Luma)]."""
    with tempfile.TemporaryDirectory(prefix="join-") as d:
        with open(os.path.join(d, "v.json"), "w") as f: json.dump(views, f)
        run = []
        for i, p in enumerate(jobs): p.tofile(os.path.join(d, f"{i}.in")); run.append(subprocess.Popen(["node", os.path.join(ROOT, "pipeline", "join_draw.mjs"), os.path.join(d, f"{i}.in"), os.path.join(d, "v.json"), os.path.join(d, f"{i}.out")]))
        if any([r.wait() for r in run]): raise RuntimeError("The pictures for the comparison could not be drawn.")
        return [np.fromfile(os.path.join(d, f"{i}.out"), "f4").reshape(len(views), views[0]["h"], views[0]["w"], 6) for i in range(len(jobs))]


def viewpoints(place, r, floor):
    """Eight views from round the subject towards it, as on the site, and eight from beside it outwards, across the border."""
    s = place["stand"]; f = np.array(s["focus"]); out = []; size = {"w": 480, "h": 360}
    for k in range(8):
        a = s.get("azimuth", 0) + k * np.pi / 4; p = s.get("pitch", .24); way = np.array([np.sin(a) * np.cos(p), np.sin(p), np.cos(a) * np.cos(p)]); out.append({"eye": (f + way * s.get("distance", 2.4 * s["edge"])).tolist(), "way": (-way).tolist(), "fov": .85, **size})
    for k in range(8):
        a = (k + .5) * np.pi / 4; way = np.array([np.sin(a), 0, np.cos(a)]); far = ring(r, np.degrees(a)); eye = f + way * s["edge"] * .8; eye[1] = floor + .3 * far; to = f + way * far; to[1] = floor + .1 * far; out.append({"eye": eye.tolist(), "way": (to - eye).tolist(), "fov": 1.2, **size})
    return out


def spots(views, depth):
    """Where in the metres of the site each pixel lies."""
    out = []
    for v, z in zip(views, depth):
        f = np.array(v["way"]) / np.linalg.norm(v["way"]); r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r); y, x = np.mgrid[:v["h"], :v["w"]]; k = v["h"] / 2 / np.tan(v["fov"] / 2)
        out.append(np.array(v["eye"]) + z[..., None] * (f + ((x - v["w"] / 2) / k)[..., None] * r + ((y - v["h"] / 2) / k)[..., None] * np.cross(f, r)))
    return np.array(out)


def depths(i): return i[..., 4] / np.maximum(i[..., 3], 1e-6)


def same_surface(a, b, views):
    """Pixels where both scans show the same thing, and where that is."""
    za, zb = depths(a), depths(b); return (a[..., 3] > .9) & (b[..., 3] > .9) & (abs(za - zb) < .08 * zb), spots(views, zb)


def gains(a, b, views, place, r, u, core):
    """What Luma's colours are multiplied with: at the border by direction, and one for all that lies far beyond it."""
    ok, x = same_surface(a, b, views); x = x - place["stand"]["focus"]; d, w = np.hypot(x[..., 0], x[..., 2]), np.degrees(np.arctan2(x[..., 0], x[..., 2])) % 360
    q = ok & (abs(d - ring(r, w)) < 4 * u) & (d > core - u)
    if q.sum() < 2000: return np.ones((12, 3)), np.ones(3), int(q.sum())
    A, B, w = a[q][:, :3], b[q][:, :3], w[q]; all_ = A.mean(0) / B.mean(0); out = []
    for s in range(12): k = np.exp(-.5 * (((w - (s + .5) * 30 + 180) % 360 - 180) / 20) ** 2)[:, None]; m = 3000 * B.mean(0); out.append(((k * A).sum(0) + all_ * m) / ((k * B).sum(0) + m))
    return np.clip(out, .4, 2), np.clip(all_, .4, 2), int(q.sum())


# 4. The join

def allowed(result, place):
    """Joins only what surely stands in the same axes. Nobody can overrule this by naming the place: two scans side by side would show every wall twice."""
    if result.get("same_frame_as_luma") is not True: raise Refused("The new splat does not stand in the axes of Luma's (same_frame_as_luma is not true). Joined, everything would be there twice. Nothing was written.")
    if result.get("position_sure") is not True: raise Refused("The position of the new splat is not sure (position_sure is not true). Look at position.jpg. Nothing was written.")
    if not place: raise Refused("The journey does not know this place, so there is no scan of Luma to join it with. Nothing was written.")
    if not (place.get("transform") or {}).get("rotation") or not (place.get("stand") or {}).get("focus") or not place["stand"].get("edge"): raise Refused("The journey does not say where the subject of this place is (transform, stand). Nothing was written.")


def join(new, luma, place, say=print, draw=drawn):
    """(points of the joined splat, notes, what is needed to look at it)"""
    stand = place["stand"]; edge = stand["edge"]; u = min(edge / 4, 1.5); core = edge * SUBJECT; inside = (place.get("scene") or {}).get("setting") == "indoor"; measured(new, place); measured(luma, place)
    near = luma["m"][(luma["alpha"] > 77) & (luma["d"] < edge) & (luma["big"] < .3 * u)][:, 1]; floor = float(np.percentile(near, 3)) if len(near) > 100 else stand["focus"][1] - stand.get("tall", edge) / 2
    top = floor + max(stand.get("tall", 0), .5 * edge); most = max(3.5 * edge, 1.2 * stand.get("distance", 0))
    for s in (new, luma):
        s["h"] = s["m"][:, 1] - floor; s["d"] = np.hypot(s["d"], np.maximum(0, s["m"][:, 1] - top)); s["firm"] = (s["alpha"] > 77) & (s["big"] < .6 * u) & ~s["ball"] & (s["h"] > -1.25 * edge) & (s["h"] < 4 * edge)
    if min(new["firm"].sum(), luma["firm"].sum()) < 1000: raise Refused("One of the two scans has next to nothing at this place. Does it stand where it should? Nothing was written.")
    r = border(new, luma, u, core, most); say("border by direction, metres: " + " ".join(f"{x:.1f}" for x in r))
    side = lambda s: s["d"] - ring(r, s["a"]) - 1.6 * u * noise(s["m"], .5 * u)   # below 0: the new one's

    # What does not belong into the new part
    mine = side(new) < 0; n = {"new points inside the border": int(mine.sum())}; i = np.flatnonzero(mine); tree = cKDTree(luma["m"][luma["firm"]]); away, which = np.full(new["n"], np.inf), np.zeros(new["n"], int); away[i], which[i] = tree.query(new["m"][i], workers=4)
    blue = lambda c: (c[:, 2] > .55) & (c[:, 2] > c[:, 0] + .08); alone = np.zeros(new["n"], bool); alone[i] = cKDTree(new["m"][i]).query(new["m"][i], k=11, workers=4)[0][:, 10] > np.maximum(.2 * u, .04 * new["d"][i])
    drop = {"blurs": new["big"] > np.where(new["d"] < core, .35, .6) * u, "single": alone, "nothing there in Luma's": (away > np.maximum(.12 * u, .035 * new["d"])) & (new["big"] > .05 * u)}
    if not inside: drop["sky"] = blue(new["rgb"]) & ~((abs(luma["rgb"][luma["firm"]][which] - new["rgb"]).max(1) < .12) & (away < .1 * u)) & (new["big"] > .025 * u) & (new["h"] > .375 * edge)   # what has the same colour in Luma's is a blue thing
    # Smaller bits of bright sky hang just off the edges: pale, and clear of Luma's surface.
    if not inside: c = new["rgb"]; drop["pale specks"] = (c[:, 2] > .6) & (c[:, 1] > .45) & (c[:, 2] > c[:, 0] - .03) & (away > np.maximum(.025 * u, .015 * new["d"])) & (new["h"] > .375 * edge)
    # Large flat points under grass and gravel close the ground. Without them it would have black holes.
    high, known = over_ground((new, luma), u, edge, new["m"]); lies = known & (high < .15 * u) & (high > -.6 * u) & (new["big"] < 1.2 * u)
    for k in ("blurs", "single", "nothing there in Luma's"): drop[k] = drop[k] & ~lies
    for k, x in drop.items(): n[k] = int((mine & x).sum()); mine = mine & ~x

    # Luma beyond the border, and where the new one has a gap
    # A gap in the subject itself has to be large (a roof the phone never saw): Luma's softer points would show on its fine surface as smudges.
    other = (side(luma) >= 0) & ~luma["ball"]; i = np.flatnonzero(luma["firm"] & ~other); gap = cKDTree(new["m"][mine & (new["alpha"] > 77)]).query(luma["m"][i], workers=4)[0] > np.where((luma["d"][i] < core) & (luma["h"][i] > .15 * edge), .4 * u, np.maximum(.1 * u, .025 * luma["d"][i])); other[i[gap]] = True; n["gaps filled by Luma's"] = int(gap.sum())

    # Luma's ground has gaps too, behind bushes and in the shade. There the new one goes on beyond the border.
    i = np.flatnonzero(lies & (side(new) >= 0) & (new["alpha"] > 77) & (new["d"] < 2.5 * ring(r, new["a"]))); gap = cKDTree(luma["m"][luma["firm"]]).query(new["m"][i], workers=4)[0] > np.maximum(.15 * u, .02 * new["d"][i]); mine[i[gap]] = True; n["ground beyond the border from the new one"] = int(gap.sum())

    views = viewpoints(place, r, floor); solid = np.flatnonzero(~luma["ball"]); a, b = draw([packed(new, slice(None), place, 0), packed(luma, solid, place, 1)], views); g, far, px = gains(a, b, views, place, r, u, core)
    say(f"Luma's colours times {np.round(far, 2).tolist()}, by direction {np.round(g @ LIGHT, 2).tolist()} ({px} pixels compared)")
    w = np.exp(-np.maximum(0, luma["d"] - ring(r, luma["a"])) / (3 * edge))[:, None]; rgb = luma["rgb"] * (w * np.stack([ring(g[:, c], luma["a"]) for c in range(3)], 1) + (1 - w) * far)
    # Blue patches: large new points under the grass that the phone hardly saw have the colour of the sky. They stay, or there would be holes, but take Luma's colour, unless the ground is blue there too.
    if not inside:
        i = np.flatnonzero(mine & lies & (new["big"] > .08 * u) & (new["rgb"][:, 2] > new["rgb"][:, 0] + .1) & (new["rgb"][:, 2] > new["rgb"][:, 1] + .08)); firm = np.flatnonzero(luma["firm"]); c = np.median(rgb[firm[cKDTree(luma["m"][firm]).query(new["m"][i], k=7, workers=4)[1]]], 1)
        k = ~((c[:, 2] > c[:, 0] + .03) & (c[:, 2] > c[:, 1])); new["rgb"][i[k]] = c[k]; n["blue patches coloured as the ground"] = int(k.sum())
    take = [np.flatnonzero(mine), np.flatnonzero(other), np.flatnonzero(luma["ball"])]; put = lambda k, of=None: np.concatenate([new[k][take[0]], (luma[k] if of is None else of)[take[1]], (luma[k] if of is None else of)[take[2]]])
    out = {"xyz": put("xyz"), "alpha": put("alpha"), "rgb": put("rgb", rgb), "size": put("size"), "q": put("q")}
    n |= {"points": len(out["xyz"]), "from the new one": len(take[0]), "from Luma's": len(take[1]), "ball of sky": len(take[2]), "border_m": [round(float(x), 2) for x in r], "colour": [round(float(x), 3) for x in far], "colour_by_direction": np.round(g, 3).tolist(), "pixels_compared": px}
    return out, n, {"views": views, "new": a, "luma": b, "joined": np.r_[packed(new, take[0], place, 0), packed(luma, take[1], place, 1, rgb)], "r": r, "u": u}


def check(seen, place, out, draw=drawn):
    """Draws the joined splat from the same spots: what is empty, and does the border show? join.jpg: new | joined | Luma's."""
    from PIL import Image
    a, b, views, u = seen["new"], seen["luma"], seen["views"], seen["u"]; j, = draw([seen["joined"]], views); there = b[..., 3] > .9; empty = lambda i: round(float(((i[..., 3] < .5) & there).sum() / there.sum()), 4)
    ok, x = same_surface(a, b, views); x = x - place["stand"]["focus"]; e = np.hypot(x[..., 0], x[..., 2]) - ring(seen["r"], np.degrees(np.arctan2(x[..., 0], x[..., 2])) % 360); q = ok & (abs(e) < u); q2 = ok & (abs(e) < 2 * u)
    zj, zb = depths(j), np.maximum(depths(b), 1e-6); light = lambda i: float((i[..., :3] @ LIGHT)[q].mean() * 255)
    n = {"empty_where_luma_has_something": {"new": empty(a), "joined": empty(j)}, "at_the_border": {"cover": round(float(j[..., 3][q].mean()), 3), "light_new": round(light(a), 1), "light_joined": round(light(j), 1), "depth_off_over_10_percent": round(float((abs(zj / zb - 1) > .1)[q2].mean()), 4)}}
    rows = [np.hstack([i[k, ..., :3] for i in (a, j, b)]) for k in range(0, len(views), 2)]; Image.fromarray((np.clip(np.vstack(rows), 0, 1) * 255).astype(np.uint8)).save(out, quality=88); return n


def luma_file(place):
    """Luma's own file, also after the journey names a new one: they are called as the place (build_journey.py)."""
    name = re.sub(r"\s+", "_", re.sub(r'[/\\?%*:|"<>]', "", place["name"])) + ".spz"; known = [os.path.basename(a["url"]) for a in place.get("assets", []) if a["type"] == "splat"]
    there = os.path.join(ROOT, "public", "splats"); known += [x for x in (os.listdir(there) if os.path.isdir(there) else []) if called(os.path.splitext(x)[0]) == place["id"]]  # the name may be spelled better since
    f = next((f for f in (os.path.join(there, x) for x in [name, *known] if x != place["id"] + ".spz") if os.path.isfile(f)), None)
    if not f: raise Refused(f"Luma's scan {name} is not in public/splats. Nothing was written.")
    return f


def main():
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding="utf8", errors="replace")
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("ids", nargs="+"); a.add_argument("--look", action="store_true"); a = a.parse_args(); failed = 0
    with open(os.path.join(DATA, "journey.json"), encoding="utf8") as f: places = {p["id"]: p for p in json.load(f)["places"]}
    for id in a.ids:
        print(f"\n{id}")
        try:
            try:
                with open(os.path.join(RESULTS, id, "result.json"), encoding="utf8") as f: result = json.load(f)
            except (OSError, ValueError): raise Refused("There is no finished training of this place. Nothing was written.")
            place = places.get(id); allowed(result, place); luma, new = luma_file(place), os.path.join(RESULTS, id, result["file"]); d = os.path.join(OUT, id)
            if os.path.realpath(d) == os.path.realpath(os.path.join(RESULTS, id)): raise Refused("The joined splat would be written over the trained one: choose another folder with CAMINO_JOINED.")
            s, notes, seen = join(read_spz(new), read_spz(luma), place); os.makedirs(d, exist_ok=True); file = id + "-joined.spz"; write_spz(os.path.join(d, file), s)
            if a.look: notes["look"] = check(seen, place, os.path.join(d, "join.jpg"))
            notes["made_of"] = {"new": os.path.basename(new), "luma": os.path.basename(luma)}
            with open(os.path.join(d, "result.json"), "w", encoding="utf8") as f: json.dump({"id": id, "title": result.get("title"), "file": file, "same_frame_as_luma": True, "position_sure": True, "join": notes}, f, ensure_ascii=False, indent=1)
            print(json.dumps({k: v for k, v in notes.items() if k not in ("border_m", "colour_by_direction")}, ensure_ascii=False)); print(f"{os.path.join(d, file)}  {os.path.getsize(os.path.join(d, file)) / 1e6:.1f} MB")
        except Refused as e: failed = 1; print(f"Not joined. {e}")
    return failed


if __name__ == "__main__": sys.exit(main())
