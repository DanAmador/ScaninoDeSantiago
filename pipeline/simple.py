"""The five simple parts of every scan (docs/scene-settings.md): sphere, path, me, water, fog.

    PY=~/Videos/Camino/_work/tools/osmvenv/Scripts/python.exe
    $PY pipeline/simple.py                     every scan that is new or changed (a new splat, another seat, another size)
    $PY pipeline/simple.py 0084 luma-vakner    these, again
    $PY pipeline/simple.py --all               all of them, again (20 to 30 minutes beside a training)
    $PY pipeline/simple.py --ways --all        only the ways past them; middle, size, me, fog and water stay as they are in simple.json
    $PY pipeline/simple.py --watch             beside the training: takes every place night/ready has finished; ends when all is trained
    $PY pipeline/simple.py --sheets            only the sheets of pictures and overview.json again

me: where the phone was (Luma's sfm_poses.json), or where the drone saw Dan (_work/me/me.json); otherwise a guess, and it says so.
path: along the directions from which it was really filmed. sphere: what is clean. Reads the footage's folder, writes only
pipeline/simple.json (parts.py lays it under what the owner saved) and _work/simple-parts/. Processor only, low priority.
Needs walk_land.py and walk_view.py of _work/night/ready, which are not in git: it runs only on the computer with the footage.
Points are metres east, up and south of the place, with the scan seated as `seat` says; parts.py moves them along with any new seat.
"""
import argparse, gzip, hashlib, json, math, os, re, subprocess, sys, time, traceback, types
for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"): os.environ.setdefault(k, "1")
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
NIGHT, OUT = os.path.join(WORK, "night"), os.environ.get("CAMINO_SIMPLE_WORK") or os.path.join(WORK, "simple-parts")
FILE = os.environ.get("CAMINO_SIMPLE") or os.path.join(HERE, "simple.json")
sys.path.insert(0, HERE); sys.path.append(os.path.join(NIGHT, "ready"))
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
import walk_land as L
import walk_view as W
import orbit as O
import parts as P
from build_journey import called
from walk_land import clamp, load, toward, turn, wrap

VERSION = 5
LOW = 0x4000 | 0x08000000                    # below normal, no window
r2 = lambda v, n=2: [round(float(a), n) for a in v] if np.ndim(v) else round(float(v), n)
phones_of = lambda: next(f for f in (os.path.join(ROOT, "pipeline", "stands.json"), os.path.join(WORK, "bubble", "pipeline", "stands.json"), os.path.join(ROOT, "pipeline", "stands.json")) if any("wide" in v for v in load(f).values()) or f == os.path.join(ROOT, "pipeline", "stands.json") and not os.path.exists(os.path.join(WORK, "bubble", "pipeline", "stands.json")))


# ---------- the curve
def curve(points, n=33):
    """The way through the points as the site may draw it: evenly rounded (Catmull-Rom, centripetal)."""
    p = np.asarray(points, float)
    if len(p) == 2: return p[0] + np.linspace(0, 1, n)[:, None] * (p[1] - p[0])
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); t = np.r_[0, np.cumsum(np.maximum(np.linalg.norm(np.diff(p, axis=0), axis=1), 1e-6) ** .5)]; out = []
    for u in np.linspace(t[1], t[-2] - 1e-9, n):
        i = int(np.clip(np.searchsorted(t, u, "right") - 1, 1, len(p) - 3)); a, b, c, d = p[i - 1:i + 3]; ta, tb, tc, td = t[i - 1:i + 3]
        m = lambda x, y, s, e: x * (e - u) / (e - s) + y * (u - s) / (e - s)
        ab, bc, cd = m(a, b, ta, tb), m(b, c, tb, tc), m(c, d, tc, td); out.append(m(m(ab, bc, ta, tc), m(bc, cd, tb, td), tb, tc))
    return np.array(out)


def way_fits(p, route, x, z, s, off):
    """How well a way suits the walk, -1 to 1: it goes the way Dan goes, and begins and ends about behind them, as the camera travels."""
    h = route.heading(s, 60); d = (p[-1] - p[0])[[0, 2]]; along = float(d @ h / (np.hypot(*d) or 1)); c = route.course(s); m = p.mean(0)
    return along


# ---------- phone scans
CELL_, SIDE, DOWN, UP = .4, 60, 12, 28


class Lying:
    """The walk as it is seen from a scan that was moved or turned on the map (stand.lie, scene.shift): its parts are kept in the axes it was measured in."""
    def __init__(self, route, x, z, turn):
        c, s = math.cos(turn), math.sin(turn); self.route, self.mid, self.back = route, np.array([x, z]), np.array([[c, s], [-s, c]]); self.length, self.nearest = route.length, route.nearest

    def way(self, v): return np.asarray(v, float) @ self.back
    def at(self, s): return self.mid + self.way(self.route.at(s) - self.mid)
    def heading(self, s, reach=25): return self.way(self.route.heading(s, reach))
    def course(self, s): return self.route.course(s)


class Phone:
    """A phone scan in the axes of its place: points, what is solid in the air around it, and where the phone was."""
    def __init__(self, p, route):
        self.p, t = p, p["transform"]; self.M, self.off, self.k = W.matrix(t["rotation"]), np.array(t["offset"], float), t["scale"]
        name = os.path.basename(p["assets"][0]["url"]); f = next((q for d in ("studio/public/splats", "prep/splats", "splats") if os.path.exists(q := os.path.join(WORK, d, name))), None)
        if not f: raise ValueError(f"no scan called {name}")
        pts, rgb, solid, size = W.points(f); q = self.k * pts @ self.M.T + self.off; ok = np.isfinite(q).all(1) & (solid > .3) & (np.hypot(q[:, 0], q[:, 2]) < 90) & (abs(q[:, 1]) < 60)
        self.q, self.rgb, self.solid, self.size = q[ok], rgb[ok], solid[ok], size[ok] * self.k
        c2w = np.array(load(poses(p))["c2w"], float); self.eye = self.k * c2w[:, :3, 3] @ self.M.T + self.off; self.to = c2w[:, :3, 2] @ self.M.T
        hand = p.get("scene", {}).get("shift") or {}; self.x, self.z = np.add(L.xz(*p["position"][:2]), (hand.get("east", 0), hand.get("south", 0)))
        self.s = route.nearest(self.x, self.z, p.get("stage")); self.route = Lying(route, self.x, self.z, hand["turn"]) if hand.get("turn") else route
        self.fine = clamp(p["stand"]["edge"] / 10, .02, CELL_); self.full = self.solids(); self.seen_ = self.drawn(f, q, solid, np.isfinite(q).all(1) & (solid > .02) & (np.hypot(q[:, 0], q[:, 2]) < 90) & (abs(q[:, 1]) < 60))
        self.houses_()

    def solids(self):
        """How many solid points lie in each cell of the air. The cells are finer around a toy."""
        n, c = 300, self.fine; f = np.array(self.p["stand"]["focus"]); self.low = f - n * c / 2
        k = (self.solid > .5) & (self.size < max(3 * c, .25)); i = ((self.q[k] - self.low) / c).astype(int); i = i[((i >= 0) & (i < n)).all(1)]
        g = np.zeros((n, n, n), np.uint8); u, m = np.unique(i, axis=0, return_counts=True); g[tuple(u[m >= 3].T)] = 1; return g

    def drawn(self, f, q, solid, ok):
        """What the site draws on the walk: the circle of the subject, or the wider one of stand.wide.r. Where, how solid, how large.
        Faint points count too: one large one right before the eye darkens everything."""
        with gzip.open(f) as g: b = np.frombuffer(g.read(), np.uint8)
        n = int.from_bytes(b[8:12].tobytes(), "little"); o = 16 + 13 * n; axes = np.sort(np.exp(b[o:o + 3 * n].reshape(n, 3) / 16. - 10) * self.k, 1)[ok]
        st, wide = self.p["stand"], self.p["stand"].get("wide") or {}; c = st["focus"]; q, solid = q[ok], solid[ok]; d = q - (c[0], 0, c[2]); far, az = np.hypot(d[:, 0], d[:, 2]), np.arctan2(d[:, 0], d[:, 2]) % (2 * math.pi)
        r = wide.get("r", 0); r = np.interp(az, np.linspace(0, 2 * math.pi, len(r) + 1), [*r, r[0]]) if isinstance(r, list) else r
        k = (far < np.maximum(r, st["edge"])) & (q[:, 1] < (wide.get("top") or st.get("top") or max(12, 1.5 * st["tall"])))
        return q[k], solid[k], np.sqrt(axes[k, 1] * axes[k, 2])

    def solid_at(self, q, grow=0):
        i = np.floor((np.asarray(q) - self.low) / self.fine).astype(int); n = self.full.shape[0]; out = np.zeros(i.shape[:-1], bool)
        for d in np.ndindex(*(2 * grow + 1,) * 3):
            j = i + np.array(d) - grow; ok = ((j >= 0) & (j < n)).all(-1); out[ok] |= self.full[tuple(j[ok].T)] > 0
        return out

    def houses_(self):
        """The land of the map and the houses drawn on it, as heights over the place. Houses in the circle that is shown make way (wide.ts)."""
        self.cell = .5; self.n = int(2 * SIDE / self.cell); a = (np.arange(self.n) + .5) * self.cell - SIDE; X, Z = np.meshgrid(a, a); here = float(L.land(self.x, self.z))
        # Land and houses lie on the map, the scan may be turned against it.
        way = self.route.way if isinstance(self.route, Lying) else lambda v: v; out = np.stack([X, Z], -1) @ self.route.back.T if isinstance(self.route, Lying) else np.stack([X, Z], -1)
        self.land = np.nan_to_num(L.land(self.x + out[..., 0], self.z + out[..., 1]) - here); f, w = self.p["stand"]["focus"], self.shown(); self.roofs = self.land.copy(); self.homes = []
        for ring, h, _, top in L.houses(self.x, self.z, SIDE + 30):
            r = way(ring - (self.x, self.z)); d = r - (f[0], f[2])
            if np.hypot(*d.T).min() < w * .9 or np.hypot(*d.mean(0)) < w + 2: continue
            self.homes.append(r); im = Image.new("1", (self.n, self.n)); ImageDraw.Draw(im).polygon([tuple((v + SIDE) / self.cell - .5) for v in r], fill=1)
            k = np.asarray(im); self.roofs[k] = np.maximum(self.roofs[k], top - here)
        self.wide_roofs = ndimage.maximum_filter(self.roofs, 5)

    def shown(self):
        w = self.p["stand"].get("wide") or {}; r = w.get("r", 0); return max(self.p["stand"]["edge"], *(r if isinstance(r, list) else [r]))

    def at(self, g, q):
        i = np.clip(((np.asarray(q)[..., [2, 0]] + SIDE) / self.cell).astype(int), 0, self.n - 1); return g[i[..., 0], i[..., 1]]

    def ground(self, x, z, y=None):
        """The scan's own ground under a spot, below height y: the low points there."""
        near = .6; k = (np.hypot(self.q[:, 0] - x, self.q[:, 2] - z) < near) & (self.solid > .5) & (self.size < .5)
        if y is not None: k &= (self.q[:, 1] < y - .4) & (self.q[:, 1] > y - 3)
        return float(np.percentile(self.q[k, 1], 10)) if k.sum() > 25 else None


