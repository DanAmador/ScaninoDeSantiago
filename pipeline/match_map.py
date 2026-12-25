"""Slide and turn a drone scan until what it shows agrees with the map. Used by anchor_scans.py.

The scan's points are looked at from above on a 1 m grid. Every cell gets one of a dozen looks (colour and height above
the ground), found in the scan itself, so grey roads, red roofs, lawns and rock separate without being told which is
which. The map gives every spot a class: building, road, path, water, sand, rock, wood, field. The better the two agree,
the more a cell's look says about its class (their mutual information). Trying every shift and small turn gives the
place where that is highest; no match of any particular kind of thing is needed.

How sure that is comes from the scan as well: the area is cut into 24 m tiles, and the answer is worked out again from
random halves of the tiles. If the halves disagree, or another place fits nearly as well, the scan stays on GPS.
"""
import json, math, pickle, struct, zlib
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy import ndimage
from gimbal_gauge import metres

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site/public/data"
CLASSES = ["other", "building", "road", "path", "water", "sand", "rock", "wood", "field", "wall", "rails"]
WIDTH = {"motorway": 11, "trunk": 9, "primary": 8, "secondary": 7, "tertiary": 6.5, "residential": 5.5, "unclassified": 5,
         "living_street": 5, "pedestrian": 5, "service": 4, "track": 3}
C = .5                          # metres per map cell; the scan is looked at every metre
REACH, SWING = 14, 6.0          # metres and degrees searched around GPS
LOOKS = 12
# How exactly OpenStreetMap draws each class. Woods, fields, sand and rock are too rough to steer by.
TRUST = {1: 2.0, 2: 1.0, 3: .5, 4: 1.0, 9: 1.5}
HALVES = 24


@lru_cache(4)
def terrain_block(bx, bz):
    T = json.loads((DATA / "terrain.json").read_text(encoding="utf8")); n = T["fine"]["n"] + 3
    raw = np.frombuffer(zlib.decompress((DATA / f"terrain/f_{bx}_{bz}.bin").read_bytes(), -15), np.uint8)
    v = raw[:n * n].astype(np.uint16) | raw[n * n:2 * n * n].astype(np.uint16) << 8
    d = (v >> 1).astype(np.int32) ^ -(v & 1).astype(np.int32)
    return d.reshape(n, n).cumsum(0).cumsum(1) * T["heightUnit"]