def raws():
    """{(place id, date): folder of Luma's files}. Only the titles are taken from that private list."""
    out = {}
    for r in load(os.path.join(WORK, "studio", "public", "rawRequest.json"))["response"] + load(os.path.join(ROOT, "pipeline", "own_scans.json")): out.setdefault((called(r["title"]), r["date"]), []).append(r["uuid"])
    return out


# Ways that were chosen by looking, where the numbers do not see what is wrong: {id: {path, seat it was read in, why, sure, middle?}}.
# A lens, blur or fog of its own stays with it, and film.py leaves it as it is. They only say how it goes. What Dan saves in the studio still wins over them.
BY_EYE = load(os.path.join(HERE, "by_eye.json")).get("places", {})
def by_eye(id, seat):
    """(points, what is looked at from each, the middle if that was wrong too), on the scan as it stands now."""
    h = BY_EYE[id]; q = P.seated({"path": h["path"], **({"sphere": {"c": h["middle"], "r": 1}} if "middle" in h else {})}, h["seat"], seat); p = q["path"]
    return np.array([p["in"], *p["via"], p["out"]], float), np.broadcast_to(np.array(p["look"], float), (2 + len(p["via"]), 3)).copy(), q.get("sphere", {}).get("c")


def told_by_eye(id, way, to):
    """What the board shows of such a way."""
    h = BY_EYE[id]; e, l = O.curve(way, to, 49); far = float(np.median(np.linalg.norm(e - l, axis=1))); one = bool(np.ptp(to, axis=0).max() < .1 * far); deg = O.degrees(way, to) if one else 0
    size = f"{far:.0f} m" if far >= 2 else f"{far * 100:.0f} cm"; return {"kind": "along" if deg < 30 else "round" if deg >= 180 else "part", "degrees": round(deg), "sure": h.get("sure", .85), "why": (f"Goes {deg:.0f} degrees round it, from about {size}. " if deg >= 30 else "") + h["why"]}


# Sides that look fine in numbers and bad in the pictures, (from, to) in degrees from south over east, and how much nearer it should go.
NEVER = {
    "drone-0015": ([(-160, 20)], 1),                 # the sea turned into clouds of colour
    "luma-as-eiras-pilgrim-statue": ([(15, 165)], 1),   # a dark wall
    "luma-fisherman-caminha": ([(-45, 45)], 1),      # parked cars
    "luma-memorial": ([], .62),                      # leaves hang in front of it further out
    "luma-memory-grave": ([(-90, 45)], 1),           # bushes
    "luma-wooden-statues": ([(-130, -60)], 1),       # bushes
    "luma-fisterra-way-sunrise": ([(30, 110)], 1),   # bushes hide the benches
    "luma-gallego-boats": ([(-140, -70)], 1),        # the other boat
}
RAW = {}
def poses(p):
    if not RAW: RAW.update(raws())
    f = [q for u in RAW.get((p["id"], p["date"]), []) if os.path.exists(q := os.path.join(WORK, "luma-raw", "all", u, "sfm_poses.json"))]
    if len(f) != 1: raise ValueError("Luma's camera positions are missing or not clear")
    return f[0]


def smooth(a, w):
    return ndimage.gaussian_filter1d(np.asarray(a, float), w, axis=0, mode="nearest")


def inside(ring, spot):
    """Whether a spot lies within an outline."""
    a, b = np.asarray(ring), np.roll(ring, -1, 0); k = (a[:, 1] > spot[1]) != (b[:, 1] > spot[1]); a, b = a[k], b[k]
    return bool(((b[:, 0] - a[:, 0]) * (spot[1] - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0] > spot[0]).sum() % 2)


def stood(v):
    """Where Dan was while recording: the spot near which most pictures were taken. Not one where the phone was held out over the thing."""
    e = v.eye[:, [0, 2]]; d = np.hypot(*(e[:, None] - e[None]).transpose(2, 0, 1)); near = max(.35, min(1.2, .25 * float(np.median(np.hypot(*(e - np.median(e, 0)).T)))))
    f = v.p["stand"]["focus"]; far = np.hypot(e[:, 0] - f[0], e[:, 1] - f[2]); k = np.exp(-(d / near) ** 2 / 2).sum(1) * (far >= np.percentile(far, 45)); i = int(k.argmax()); q = v.eye[i]
    # The phone is held a metre to a bit over two above the feet; a table or a bush below it is not the ground.
    # Held lower or higher than that counts only where the ground all around is just as low.
    g = v.ground(q[0], q[2], q[1]); fine = g is not None and 1 < q[1] - g < 2.2
    if not fine:
        k = (np.hypot(v.q[:, 0] - q[0], v.q[:, 2] - q[2]) < 2.5) & (v.solid > .5) & (v.size < .5) & (v.q[:, 1] < q[1] - .3) & (v.q[:, 1] > q[1] - 3)
        if k.sum() > 100:
            low = float(np.percentile(v.q[k, 1], 10)); fine = .4 < q[1] - low < 2.9 and (g is None or abs(g - low) < .35 or q[1] - g < 1)
            if fine: g = low
    return np.array([q[0], g if fine else q[1] - 1.45, q[2]]), float((d[i] < 1.5).mean()), fine


def phone_seen(v, look):
    """Directions from the look point to the phone, of the pictures that show it."""
    d = v.eye - look; far = np.linalg.norm(d, axis=1); ok = (-(d * v.to).sum(1) / np.maximum(far, 1e-6)) > .75
    return np.arctan2(d[:, 0], d[:, 2])[ok], far, ok


def free(v, eye, look, edge):
    """Share of the lines from the eye to the thing filmed that nothing stands in: the scan's own points, and the map's houses."""
    tall = v.p["stand"]["tall"]; a = math.atan2(eye[0] - look[0], eye[2] - look[2]); side = np.array([math.cos(a), 0, -math.sin(a)]); w = min(.35 * v.p["stand"]["across"], .8 * edge)
    q = np.array([look + side * s * w + (0, h * tall, 0) for s in (-1, -.5, 0, .5, 1) for h in (-.15, .1, .35)]); t = np.linspace(.03, .97, 60); d = q - eye
    r = eye + t[None, :, None] * d[:, None]; own = np.hypot(r[..., 0] - look[0], r[..., 2] - look[2]) < edge * .75
    return float(1 - ((v.solid_at(r) | (r[..., 1] < v.at(v.roofs, r) - .2)) & ~own).any(1).mean())


ROWS, COLS = 18, 32
def picture_of(v, eye, look, far):
    """A rough picture as the site would show it: the shares of it that things standing in front take up, that are a blur, that show the
    scan at all, and how much of the subject itself is hidden. The middle counts most, because an upright phone shows only that. far: how far away the subject is."""
    q, solid, size = v.seen_; go = look - eye; go = go / np.linalg.norm(go); right = np.cross(go, (0, 1, 0)); right /= np.linalg.norm(right); up = np.cross(right, go); d = q - eye; z = d @ go; k = z > .02 * far
    half = math.tan(math.radians(L.lens(L.DESK)) / 2); z, solid, size = z[k], solid[k], size[k]; x, y = d[k] @ right / z / half, d[k] @ up / z / half; s = 1.2 * size / z / half   # half the height of the picture is 1
    k = (abs(x) < L.DESK + 2 * s) & (abs(y) < 1 + 2 * s); x, y, z, s, solid = x[k], y[k], z[k], s[k], solid[k]; cell = 2 / ROWS
    depth = np.clip((np.log(z / (.06 * far)) * 5).astype(int), 0, 23); total, blur = np.zeros((2, 24 * ROWS * COLS)); big, vast = s > .05, s > .6; X, Y = np.meshgrid((np.arange(COLS) + .5) * cell - L.DESK, 1 - (np.arange(ROWS) + .5) * cell); big &= ~vast
    def lay(x, y, s, solid, depth, steps):
        u = np.linspace(-1.5, 1.5, steps) if steps > 1 else np.zeros(1); du, dv = np.meshgrid(u, u); w = np.exp(-(du ** 2 + dv ** 2)).ravel(); w = w / w.sum() * math.pi / cell ** 2
        i = ((x[:, None] + s[:, None] * du.ravel() + L.DESK) / (2 * L.DESK) * COLS).astype(int); j = ((1 - y[:, None] - s[:, None] * dv.ravel()) / cell).astype(int); ok = (i >= 0) & (i < COLS) & (j >= 0) & (j < ROWS)
        a = np.minimum((solid * s ** 2)[:, None] * w, 2); return np.bincount((depth[:, None] * ROWS * COLS + j * COLS + i)[ok], a[ok], 24 * ROWS * COLS)
    small = ~big & ~vast; total += lay(x[small], y[small], s[small], solid[small], depth[small], 1)
    def over(k): return np.minimum(-np.log(1 - np.minimum(solid[k], .97)), 4)[:, None] * np.exp(-((X.ravel() - x[k][:, None]) ** 2 + (Y.ravel() - y[k][:, None]) ** 2) / (2 * (s[k][:, None] / 1.2) ** 2))   # larger than the cells: laid over all of them
    if vast.any():
        for n, row in zip(depth[vast], over(vast)): total[n * ROWS * COLS:(n + 1) * ROWS * COLS] += row; blur[n * ROWS * COLS:(n + 1) * ROWS * COLS] += row
    if big.any(): b = lay(x[big], y[big], s[big], solid[big], depth[big], 9); total += b; blur += b
    total, blur = total.reshape(24, -1), blur.reshape(24, -1); a = 1 - np.exp(-total); left = np.vstack([np.ones(a.shape[1]), np.cumprod(1 - a, 0)[:-1]]); seen = a * left
    near = .06 * far * np.exp((np.arange(24) + 1) / 5) < .55 * far; at = np.tile(1 - .7 * abs((np.arange(COLS) + .5) / COLS * 2 - 1), ROWS); at /= at.sum(); low = np.repeat(np.arange(ROWS) < .7 * ROWS, COLS)   # the ground at one's feet is no hindrance
    st = v.p["stand"]; w, h = .5 * st["across"] / far / half, .5 * st["tall"] / far / half; before = z < far - min(.6 * st["across"], .5 * far); veil = np.zeros(ROWS * COLS)
    if (before & vast).any(): veil += over(before & vast).sum(0)
    for k, n in ((before & ~big & ~vast, 1), (before & big, 9)):
        if k.any(): veil += lay(x[k], y[k], s[k], solid[k], np.zeros(k.sum(), int), n)[:ROWS * COLS]
    box = ((abs(X) < max(w, .6 * cell)) & (abs(Y) < max(h, .6 * cell))).ravel(); hidden = float((1 - np.exp(-veil))[box].mean())
    return float((seen[near].sum(0) * low) @ at), float((seen * blur / np.maximum(total, 1e-9)).sum(0) @ at), float(seen.sum(0) @ at), hidden


def judged(v, rows, sphere, inside=False, most=70):
    """The best of the ways, after a look at the pictures along the most promising ones."""
    rows = sorted(rows, key=lambda q: -q[0]); out, had = [], []
    for score, p, more in rows:
        if any(np.linalg.norm(p - q, axis=1).max() < .12 * np.linalg.norm(p[2] - sphere) for q in had): continue
        had.append(p); base = score
        # In a room or an alley also with a look along the way, as the phone looked there.
        for p, more in ([gaze(v, p, more, sphere), gaze(v, p, more, sphere, True)] if inside else [(p, more)]):
            look = np.array(more["look"]) if "look" in more else np.tile(sphere, (5, 1)); score = base
            got = np.array([picture_of(v, e, t, np.linalg.norm(t - e)) for e, t in zip(p, look)]); front, blur, filled, hid = got.T
            if inside: score -= 1.6 * max(0, 1 - np.linalg.norm(p - sphere, axis=1).min() / min(.9 * v.p["stand"]["across"], float(np.median(np.linalg.norm(v.eye - sphere, axis=1)))))   # so near that hardly anything of it fits into the picture
            if "look" in more: d = look - p; d /= np.linalg.norm(d, axis=1)[:, None]; hid = np.zeros(5); score -= .3 + max(0, np.degrees(np.arccos(np.clip((d[1:] * d[:-1]).sum(1), -1, 1))).sum() - 60) / 60
            score += (-1 if inside else -2.5) * hid.mean() - (.6 if inside else 1.5) * hid.max() - 2.2 * front.mean() - 1.5 * front.max() - 1.6 * blur.mean() - (1.8 if inside else .8) * blur.max() + (1.2 * filled.mean() + 2.4 * min(.6, filled.min()) if inside else blur.mean() + .3 * blur.max() - max(0, more["beside"] - 30) / 20 - 1.5 * max(0, more["pitch"] - v.p["stand"].get("pitch", .24) - .05))
            out.append((score, p, {**more, "front": float(front.max()), "blur": float(blur.max()), "filled": float(filled.min()), "hidden": float(hid.max())}))
        if len(had) >= most: break
    return max(out, key=lambda q: q[0])


def worse(m):
    """How bad the pictures along a way are, for comparing ways of different kinds."""
    return 2 * m["hidden"] + 2 * m["front"] + 1.5 * m["blur"] - 1.2 * m["filled"]