def terrain(lon, lat):
    """Height of the site's own land, in metres above the sea; not a number where only the coarse land reaches."""
    T = json.loads((DATA / "terrain.json").read_text(encoding="utf8")); S, step = T["fine"]["size"], T["fine"]["step"]
    x, z = (np.asarray(lon) - T["origin"][0]) * T["mPerLon"], -(np.asarray(lat) - T["origin"][1]) * T["mPerLat"]
    out = np.full(x.shape, np.nan)
    for bx, bz in {(int(a), int(b)) for a, b in zip(x.ravel() // S, z.ravel() // S)}:
        if not (DATA / f"terrain/f_{bx}_{bz}.bin").exists(): continue
        k = (x // S == bx) & (z // S == bz)
        out[k] = ndimage.map_coordinates(terrain_block(bx, bz), [(z[k] - bz * S) / step + 1, (x[k] - bx * S) / step + 1], order=1, mode="nearest")
    return out


class Ground:
    """Height of the scan's own ground: low points of each 4 m, with roofs and tree crowns opened away."""
    def __init__(self, p, origin, cell=4.0, half=200):
        self.mid, self.cell, self.half, self.origin = np.median(p[:, :2], 0), cell, half, origin
        self.n = n = int(2 * half / cell); i, ok = self.index(p); p, i = p[ok], i[ok]
        # Taking the known land away first keeps hillsides from being mistaken for walls.
        gx, gy = np.meshgrid(*[(np.arange(n) + .5) * cell - half] * 2)
        mx, my = metres(origin[1]); self.gx, self.gy = gx + self.mid[0], gy + self.mid[1]
        self.land = terrain(origin[0] + self.gx / mx, origin[1] + self.gy / my)
        self.known = np.isfinite(self.land).mean() > .9
        base = np.where(np.isfinite(self.land), self.land, np.nanmedian(self.land)) if self.known else np.zeros((n, n))
        r = p[:, 2] - base[i[:, 1], i[:, 0]]
        key = i[:, 1] * n + i[:, 0]; order = np.lexsort((r, key)); key, r = key[order], r[order]
        cells, start, count = np.unique(key, return_index=True, return_counts=True)
        low = np.full(n * n, np.nan); good = count >= 6
        low[cells[good]] = r[start[good] + (count[good] * .08).astype(int)]
        low = low.reshape(n, n); self.count = np.zeros(n * n); self.count[cells] = count; self.count = self.count.reshape(n, n)
        some = np.isfinite(low)
        def window(a, size, q): return ndimage.generic_filter(a, lambda v: np.nanpercentile(v, q) if np.isfinite(v).any() else np.nan, size, mode="nearest")
        opened = window(low, 11, 15); opened = np.fmin(opened + .0, window(low, 5, 50))
        opened = window(opened, 5, 50)
        fill = ndimage.distance_transform_edt(~np.isfinite(opened), return_distances=False, return_indices=True)
        self.above, self.level, self.some = low, opened[tuple(fill)] + base, some
        self.base = base

    def index(self, p):
        i = np.floor((p[:, :2] - self.mid + self.half) / self.cell).astype(int)
        return i, ((i >= 0) & (i < self.n)).all(1)

    def at(self, p):
        u = ((p[:, :2] - self.mid + self.half) / self.cell - .5).T
        return ndimage.map_coordinates(self.level, [u[1], u[0]], order=1, mode="nearest")

    def against_land(self, reach=110):
        """(land minus scan ground in metres, spread of that, slope east and north in degrees)."""
        near = self.some & (np.hypot(self.gx - self.mid[0], self.gy - self.mid[1]) < reach) & np.isfinite(self.land)
        if not self.known or near.sum() < 40: return None
        d = (self.land - self.level)[near]; x, y = self.gx[near] - self.mid[0], self.gy[near] - self.mid[1]
        A, w = np.c_[x, y, np.ones(len(x))], np.ones(len(x))
        for _ in range(15):
            s = np.linalg.lstsq(A * w[:, None], d * w, rcond=None)[0]; w = 1 / np.sqrt(1 + ((d - A @ s) / 1.5) ** 2)
        m = float(np.median(d))
        return m, float(1.4826 * np.median(abs(d - m))), *np.degrees(np.arctan(s[:2])).tolist()


def picture(p, rgb, ground, reach=150):
    """One look per seen square metre: (east, north) of its middle, look number, tile number, and the colours for a picture."""
    up = p[:, 2] - ground.at(p)
    near = (np.hypot(*(p[:, :2] - ground.mid).T) < reach) & (up > -3) & (up < 60)
    p, rgb, up = p[near], rgb[near].astype(float), up[near]
    n = 2 * reach; i = np.clip((p[:, :2] - ground.mid + reach).astype(int), 0, n - 1); key = i[:, 1] * n + i[:, 0]
    order = np.lexsort((up, key)); key, up, rgb = key[order], up[order], rgb[order]
    cells, start, count = np.unique(key, return_index=True, return_counts=True)
    top = up[start + (count * .8).astype(int)]
    # Colour of what lies on top: a mean over the upper points of the cell.
    group = np.repeat(np.arange(len(cells)), count); high = up > top[group] - 1
    tone = np.stack([np.bincount(group[high], rgb[high, k], len(cells)) for k in range(3)], 1) / np.bincount(group[high], minlength=len(cells))[:, None]
    light = tone.sum(1) + 30
    f = np.c_[np.log(light) * 1.2, (tone[:, 0] - tone[:, 2]) / light * 9, (2 * tone[:, 1] - tone[:, 0] - tone[:, 2]) / light * 9, np.clip(np.log1p(np.maximum(top, 0)), 0, 2.4) * 1.1]
    f = (f - np.median(f, 0)); f[:, :3] /= f[:, :3].std(0) + 1e-6; f[:, 3] *= 1.3
    # Neighbours vote: single points are noisy.
    img = np.zeros((n, n, 4)); w = np.zeros((n, n)); r, c = cells // n, cells % n
    img[r, c], w[r, c] = f, 1
    f = np.stack([ndimage.uniform_filter(img[..., k], 3)[r, c] for k in range(4)], 1) / ndimage.uniform_filter(w, 3)[r, c][:, None]
    rng = np.random.default_rng(3); mid = [f[rng.integers(len(f))]]
    for _ in range(LOOKS - 1):
        d = np.min([((f - m) ** 2).sum(1) for m in mid], 0); mid.append(f[rng.choice(len(f), p=d / d.sum())])
    mid = np.array(mid)
    for _ in range(15):
        look = ((f[:, None] - mid[None]) ** 2).sum(2).argmin(1)
        mid = np.array([f[look == k].mean(0) if (look == k).any() else mid[k] for k in range(LOOKS)])
    # Smooth asphalt and still water give no points at all. Such gaps inside the scan are a look of their own.
    full = ndimage.uniform_filter(w, 3) > .05; r2, c2 = np.nonzero(ndimage.binary_closing(full, np.ones((3, 3)), iterations=5) & ~full)
    r, c, look = np.concatenate([r, r2]), np.concatenate([c, c2]), np.concatenate([look, np.full(len(r2), LOOKS)])
    at = np.stack([c + .5, r + .5], 1) - reach + ground.mid
    return at, look, (r // 24) * 100 + c // 24, tone, top


def sea_side(lines, xy):
    """True where a spot lies on the right-hand side of the nearest coastline: OpenStreetMap keeps the sea there."""
    best, away, side = np.full(len(xy), 1e18), np.zeros(len(xy)), np.zeros(len(xy), bool)
    for l in lines:
        for a, b in zip(l, l[1:]):
            d = b - a; q = xy - a; t = np.clip(q @ d / max(d @ d, 1e-9), 0, 1); e = q - t[:, None] * d
            m = (e ** 2).sum(1); cross = (d[0] * q[:, 1] - d[1] * q[:, 0]) / max(np.hypot(*d), 1e-9)
            # Around a corner two pieces are equally near; the one seen more squarely knows the side.
            k = (m < best - 1e-6) | (abs(m - best) <= 1e-6) & (abs(cross) > away)
            best[k], away[k], side[k] = m[k], abs(cross[k]), cross[k] < 0
    return side


def classes(shapes, origin, mid, half):
    """The map as a raster of classes around mid, rows from south to north, C metres a cell."""
    from PIL import Image, ImageDraw
    n = int(2 * half / C); im = Image.new("L", (n, n)); d = ImageDraw.Draw(im)
    mx, my = metres(origin[1])
    local = lambda q: ((np.asarray(q) - origin[:2]) * [mx, my] - mid + half) / C
    kinds = []
    for kind, t, area, holes, pts in shapes:
        if t.get("tunnel", "no") != "no": continue
        g = t.get("natural"), t.get("landuse"), t.get("leisure"), t.get("waterway"), t.get("man_made"), t.get("place")
        if kind == "building" and area: kinds.append((9, 1, 0, pts, holes))
        elif kind == "highway":
            if area: kinds.append((6, 2, 0, pts, holes))
            else:
                w = WIDTH.get(t["highway"].replace("_link", ""), 0)
                kinds.append((8, 2, w, pts, []) if w and t["highway"] != "track" else (7, 3, 2.5, pts, []))
        elif kind == "railway" and not area:
            if t["railway"] in ("rail", "light_rail", "narrow_gauge"): kinds.append((5.5, 10, 3, pts, []))
        elif kind == "barrier" and not area:
            if t["barrier"] in ("wall", "city_wall", "retaining_wall"): kinds.append((8.5, 9, 1.5, pts, []))
        elif not area: continue
        elif "water" in g or "riverbank" in g or "swimming_pool" in g: kinds.append((5, 4, 0, pts, holes))
        elif "beach" in g or "sand" in g or "dune" in g: kinds.append((3, 5, 0, pts, holes))
        elif "bare_rock" in g or "shingle" in g or "scree" in g: kinds.append((4, 6, 0, pts, holes))
        elif "wood" in g or "forest" in g: kinds.append((1, 7, 0, pts, holes))
        elif set(g) & {"grass", "grassland", "meadow", "farmland", "garden", "park", "vineyard", "orchard", "scrub", "heath", "pitch", "village_green"}: kinds.append((2, 8, 0, pts, holes))
    for _, k, w, pts, holes in sorted(kinds, key=lambda s: s[0]):
        q = [tuple(v) for v in local(pts)]
        if w: d.line(q, fill=k, width=max(1, round(w / C)), joint="curve")
        elif len(q) > 2:
            if holes and k in (1, 4, 7):  # keep courtyards open
                m = Image.new("1", (n, n)); e = ImageDraw.Draw(m); e.polygon(q, fill=1)
                for h in holes: e.polygon([tuple(v) for v in local(h)], fill=0)
                im.paste(k, mask=m)
            else: d.polygon(q, fill=k)
    out = np.array(im)
    coast = [local(p) for kind, t, area, _, p in shapes if t.get("natural") == "coastline" and not area]
    if coast:
        g = np.arange(0, n, 4) + 2; xy = np.stack(np.meshgrid(g, g), -1).reshape(-1, 2).astype(float)
        sea = ndimage.zoom(sea_side(coast, xy).reshape(len(g), len(g)).astype(np.uint8), 4, order=0)[:n, :n] > 0
        out[sea & (out != 1) & (out != 2) & (out != 3)] = 4
    return out


def information(h):
    """How much the looks say about each class against all others (mutual information, in nats), added up with the
    trust each class deserves. h[..., looks, classes] are counts."""
    n = np.maximum(h.sum((-2, -1)), 1); xlog = lambda a: a * np.log(np.maximum(a, 1e-12))
    looks = h.sum(-1) / n[..., None]; out = 0
    for k, trust in TRUST.items():
        a = h[..., k] / n[..., None]; c = a.sum(-1)
        out = out + trust * ((xlog(a) + xlog(looks - a)).sum(-1) - xlog(looks).sum(-1) - xlog(c) - xlog(1 - c))
    return out


def tables(at, look, tile, kind, pivot, turns, shifts):
    """Counts [turn, shift, tile, look, class] for whole and half metre shifts (east, north)."""
    n, K = kind.shape[0], len(CLASSES); half = n * C / 2
    names, tile = np.unique(tile, return_inverse=True); T = len(names)
    base = (tile * (LOOKS + 1) + look) * K
    flat = kind.ravel().astype(np.int32)
    out = np.zeros((len(turns), len(shifts), T, LOOKS + 1, K), np.float32)
    for a, deg in enumerate(turns):
        t = math.radians(deg); r = np.array([[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]])  # clockwise
        i = np.floor(((at - pivot) @ r.T + half) / C).astype(np.int32); i0 = i[:, 1] * n + i[:, 0]
        for b, (dx, dy) in enumerate(shifts):
            out[a, b] = np.bincount(base + flat[i0 + round(dy / C) * n + round(dx / C)], minlength=T * (LOOKS + 1) * K).reshape(T, LOOKS + 1, K)
    return out


def peak(score, turns, shifts, side):
    """Best (turn, east, north), refined between grid steps, and its value."""
    a, b = np.unravel_index(score.argmax(), score.shape)
    s = score.reshape(len(turns), side, side); j, i = divmod(b, side)
    def between(v, k):
        if k in (0, len(v) - 1): return 0
        d = v[k - 1] - 2 * v[k] + v[k + 1]
        return float(np.clip(.5 * (v[k - 1] - v[k + 1]) / d, -.5, .5)) if d < 0 else 0
    step = shifts[1][0] - shifts[0][0]; dt = turns[1] - turns[0]
    return np.array([turns[a] + dt * between(s[:, j, i], a), shifts[b][0] + step * between(s[a, j], i), shifts[b][1] + step * between(s[a, :, i], j)]), float(score[a, b])


def near_gps(turns, shifts, start):
    """A mild leaning towards GPS, so that a far answer has to be clearly better."""
    d = np.hypot(*(np.array(shifts) - start[1:]).T)
    return np.exp(-(d / 20) ** 2 / 2) * np.exp(-((np.array(turns)[:, None] - start[0]) / 8) ** 2 / 2)


def grid(reach, step, mid=(0, 0)):
    v = np.arange(-reach, reach + step / 2, step)
    return [(mid[0] + x, mid[1] + y) for y in v for x in v], len(v)


def match(at, look, tile, shapes, origin, pivot, start=(0, 0, 0), swing=SWING, reach=REACH, only=tuple(TRUST)):
    """Find turn (degrees, clockwise from above, about pivot) and shift (metres east, north). start is tried first and
    moves the middle of the search. Returns numbers for the decision too; see trust()."""
    half = np.abs(at - pivot).max() * 1.45 + reach + abs(np.array(start[1:])).max() + 8
    kind = classes(shapes, origin, pivot, half)
    if only is not None: kind = np.where(np.isin(kind, only), kind, 0)
    shifts, side = grid(reach, 1, start[1:]); turns = start[0] + np.arange(-swing, swing + .01, 1.0)
    h = tables(at, look, tile, kind, pivot, turns, shifts)
    lean = near_gps(turns, shifts, start)
    def judge(h):
        # Large patches (a wood here, a village there) favour whole regions of shifts; only a sharp peak says where.
        v = information(h).reshape(len(turns), side, side)
        v = v - ndimage.gaussian_filter(v, (0, 4, 4), mode="nearest")
        return v.reshape(len(turns), -1) * lean
    score = judge(h.sum(2))
    first, top = peak(score, turns, shifts, side)
    # The best other answer, clearly somewhere else.
    far = np.array([[math.hypot(x - first[1], y - first[2]) > 5 or abs(t - first[0]) > 4 for x, y in shifts] for t in turns])
    rival = float(score[far].max()) if far.any() else 0
    typical, spread = float(np.median(score)), float(score.std())
    rng = np.random.default_rng(5); T = h.shape[2]; seen = []
    # Finer, close to the first answer.
    fs, fside = grid(2.5, .5, np.round(first[1:] * 2) / 2); ft = first[0] + np.arange(-2, 2.01, .5)
    f = tables(at, look, tile, kind, pivot, ft, fs)
    best, _ = peak(information(f.sum(2)), ft, fs, fside)
    for _ in range(HALVES):
        some = rng.permutation(T)[:max(1, T // 2)]
        a, _ = peak(judge(h[:, :, some].sum(2)), turns, shifts, side); seen.append(a)
    seen = np.array(seen); off = np.hypot(*(seen[:, 1:] - best[1:]).T)
    share = np.bincount(kind[tuple(np.floor((at - pivot + half) / C).astype(int).T[::-1])], minlength=len(CLASSES)) / len(at)
    edge = bool((abs(first[1:] - np.array(start[1:])) > reach - 1.01).any() or abs(first[0] - start[0]) > swing - .51)
    here = information(tables(at, look, tile, kind, pivot, [0.0], [(0, 0)]).sum(2))[0, 0]
    return {"turn": float(best[0]), "shift": best[1:].tolist(), "info": top + 0.0, "gps": float(here), "lead": (top - rival) / max(top - typical, 1e-9),
            "height": (top - typical) / max(spread, 1e-9), "agree": float((off < 2.5).mean()), "loose": float(np.median(off)),
            "turnoff": float(np.median(abs(seen[:, 0] - best[0]))), "edge": edge, "share": share.round(3).tolist(), "tiles": T, "kind": kind, "half": half}