def around(v, sphere, room=False):
    """The way round a scan, as far as it was filmed (orbit.py). Where there is none: why."""
    ring, got = O.phone(v, sphere, sys.modules[__name__], room, (v.p.get("scene", {}).get("limits") or {}).get("yaw"), *NEVER.get(v.p["id"], ()))
    if not got: return O.why_not(ring)
    way, more = got[0], O.told(ring, *got, room=room); e = O.curve(way, ring.look, 25)[0]; m = [ring.memo[k] for q in e if (k := tuple(np.round(q / ring.size * 40).astype(int))) in ring.memo]; free_ = [q["free"] for q in m]
    return got[1][0], way, {"told": more, "aim": ring.aim_, "seen": float(np.mean(free_)), "worst": float(min(free_)), "clear": float(min(q["clear"] for q in m)), "touches": float(np.mean(v.solid_at(e, 0))), "beside": float(max(q["beside"] for q in m)), "walks": way_fits(way, v.route, v.x, v.z, v.s, 0),
        "span": got[1][3], "pitch": float(O.polar(way[2], ring.look)[1]), "front": float(max(q["picture"][0] for q in m)), "blur": float(max(q["picture"][1] for q in m)), "filled": float(min(q["picture"][2] for q in m)), "hidden": float(max(q["picture"][3] for q in m))}


def looked(v):
    """What the middle of each picture shows: the first solid thing in front of the phone."""
    t = np.arange(.6, 14, v.fine * .7); q = v.eye[:, None] + t[None, :, None] * v.to[:, None]; full = v.solid_at(q); i = full.argmax(1); ok = full.any(1)
    return q[np.arange(len(q)), i][ok]


def carried(v, sphere, size):
    """The way through a room: a piece of the way the phone really went, evened out."""
    e, to = smooth(v.eye, 5), smooth(v.to, 6); to /= np.linalg.norm(to, axis=1)[:, None]; n = len(e); size = min(size, v.p["stand"]["edge"], 10); rows = []   # in a church too a few metres are enough
    beside = lambda c: min(float(np.linalg.norm(c[:, None] - v.eye[None], axis=2).min(1).max()), 9)
    for m in sorted({int(n * f) for f in (.06, .1, .2, .3, .45, .6)} - {0, 1, 2, 3, 4, 5}):
        for a in range(0, n - m + 1, max(1, n // 40)):
            q, d = e[a:a + m], to[a:a + m]; step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; long = step[-1]; net = np.linalg.norm(q[-1] - q[0])
            if long < .25 * size: continue
            if net < .3 * size: continue
            # One bend at most: people sway and turn back, the camera should not.
            u = step / long; p = np.stack([np.polyval(np.polyfit(u, q[:, i], 2), np.linspace(.03, .97, 5)) for i in range(3)], 1); c = curve(p, 9)
            v3 = sphere - c; far = np.linalg.norm(v3, axis=1); faces = float(((sphere - q) * d).sum(1).mean() / max(1e-6, np.linalg.norm(sphere - q, axis=1).mean())); view = np.mean([free(v, x, sphere, size) for x in c[::2]])
            off = beside(c)
            az = np.unwrap(np.arctan2(-v3[:, 0], -v3[:, 2])); swing = np.degrees(np.ptp(az))
            score = .9 * faces + .8 * view + .5 * net / long + .4 * min(1, net / (.9 * size)) - .8 * (far.min() < .45 * size) - .006 * max(0, swing - 90) - .8 * off / (.3 * size) - 2 * np.mean(v.solid_at(c, 0)) - np.mean(v.solid_at(c, 1))
            rows.append((score, p, {"seen": float(view), "worst": float(view), "clear": None, "touches": float(np.mean(v.solid_at(c, 0))), "beside": 0., "faces": faces, "walks": way_fits(p, v.route, v.x, v.z, v.s, 0), "span": float(swing), "pitch": 0., "fromPhone": float(off)}))
    # Or a calm piece of the circle they went round the thing, as far off and as high as the phone was there.
    d = v.eye - sphere; far = np.linalg.norm(d, axis=1); a_, up = np.arctan2(d[:, 0], d[:, 2]), np.arcsin(d[:, 1] / np.maximum(far, 1e-6)); face = -(d * v.to).sum(1) / np.maximum(far, 1e-6) > .6
    for az in np.radians(np.arange(0, 360, 15)):
        near = face & (np.abs(np.arctan2(np.sin(a_ - az), np.cos(a_ - az))) < .6)
        if near.sum() < 8: continue
        for share in (50, 70, 90):
            dist = float(np.percentile(far[near], share)); pitch = clamp(float(np.median(up[near])), -.05, .6)
            for span in np.radians((30, 40, 60, 80)):
                p = np.array([sphere + toward(az + f * span, pitch) * dist for f in (-.5, -.25, 0, .25, .5)]); c = curve(p, 9); view = np.mean([free(v, x, sphere, size) for x in c[::2]]); off = beside(c); touch = np.mean(v.solid_at(c, 0)); net = np.linalg.norm(p[-1] - p[0])
                if off > .45 + .03 * size: continue          # there may be a wall between
                score = .9 + .8 * view + .5 + .4 * min(1, net / (.9 * size)) - .8 * (dist < .45 * size) - .8 * off / (.3 * size) - 2 * touch - np.mean(v.solid_at(c, 1))
                rows.append((score, p, {"seen": float(view), "worst": float(view), "clear": None, "touches": float(touch), "beside": 0., "faces": 1., "walks": way_fits(p, v.route, v.x, v.z, v.s, 0), "span": math.degrees(span), "pitch": pitch, "fromPhone": float(off)}))
    if not rows: raise ValueError("the phone hardly moved in this room")
    # Not where nothing of it is shown any more.
    st = v.p["stand"]; far = lambda p: float(np.hypot(p[:, 0] - st["focus"][0], p[:, 2] - st["focus"][2]).max()); rows = [q for q in rows if far(q[1]) < max(1.15 * v.shown(), st["edge"] + 2)] or rows
    # Between two pieces of the way that was walked there may be a wall or a pillar.
    rows = [q for q in rows if q[2]["fromPhone"] < 1] or rows
    v.ways = (e, to, size)
    return judged(v, rows, sphere, True, 110)


def gaze(v, p, more, sphere, along=False):
    """Which way round a way through a room goes, and where one looks along it."""
    e, to, size = v.ways; more = dict(more)
    if more["walks"] < 0: p = p[::-1]; more["walks"] *= -1
    if along or np.linalg.norm(curve(p) - sphere, axis=1).min() < .4 * size:
        # It leads past the middle itself: looking at that, the camera would whip round. It looks where the phone looked there.
        w = np.exp(-(np.linalg.norm(p[:, None] - e[None], axis=2) / (.35 * size)) ** 2); d = (w[..., None] * to[None]).sum(1); d = smooth(d / np.linalg.norm(d, axis=1)[:, None], 1); go = p[-1] - p[0]
        if (d @ go).mean() < -.3 * np.linalg.norm(go): p, d = p[::-1], d[::-1]; more["walks"] *= -1     # never backwards
        more["look"] = p + d / np.linalg.norm(d, axis=1)[:, None] * .8 * size
    return p, more


# ---------- looking for what is there
def scenes_of(id):
    return load(os.path.join(NIGHT, "identify", "places", id + ".json"))


def fog_of(id):
    """(0 to 1, where from, how sure). Mist is only given where the recording shows it."""
    j = scenes_of(id); h = j.get("suggest", {}).get("scene.look.haze") or j.get("waiting", {}).get("scene.look.haze")
    if h: return round(float(h["value"]), 2), "identify: " + h["source"].split(";")[0], .8 if h["sure"] == "measured" else .5
    light = load(os.path.join(NIGHT, "ready", "details", id + ".json")); light = light.get("light") or light.get("details", {}).get("light") or {}; mist = light.get("mist") or 0
    if light.get("value") == "mist": return round(.45 * mist, 2), f"details: mist in {mist:.0%} of the pictures; how thick was not measured yet", .4
    if light.get("value") == "inside": return 0, "a room", .95
    return 0, f"details: {light['value']}, no mist" if light.get("value") else "nothing says there was mist", .85 if light.get("value") else .6


def water_of(id):
    """What there is to say about water. The file of the water builder (data/water.json) is what the site draws, so nothing is written twice."""
    drawn = load(os.path.join(ROOT, "site", "public", "data", "water.json")).get("places", {}).get(id); drawn = drawn if isinstance(drawn, list) else (drawn or {}).get("waters") or (drawn or {}).get("water") or []
    j = scenes_of(id); w = j.get("suggest", {}).get("scene.water") or j.get("waiting", {}).get("scene.water")
    if drawn: return None, f"data/water.json: {', '.join(q['kind'] + ('' if q.get('on', True) else ' (switched off)') for q in drawn)}", .8, []
    if not w: return None, "none found", .8, []
    ask = [i.get("ask") for i in w.get("items", []) if i.get("ask")]; sure = [q for q, i in zip(w["value"], w.get("items", [])) if i.get("sure") == "measured" and "All of it lies outside" not in str(i.get("ask"))]
    if sure: return [{**q, "on": True} for q in sure], "identify, " + w["source"], .7, ask
    return None, "identify found " + ", ".join(q["kind"] for q in w["value"]) + ", not sure enough or outside of what is shown", .4, ask


# ---------- drone scans
def drone(id, world):
    v = W.Scan(id, world); p = v.place; v.s = world.route.nearest(v.x, v.z, p.get("stage")); s = W.subject(v, p.get("name", id)); film = W.filmed(v, s); doubts = []
    if film["n"] < 12: raise ValueError(f"only {film['n']} photos show the subject")
    v.s = world.route.nearest(v.x + s["mid"][0], v.z + s["mid"][1], p.get("stage")); s["grid"] = W.grid(v, s)
    was = load(os.path.join(NIGHT, "ready", "view", id + ".json")); quality = W.shown(v, s, film); tall = s["top"] - s["foot"]; look = np.array([s["mid"][0], s["foot"] + clamp(.4 * tall, 3, 12), s["mid"][1]])
    if was.get("walk"): w = was["walk"]["value"]; az0, dist0, reach = w["azimuth"], w["distance"]["desk"], was["circle"]["value"]["reach"]
    else: b, _, _ = W.best_side(v, s, film, world, None); az0, dist0, reach = b["az"], b["dist"][0], b["edge"]
    own = v.own.get("view", {}); hand = own.get("azimuth")
    v.settle(v.height((s["mid"][0], s["foot"], s["mid"][1]), reach)); surf = v.surface(s["mid"], reach); fat = ndimage.maximum_filter(surf, 5); route = world.route; off = float(np.hypot(*(route.at(v.s) - (v.x + s["mid"][0], v.z + s["mid"][1])))); memo = {}
    course = route.course(v.s)
    def eye(q):   # hidden, metres above ground and roofs, degrees beside a photo
        key = tuple(np.round(q, 1))
        if key not in memo:
            d = q - look; far = float(np.linalg.norm(d)); a, up = math.atan2(d[0], d[2]), math.asin(d[1] / far)
            memo[key] = W.hidden(v, surf, s, q, W.samples(s, q)), float(q[1] - fat[v.cell(q[0], q[2])]), W.seen_from(film, a, up)
        return memo[key]
    k = np.hypot(v.p[:, 0] - look[0], v.p[:, 2] - look[2]) < reach; eyes = types.SimpleNamespace(seen_=O.some(v.p[k], v.solid[k], v.size[k]), p={"stand": {"across": 2 * s["radius"], "tall": tall}})
    if id in BY_EYE:
        way, to, _ = by_eye(id, v.r["transform"]); told = told_by_eye(id, way, to); got = way, (0, 0, 0, told["degrees"]); doubts.append("The way was chosen by looking at the pictures.")
    else: ring, got = O.drone(look, eye, film, dist0, max(2.2 * s["radius"], 1.6 * tall), s["kind"] == "ground", course, route.heading(v.s, 60), hand if hand is not None else az0, lambda q: picture_of(eyes, q, look, float(np.linalg.norm(q - look))), NEVER.get(id, ((),))[0])
    if not got: raise ValueError("nothing was filmed from a height the walk can use")
    way = got[0]; more = seen_along(way, look, eye, route, v, got) | {"told": told if id in BY_EYE else O.told(ring, *got, by_drone=True)} | ({"aim": to[0]} if id in BY_EYE else {}); more["nearestPhoto"] = float(np.median(np.linalg.norm(O.curve(way, look, 9)[0][:, None] - v.eye[None], axis=2).min(1)))
    at, how, sure, why = seen_by_drone(v, s, world, doubts)
    if not v.trained: doubts.append("Not trained yet: worked out from the points of the line-up, to be done again after the training.")
    if s["sure"] == "guess": doubts.append("It is not clear what was filmed: check the middle.")
    if quality < 15: doubts.append("Hardly any closed ground, so the radius is a guess.")
    rings = scenes_of(id).get("quality", {}).get("rings", {})
    if rings.get("whole") and rings["whole"] < .75 * reach:
        # It falls apart before the circle ends. The subject itself always stays.
        r = max(min(reach, rings.get("last") or reach), 1.2 * s["radius"]); doubts.append(f"Sharp only up to {rings['whole']:.0f} m, in pieces from {rings.get('last') or 0:.0f} m; the circle of night/ready is {reach:.0f} m."); reach = min(reach, r)
    t = v.r["transform"]
    return {"v": v, "look": look, "r": reach, "way": way, "more": more, "me": (at, how, sure, why), "seat": {"rotation": t["rotation"], "scale": t.get("scale", 1), "offset": t["offset"]}, "doubts": doubts, "real": v.eye,
            "from": {"sphere": f"middle: {s['source']}; radius: the circle of night/ready ({'splat' if v.trained else 'line-up'}), good to {quality:.0f} m", "path": f"directions of {film['n']} photos of it, at the distance worked out by night/ready ({dist0:.0f} m)" + ("; near the view chosen by hand" if hand is not None else "")},
            "sure": {"sphere": .8 if s["sure"] == "measured" and v.trained else .5, "path": more["told"]["sure"]}, "route": route, "x": v.x, "z": v.z, "homes": [h[0] - (v.x, v.z) for h in v.houses], "pts": (v.p, v.rgb, v.solid, v.size), "ground": lambda x, z: v.foot(x, z), "land": lambda x, z: v.land[v.cell(x, z)]}


def seen_along(way, look, eye, route, v, got):
    """What the drone saw of the way, for the doubts."""
    hid, clear, deg = np.array([eye(q) for q in O.curve(way, look, 25)[0]]).T
    return {"seen": 1 - float(hid.mean()), "worst": 1 - float(hid.max()), "clear": float(clear.min()), "beside": float(deg.max()), "walks": way_fits(way, route, v.x, v.z, v.s, 0), "span": got[1][3], "pitch": float(O.polar(way[2], look)[1])}


def seen_by_drone(v, s, world, doubts):
    """Where Dan was while the drone flew: found in its pictures, on the recorded walk, or only a guess below its lowest picture."""
    m = load(os.path.join(WORK, "me", "me.json")).get(v.id[-4:], {}); q = m.get("position")
    if q and str(m.get("model", "")).replace("\\", "/").split("/prep/")[-1].startswith(v.id):
        at = v.M @ np.array(q, float) * v.r["transform"].get("scale", 1) + v.off
        # Is it still the same line-up? Then the picture it was seen in stands as far away as it did.
        if m.get("best") and m.get("distanceToDrone"):
            i = next((i for i, n in enumerate(v.names) if n.replace("\\", "/").rsplit(".", 1)[0].endswith(m["best"])), None)
            if i is not None:
                far = float(np.linalg.norm(v.eye[i] - at)); 
                if abs(far - m["distanceToDrone"]) > 3: doubts.append(f"me.json says Dan was {m['distanceToDrone']} m from the drone, here it is {far:.1f} m: the photos were lined up anew.")
        if m["status"] == "seen": return at, "seen", {"high": .9, "medium": .65}.get(m.get("confidence"), .5), f"me.json: {m.get('where')}, within {m.get('within')} m, not confirmed by Dan"
        doubts.append(f"Where Dan stood is only known from the recorded walk, within {m.get('within')} m."); at[1] = v.foot(at[0], at[2])
        return at, "guess", .3, f"me.json: the recorded walk at that time, within {m.get('within')} m"
    i = int(v.eye[:, 1].argmin()); low = v.eye[i]; high = float(low[1] - v.foot(low[0], low[2])); near = world.route.at(world.route.closest(v.x + low[0], v.z + low[2], v.s, 2000)[0]) - (v.x, v.z); far = float(np.hypot(*(near - low[[0, 2]])))
    # From high up the drone may be anywhere: then the walk, if it passes here, is the better guess.
    use = near if high > 15 and far < 150 else low[[0, 2]]; doubts.append(f"Dan was not found in the pictures; the drone never came below {high:.0f} m. The spot is a guess.")
    return np.array([use[0], v.foot(*use), use[1]]), "guess", round(clamp(.4 - high / 100, .1, .35), 2), f"a guess: {'the walk next to' if use is near else 'below'} the lowest picture ({high:.0f} m up)"


# ---------- a phone scan
def phone(p, world, had=None):
    v = Phone(p, world.route); st = p["stand"]; doubts = []; look = np.array(st["focus"], float); room = p.get("scene", {}).get("setting") == "indoor"; r = v.shown(); inside = False
    if room: w = (st.get("wide") or {}).get("close", 0); r = max(r, *(w if isinstance(w, list) else [w]))
    at, share, stands = stood(v); seen, far, ok = phone_seen(v, look); moved = False
    middles = [look]
    if room and ok.mean() < .35:
        # What was chosen as the middle is not what the phone looked at: then perhaps the middle of that, as far as it is shown.
        hit = looked(v); hit = hit[np.hypot(hit[:, 0] - look[0], hit[:, 2] - look[2]) < .8 * r]
        if len(hit) > 15: middles.append(np.median(hit, 0))
        for step in (.35, .65):
            if len(middles) > 1: middles.append(look + step * (middles[1] - look))
    if had:
        # Only the way anew: middle and size stay as they were found, and so does the way where there is none round it.
        look = np.array(had["sphere"]["c"], float); r = had["sphere"]["r"]; seen, far, ok = phone_seen(v, look); q = had["path"]; way = np.array([q["in"], *q["via"], q["out"]], float); inside = True
        more = {"seen": float(np.mean([free(v, e, look, st["edge"]) for e in way])), "beside": 0., "walks": way_fits(way, v.route, v.x, v.z, v.s, 0), "clear": None, "touches": 0., "worst": 0., "pitch": 0.}
        if isinstance(q["look"][0], list): more["look"] = np.array(q["look"], float)
    elif room:
        # The one that gives the best pictures.
        found = [(*carried(v, m, r), m) for m in middles]; score, way, more, look = min(found, key=lambda q: worse(q[2]) - .4 * q[0] + (.35 if q[3] is not look else 0)); seen, far, ok = phone_seen(v, look); moved = look is not middles[0]; inside = True
    hand = p["id"] in BY_EYE; ring = "" if hand else around(v, look, room)
    if not isinstance(ring, str) and not hand: score, way, more = ring; inside = room
    elif not had and not room and not hand:
        # Between walls or hedges there is no way round. Then it stays where the phone was carried.
        score, way, more = carried(v, look, r); inside = True
    if hand:
        way, to, mid = by_eye(p["id"], p["transform"]); inside = True
        if mid: look = np.array(mid, float); seen, far, ok = phone_seen(v, look)
        more = {"beside": 0., "clear": None, "touches": float(np.mean(v.solid_at(O.curve(way, to, 25)[0], 0))), "worst": 0., "pitch": float(O.polar(way[2], to[2])[1]), "told": told_by_eye(p["id"], way, to)}; more["span"] = more["told"]["degrees"]
        more.update({"look": to} if np.ptp(to, axis=0).max() > .01 else {"aim": to[0]}, walks=way_fits(way, v.route, v.x, v.z, v.s, 0), seen=float(np.mean([free(v, q, t, st["edge"]) for q, t in zip(way, to)]))); doubts.append("The way was chosen by looking at the pictures.")
    if "told" not in more:
        to = more.get("look", np.broadcast_to(look, (5, 3))); g = to[[0, -1]] - way[[0, -1]]; deg = math.degrees(abs(O.turn(*np.arctan2(g[:, 0], g[:, 2])))); more["span"] = deg
        more["told"] = {"kind": "along", "degrees": round(deg), "sure": round(clamp(.35 + .4 * more["seen"], .3, .75), 2), "why": f"No way round it: {ring}. It goes calmly along where the phone was carried."}
    if inside: r = max(r, 1.08 * float(np.linalg.norm(way - look, axis=1).max()))
    if ok.mean() < .3: doubts.append(f"Only {ok.mean():.0%} of the pictures look at the middle: the phone looked around from inside.")
    if share < .2: doubts.append(f"The phone kept moving: only {share:.0%} of the pictures were taken within 1.5 m of this spot.")
    c = O.curve(way, more.get("look", more.get("aim", look)), 17)[0]; more["nearestPhoto"] = float(np.median(np.linalg.norm(c[:, None] - v.eye[None], axis=2).min(1)))
    return {"v": v, "look": look, "r": r, "way": way, "more": more, "me": (at, "recording", (.95 if stands else .85) - (.1 if share < .2 else 0), f"the recorded phone, {share:.0%} of the pictures from within 1.5 m; feet {'on the ground of the scan' if stands else '1.45 m below the phone'}"),
            "seat": {k: p["transform"][k] for k in ("rotation", "scale", "offset")}, "doubts": doubts, "real": v.eye,
            "from": {"sphere": "what the phone looked at, the first thing in the middle of each picture" if moved else "stand.focus; radius: " + ("stand.wide.close, a room" if room else "stand.wide.r, the furthest side" if r > st["edge"] else "stand.edge"), "path": "chosen by looking at the pictures (by_eye.json)" if hand else "the way the phone was carried, evened out" if inside else f"sides the phone filmed ({ok.sum()} pictures look at it), further out so that it is seen standing in the map"},
            "sure": {"sphere": .85, "path": more["told"]["sure"]}, "route": v.route, "x": v.x, "z": v.z, "homes": v.homes, "pts": (v.q, v.rgb, v.solid, v.size), "ground": None, "land": lambda x, z: v.at(v.land, np.stack([x, np.zeros_like(x), z], -1))}


# ---------- one scan
def journeys():
    """The phone scans as they stand now, with how far they are shown (stand.wide; until the branch bubble is merged, from there)."""
    J = load(os.path.join(ROOT, "site", "public", "data", "journey.json")); stands = load(phones_of())
    for p in J["places"]:
        if p["id"] in stands and p.get("stand"):
            w = dict(stands[p["id"]]); yaw, steep = w.pop("turn", None), w.pop("steep", None); lie = w.pop("lie", None); p["stand"] = {**p["stand"], **w}
            if lie: p.setdefault("scene", {})["shift"] = {**lie, **p.get("scene", {}).get("shift", {})}
            lim = p.setdefault("scene", {}).setdefault("limits", {})
            if yaw: lim.setdefault("yaw", yaw)
            if steep is not None: lim.setdefault("pitch", [.04, min(1.35, max(steep + .26, w.get("pitch", .24)))])
    return J


def stamp(id, place):
    """Of what is in the files, not of when they were written: the identify job writes all of its files again."""
    def bare(q): return {k: bare(v) for k, v in q.items() if k not in ("made", "seconds", "steps")} if isinstance(q, dict) else [bare(v) for v in q] if isinstance(q, list) else int(q) if isinstance(q, float) and q == int(q) else q
    def of_file(f): return hashlib.file_digest(open(f, "rb"), "sha1").hexdigest() if hasattr(hashlib, "file_digest") else hashlib.sha1(open(f, "rb").read()).hexdigest()
    scan = os.path.join(WORK, "prep", "splats", id + ".spz"); f = [bare(load(os.path.join(NIGHT, "identify", "places", id + ".json"))), of_file(scan) if os.path.exists(scan) else 0]
    if id.startswith("drone-"): f += [load(os.path.join(WORK, "me", "me.json")).get(id[-4:])] + [bare(load(q)) for q in (os.path.join(NIGHT, "ready", "view", id + ".json"), os.path.join(NIGHT, "ready", "align", id + ".json"), os.path.join(WORK, "prep", id, "lineup.json"))]; more = BY_EYE.get(id)
    else: more = [place.get(k) for k in ("transform", "stand", "position")] + [{k: v for k, v in place.get("scene", {}).items() if k not in ("sphere", "path", "me", "fog", "water")}] + [BY_EYE.get(id), NEVER.get(id)]   # not what this file wrote itself
    return hashlib.sha1(json.dumps([VERSION, f, bare(more)], sort_keys=True).encode()).hexdigest()[:12]


def one(id, ways=False):
    """Works out one scan and writes parts/<id>.json and pictures/<id>.jpg. ways: only the way anew, the rest as it is in simple.json."""
    W.low(); t = time.time(); world = W.World(); J = journeys(); place = next(p for p in J["places"] if p["id"] == id)
    was = load(FILE)["places"].get(id) if ways else None; had = was and P.seated(was["scene"], was["seat"], place["transform"]) if not id.startswith("drone-") else None
    d = drone(id, world) if id.startswith("drone-") else phone(place, world, had); at, how, sure, why = d["me"]; m = d["more"]; doubts = d["doubts"]
    fog, fog_from, fog_sure = fog_of(id); water, water_from, water_sure, ask = water_of(id); w = d["way"]
    if id.startswith("drone") and any(inside(q, d["me"][0][[0, 2]]) for q in d.get("homes", [])): doubts.append("The spot where Dan stood falls into a house of the map: a courtyard, a roof, or a few metres off.")
    if m["seen"] < .7: doubts.append(f"{1 - m['seen']:.0%} of it is hidden from the way on average.")
    if m["beside"] > 30: doubts.append(f"Part of the way lies {m['beside']:.0f} degrees beside anything filmed.")
    if m["clear"] is not None and m["clear"] < (.3 if id.startswith("luma") else 2) and d["r"] > 1: doubts.append(f"The way comes within {m['clear']:.1f} m of ground or roofs.")
    if m.get("touches"): doubts.append(f"{m['touches']:.0%} of the way passes through points of the scan.")
    if m["walks"] < -.2: doubts.append("The way runs against the direction of the walk: the other side is not good enough.")
    fine = 3 if d["r"] < 2 else 2
    scene = {"sphere": {"c": r2(d["look"], fine), "r": r2(d["r"], fine)}, "path": {"in": r2(w[0], fine), "via": [r2(q, fine) for q in w[1:-1]], "out": r2(w[-1], fine), "look": [r2(q, fine) for q in m["look"]] if "look" in m else r2(m.get("aim", d["look"]), fine), **{k: q for k, q in BY_EYE.get(id, {}).get("path", {}).items() if k in ("lens", "blur", "fog")}}, "me": {"at": r2(at, fine), "from": how, "sure": round(sure, 2)}, "fog": fog}
    if water: scene["water"] = water
    if was: scene = {**(had or P.seated(was["scene"], was["seat"], d["seat"])), "path": scene["path"], **({"sphere": scene["sphere"]} if "middle" in BY_EYE.get(id, {}) else {})}
    out = {"id": id, "name": place["name"], "scene": scene, "seat": d["seat"], "way": m["told"], "stamp": stamp(id, place), "trained": getattr(d["v"], "trained", True), "seconds": 0,
           "from": {**d["from"], "me": why, "fog": fog_from, "water": water_from}, "sure": {**d["sure"], "me": sure, "fog": fog_sure, "water": water_sure}, "check": {k: r2(q) if q is not None else None for k, q in m.items() if k not in ("look", "told", "aim")}, "doubts": doubts, "ask": ask}
    picture(id, place["name"], d, scene, os.path.join(OUT, "pictures", id + ".jpg")); out["seconds"] = round(time.time() - t); W.put(os.path.join(OUT, "parts", id + ".json"), out)
    print(f"{id}: {m['told']['kind']} {m['told']['degrees']} deg, sure {m['told']['sure']}. {m['told']['why']} seen {m['seen']:.0%}, beside {m['beside']:.0f} deg, with the walk {m['walks']:.2f}, {out['seconds']} s" + "".join("\n    " + q for q in doubts), flush=True)


# ---------- pictures
INK, PAPER = (30, 34, 40), (250, 249, 246)
def font(n):
    try: return ImageFont.truetype("arial.ttf", n)
    except OSError: return ImageFont.load_default()


def picture(id, name, d, scene, to, size=400):
    """From above (north up) and from the side: the scan's points, sphere, way with its look point, Dan, and the real cameras."""
    pts, rgb, solid, big = d["pts"]; look, r = np.array(scene["sphere"]["c"]), scene["sphere"]["r"]; way = O.curve([scene["path"]["in"], *scene["path"]["via"], scene["path"]["out"]], scene["path"]["look"], 41)[0]; me = np.array(scene["me"]["at"])
    reach = max(1.12 * r if r < 3 * np.linalg.norm(way - look, axis=1).max() else 0, 1.12 * np.hypot(*(way - look)[:, [0, 2]].T).max(), min(1.1 * np.hypot(*(me - look)[[0, 2]]), 2.2 * r)); k = size / 2 / reach; im = Image.new("RGB", (2 * size + 6, size + 34), PAPER)
    mid = way[len(way) // 2] - look; a = math.atan2(mid[0], mid[2]); side = np.array([math.cos(a), 0, -math.sin(a)])   # the side view looks as the way's middle does
    ok = (np.hypot(*(pts - look)[:, [0, 2]].T) < reach * 1.45) & (solid > .4) & (big < max(.05 * reach, .3)); q, c = pts[ok] - look, rgb[ok]
    if len(q) > 260000: j = np.random.default_rng(1).choice(len(q), 260000, False); q, c = q[j], c[j]
    top = lambda p: (np.asarray(p)[..., [0, 2]] - look[[0, 2]]) * k + size / 2
    front = lambda p: np.stack([(np.asarray(p) - look) @ side * k + size / 2, size * .62 - (np.asarray(p)[..., 1] - look[1]) * k], -1)
    a_ = np.full((size, size, 3), 236, np.uint8); o = np.argsort(q[:, 1]); xy = (q[o][:, [0, 2]] * k + size / 2).astype(int); g = ((xy >= 0) & (xy < size)).all(1) ; a_[xy[g, 1], xy[g, 0]] = c[o][g] * 255
    b_ = np.full((size, size, 3), 236, np.uint8); inside = np.hypot(q[:, 0], q[:, 2]) < 1.05 * r; q2, c2 = q[inside], c[inside]; o = np.argsort(q2 @ np.array([math.sin(a), 0, math.cos(a)])); xy = np.stack([q2[o] @ side * k + size / 2, size * .62 - q2[o][:, 1] * k], 1).astype(int); g = ((xy >= 0) & (xy < size)).all(1); b_[xy[g, 1], xy[g, 0]] = c2[o][g] * 255
    for n, (arr, f) in enumerate(((a_, top), (b_, front))):
        pane = Image.fromarray(arr); dr = ImageDraw.Draw(pane); m = f(look)
        if n == 0:
            for h in d["homes"]: dr.polygon([tuple(f((x, 0, z))) for x, z in h], outline=(120, 90, 70))
            s = np.linspace(-3 * reach, 3 * reach, 60) + d["v"].s; line = d["route"].at(np.clip(s, 0, d["route"].length)) - (d["x"], d["z"]); L_ = [tuple(f((x, 0, z))) for x, z in line]; dr.line(L_, fill=(255, 255, 255), width=5); dr.line(L_, fill=(200, 120, 0), width=2)
            h = d["route"].heading(d["v"].s, 60); e = np.array([size - 40, 36.]); tip = e + h * 18; dr.line([tuple(e - h * 18), tuple(tip)], fill=(200, 120, 0), width=3); dr.ellipse([*(tip - 4), *(tip + 4)], fill=(200, 120, 0))
        else:
            u = np.linspace(-reach, reach, 80); xz = look + u[:, None] * side; dr.line([tuple(q) for q in f(np.stack([xz[:, 0], d["land"](xz[:, 0], xz[:, 2]), xz[:, 2]], 1))], fill=(90, 130, 70), width=2)
        for e in f(d["real"]): dr.point(tuple(e), fill=(90, 90, 200)); dr.point((e[0] + 1, e[1]), fill=(90, 90, 200))
        dr.ellipse([*(m - r * k), *(m + r * k)], outline=(0, 130, 160), width=2); w = f(way)
        for i in range(len(w) - 1): t = i / (len(w) - 2); dr.line([tuple(w[i]), tuple(w[i + 1])], fill=(int(30 + 200 * t), int(150 - 110 * t), 60), width=4)
        to_ = scene["path"]["look"]; to_ = to_ if isinstance(to_[0], list) else [to_] * 5
        for q, g in zip((scene["path"]["in"], *scene["path"]["via"], scene["path"]["out"]), to_): dr.line([tuple(f(q)), tuple(f(g))], fill=(170, 170, 170)); e = f(q); dr.ellipse([*(e - 3), *(e + 3)], fill=INK)
        e = w[0]; dr.text((e[0] + 6, e[1] - 6), "in", fill=(20, 110, 40), font=font(13)); e = w[-1]; dr.text((e[0] + 6, e[1] - 6), "out", fill=(190, 30, 40), font=font(13))
        dr.line([m[0] - 6, m[1], m[0] + 6, m[1]], fill=(220, 0, 160), width=3); dr.line([m[0], m[1] - 6, m[0], m[1] + 6], fill=(220, 0, 160), width=3)
        e = np.clip(f(me), 6, size - 6); dr.ellipse([*(e - 6), *(e + 6)], fill=(255, 210, 0), outline=INK, width=2); im.paste(pane, (n * (size + 6), 34))
    dr = ImageDraw.Draw(im); m = scene["me"]; dr.text((4, 2), f"{id}  {name}"[:60], fill=INK, font=font(14)); dr.text((4, 18), f"r {r} m   me {m['from']} {m['sure']}   fog {scene['fog']}   seen {d['more']['seen']:.0%}   beside {d['more']['beside']:.0f}°   walk {d['more']['walks']:.1f}   picture {2 * reach:.0f} m wide", fill=INK, font=font(12))
    os.makedirs(os.path.dirname(to), exist_ok=True); im.save(to, quality=88)


def sheets(ids):
    """All pictures, twelve on a sheet, phone scans and drone scans apart."""
    d = os.path.join(OUT, "sheets"); os.makedirs(d, exist_ok=True)
    for kind in ("luma", "drone"):
        some = [f for i in ids if i.startswith(kind) and os.path.exists(f := os.path.join(OUT, "pictures", i + ".jpg"))]; pages = range(0, len(some), 8)
        for n, a in enumerate(pages, 1):
            row = [Image.open(f) for f in some[a:a + 8]]; w, h = row[0].size; im = Image.new("RGB", (2 * w + 10, 4 * h + 30), (255, 255, 255))
            for j, q in enumerate(row): im.paste(q, (j % 2 * (w + 10), j // 2 * (h + 10)))
            im.save(os.path.join(d, f"{kind}-{n}.jpg"), quality=85)
        for n in range(len(pages) + 1, 30):
            if os.path.exists(f := os.path.join(d, f"{kind}-{n}.jpg")): os.remove(f)


# ---------- all of them
def everything():
    """{id: place} of the scans there are: every phone scan, and every drone place that is lined up."""
    J = journeys(); prep = os.path.join(WORK, "prep"); out = {}
    for p in J["places"]:
        if p["id"].startswith("luma-") and p.get("stand"): out[p["id"]] = p
        elif p["id"].startswith("drone-") and W.lined(p["id"]): out[p["id"]] = p
    return out


def join(ids, failed):
    """parts/ to pipeline/simple.json, what the site is given, and to overview.json, what people read."""
    read = {i: r for i in ids if (r := load(os.path.join(OUT, "parts", i + ".json"))).get("scene")}
    W.put(FILE + ".new", {"about": "Made by simple.py, do not edit by hand: what the owner saves in the studio wins (parts.py). Points count from the place with the scan seated as in `seat`.", "places": {i: {"scene": r["scene"], "seat": r["seat"], "way": r["way"]} for i, r in read.items()}})
    # One line for each scan, so that a change can be read.
    data = load(FILE + ".new"); os.remove(FILE + ".new")
    with open(FILE + ".part", "w", encoding="utf8", newline="\n") as f: f.write('{"about": ' + json.dumps(data["about"]) + ',\n"places": {\n' + ",\n".join(json.dumps(i) + ": " + json.dumps(q, separators=(",", ":")) for i, q in data["places"].items()) + "\n}}\n")
    os.replace(FILE + ".part", FILE); out = load(os.path.join(NIGHT, "state.json")); left = {q["id"] for q in out.get("queue", []) if q.get("state") == "left-out"}
    W.put(os.path.join(OUT, "overview.json"), {"made": time.strftime("%Y-%m-%d %H:%M"), "scans": len(read), "notDone": failed, "places": {i: {k: r[k] for k in ("name", "scene", "way", "from", "sure", "doubts", "ask", "check", "trained", "seat")} | ({"leftOut": True} if i in left else {}) for i, r in read.items()}})
    sheets(ids); print(f"{len(read)} scans in {FILE}")


def fresh(places, again=()):
    return [i for i, p in places.items() if i in again or load(os.path.join(OUT, "parts", i + ".json")).get("stamp") != stamp(i, p)]


def work(ids, jobs, more=()):
    """Every scan in a program of its own: one that fails never stops the rest. Returns what went wrong."""
    os.makedirs(os.path.join(OUT, "parts"), exist_ok=True); wait, run, bad = list(ids), [], {}
    while wait or run:
        while wait and len(run) < jobs: i = wait.pop(0); run.append((i, subprocess.Popen([sys.executable, "-B", os.path.abspath(__file__), "--one", i, *more], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf8", errors="replace", creationflags=LOW if os.name == "nt" else 0)))
        for q in list(run):
            if q[1].poll() is None: continue
            run.remove(q); said = q[1].stdout.read().strip()
            if q[1].returncode: bad[q[0]] = said.splitlines()[-1][:200] if said else "stopped"
            print(said if not q[1].returncode else f"{q[0]}: not done. {bad[q[0]]}", flush=True)
        time.sleep(.2)
    return bad


def main():
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding="utf8", errors="replace")
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("ids", nargs="*"); a.add_argument("--all", action="store_true"); a.add_argument("--watch", action="store_true"); a.add_argument("--sheets", action="store_true"); a.add_argument("--ways", action="store_true"); a.add_argument("--jobs", type=int, default=3); a.add_argument("--one", help=argparse.SUPPRESS)
    a = a.parse_args()
    if a.one: return one(a.one, a.ways)
    W.low(); places = everything(); ids = ["drone-" + i if re.fullmatch(r"\d{4}", i) else i for i in a.ids]
    if wrong := [i for i in ids if i not in places]: sys.exit(f"not known, or not lined up: {', '.join(wrong)}")
    failed = {i: q for i, q in load(os.path.join(OUT, "overview.json")).get("notDone", {}).items() if i in places}
    def go(some):
        for i in some: failed.pop(i, None)
        failed.update(work(some, a.jobs, ["--ways"] if a.ways else [])); join(list(places), failed)
    if a.sheets: return join(list(places), failed)
    if not a.watch: return go(ids or (list(places) if a.all else fresh(places)))
    while True:
        # A place counts when night/ready is through with it: its seat and its view are what this builds on.
        ready, night = load(os.path.join(NIGHT, "ready", "state.json")), load(os.path.join(NIGHT, "state.json")); busy = {i for i, q in ready.get("places", {}).items() if q.get("state") in ("working", "waiting")} | {q["id"] for q in night.get("queue", []) if q.get("state") == "running"}
        places = everything(); some = [i for i in fresh(places) if i not in busy]
        if some: go(some)
        if not any(q.get("state") in ("running", "waiting") for q in night.get("queue", [])) and not busy: return
        time.sleep(60)


if __name__ == "__main__": main()
