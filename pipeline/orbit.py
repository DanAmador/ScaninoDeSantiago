"""The way round a scan, for simple.py: as far round its subject as it was really filmed, like the one Dan drew by hand at the Vakner
(far in, close and low past the front, round it, far out, always looking at the subject).

plan() knows nothing of phones and drones. It asks `cell(eye)` what is wrong with standing there (0 nothing, 1 bad, inf impossible) and
finds the arc along which most of the thing can be seen well. The points it returns are those of scene.path: in, three between, out.
Three are enough because the curve through them (curve() here, track() in site/src/world/track.ts) runs evenly: what is judged is that
very curve, all along, not only its points."""
import math
import numpy as np
from walk_land import clamp, toward, turn

STEP = 10                                   # degrees between two directions
GAIN = .5                                   # what ten more degrees are worth: a stretch worse than this is not worth going on for
FULL = 320                                  # degrees at the most: the last stretch would only show the first again
LEAST = 30                                  # below this it is no way round: in the open a short bend is still better than none
WIDE = .85                                  # in and out are this much further away than the middle, and so much higher (radians)
HIGHER = .13
HALF = math.tan(math.radians(21))           # half the height of a wide picture, one metre away (lens() in way.ts)
HEAD = .88                                  # as far up in it as the top of the thing may come
LIFT = .14                                  # and this share of its height the camera may look higher for that: below it there is only ground
SIDES = ("south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west")
side = lambda az: SIDES[round(math.degrees(az) / 45) % 8]


def curve(eyes, looks, n=65):
    """track() of the site: the eye and what it looks at, n spots along the way."""
    e, l = np.asarray(eyes, float), np.asarray(looks, float); l = np.broadcast_to(l, e.shape); m = len(e) - 1
    size = lambda v: np.linalg.norm(v, axis=-1); d = size(e - l); step = np.maximum(1e-3, np.maximum(size(np.diff(e, axis=0)), size(np.diff(l, axis=0))) / np.maximum((d[1:] + d[:-1]) / 2, .3))
    t = np.r_[0, np.cumsum(step)] / step.sum(); h = np.diff(t); u = np.linspace(0, 1, n); i = np.clip(np.searchsorted(t, u, "right") - 1, 0, m - 1); x = ((u - t[i]) / h[i])[:, None]
    def through(p):
        s = np.diff(p, axis=0) / h[:, None]
        if m == 1: v = np.stack([s[0], s[0]])
        else: mid = (s[:-1] * h[1:, None] + s[1:] * h[:-1, None]) / (h[1:] + h[:-1])[:, None]; v = np.vstack([1.5 * s[0] - .5 * mid[0], mid, 1.5 * s[-1] - .5 * mid[-1]])
        return p[i] * (2 * x ** 3 - 3 * x ** 2 + 1) + v[i] * h[i][:, None] * (x ** 3 - 2 * x ** 2 + x) + p[i + 1] * (3 * x ** 2 - 2 * x ** 3) + v[i + 1] * h[i][:, None] * (x ** 3 - x ** 2)
    return through(e), through(l)


def polar(eye, look):
    d = np.asarray(eye, float) - look; far = np.linalg.norm(d, axis=-1); return np.arctan2(d[..., 0], d[..., 2]), np.arcsin(np.clip(d[..., 1] / np.maximum(far, 1e-9), -1, 1)), far


def degrees(eyes, looks):
    """How far round it a way really goes, with its sign."""
    e, l = curve(eyes, looks, 129); return math.degrees(np.ptp(np.unwrap(polar(e, l)[0])))


SAID = {"spoiled": "is spoiled by something that stands in front of it", "never filmed": "was never filmed", "seldom filmed": "was hardly filmed", "hidden": "is hidden by something", "blurred": "is blurred", "beyond where the phone went, in a room": "is where the phone never went"}
ends = lambda t: abs(2 * t - 1) ** 2.4      # 0 in the middle, 1 at in and out


class Ways:
    """near(az), up(az): how far away and how high (radians) the middle of the way should be. pitches, scales: what may be chosen from.
    course: the direction the walk's camera comes from; head: the way Dan walks (east, south); best: the side that was chosen for the walk."""
    def __init__(self, look, cell, near, up, pitches, scales, course, head, best=None, most=FULL, wide=WIDE, higher=HIGHER, least=LEAST):
        self.look, self.cell, self.near, self.up, self.course, self.head, self.best, self.most, self.wide, self.higher, self.least = np.asarray(look, float), cell, near, up, course, head, best, most, wide, higher, least
        self.P, self.K = np.array(pitches), np.array(scales); self.az = np.radians(np.arange(0, 360, STEP))
        self.D = np.array([near(a) for a in self.az]); self.U = np.array([up(a) for a in self.az])
        self.C = np.array([[[self.cost(self.look + toward(a, p) * d * k) for k in self.K] for p in self.P] for a, d in zip(self.az, self.D)])

    def cost(self, eye): return self.cell(eye)

    def aim(self, i, t, round_=FULL):
        """What the profile wants at this direction, this share of the way along: height and share of the distance. A short bend
        comes from far away less than one all the way round, or it would only go in and out again."""
        k = clamp(round_ / 220, .3, 1) * ends(t); return self.U[i] + self.higher * k, 1 + self.wide * k

    def finer(self):
        """From here on it is looked at closely."""

    def exactly(self, eyes):
        """Looks from these very spots, not only from near them, and remembers it."""

    def best_of(self, start, n):
        """The best row of n directions from `start`, smooth in height and distance."""
        P, K = np.meshgrid(self.P, np.log(self.K), indexing="ij"); P, K = P.ravel(), K.ravel(); jump = .05 * ((P[:, None] - P) / .1) ** 2 + .06 * ((K[:, None] - K) / .2) ** 2
        best, back = None, []
        for j in range(n):
            i = (start + j) % len(self.az); p, k = self.aim(i, j / (n - 1), (n - 1) * STEP); own = np.minimum(self.C[i].ravel(), 9) + 99 * np.isinf(self.C[i].ravel()) + .10 * ((P - p) / .15) ** 2 + .10 * ((K - math.log(k)) / .3) ** 2
            if best is None: best = own; continue
            q = best[:, None] + jump; b = q.argmin(0); back.append(b); best = q[b, np.arange(len(b))] + own
        m = int(best.argmin()); row = [m]
        for b in reversed(back): row.append(int(b[row[-1]]))
        return float(best[m]), [(P[m], math.exp(K[m])) for m in reversed(row)]

    def bonus(self, a, b):
        """In and out where the walk comes from, and the side chosen for the walk not left out."""
        s = .55 * (math.cos(turn(self.course, a)) + math.cos(turn(self.course, a + b)))
        if self.best is not None: s -= 2.2 * max(0, abs(turn(a + b / 2, self.best)) - abs(b) / 2 + .35)
        return s

    def rows(self):
        out = []; N = len(self.az)
        for n in range(self.least // STEP + 1, self.most // STEP + 2, 1 if self.most < 160 else 2):
            for s in range(N):
                cost, row = self.best_of(s, n)
                if cost > 60: continue
                out.append((GAIN * (n - 1) - cost + self.bonus(self.az[s], (n - 1) * math.radians(STEP)), s, n, row))
        return sorted(out, key=lambda q: -q[0])

    def judge(self, eyes):
        """The whole curve: its worth, and what is wrong along it."""
        e, l = curve(eyes, self.look, 49); a, p, d = polar(e, self.look); a = np.unwrap(a); round_ = np.diff(a); s = np.sign(a[-1] - a[0]) or 1; c = np.array([self.cost(q) for q in e]); m = int(np.isinf(c).sum())
        i = np.round(np.degrees(a) / STEP).astype(int) % len(self.az); t = np.linspace(0, 1, len(e)); want = np.array([self.aim(j, q, math.degrees(abs(a[-1] - a[0]))) for j, q in zip(i, t)]); near = np.array([self.D[j] for j in i])
        gain = GAIN * math.degrees(abs(a[-1] - a[0])) / STEP; long = math.degrees(np.abs(round_).sum()) / STEP
        shape = np.mean(.10 * ((p - want[:, 0]) / .15) ** 2 + .10 * (np.log(d / near / want[:, 1]) / .3) ** 2)
        # In, once nearer, and out again: every other to and fro is felt.
        sway = lambda v: float(np.abs(np.diff(v)).sum() - (v[0] - v.min()) - (v[-1] - v.min())); calm = 5 * sway(np.log(d)) + 6 * (np.abs(np.diff(p)).sum() - abs(p[0] - p[24]) - abs(p[-1] - p[24]))
        # A short bend should be one bend: what the way itself turns more than that is a zigzag.
        go = np.diff(e[:, [0, 2]], axis=0); go = np.unwrap(np.arctan2(go[:, 0], go[:, 1])); calm += 1.3 * max(0, float(np.abs(np.diff(go)).sum()) - abs(a[-1] - a[0]) - .3) * clamp(1.2 - abs(a[-1] - a[0]) / 4, 0, 1)
        c = np.minimum(c, 3); worst = np.convolve(c, np.ones(5) / 5, "valid").max()
        return gain - long * (float(c.mean()) + shape) - calm - 3 * max(0, worst - .8) - 6 * m / len(e) * 10 - 2 * np.clip(-round_ * s, 0, None).sum() * 5 + self.bonus(a[0], a[-1] - a[0]), m, c, math.degrees(abs(a[-1] - a[0]))

    def points(self, s, n, row):
        """In, three between at even turns, out."""
        t = np.linspace(0, 1, n); a = self.az[s] + np.radians(STEP) * np.arange(n); p, k = np.array(row).T; near = self.D[(s + np.arange(n)) % len(self.az)]
        flat = lambda v: np.convolve(np.pad(v, 1, "edge"), (.25, .5, .25), "valid"); p, d = flat(p), flat(near * k); u = np.linspace(0, 1, 5)
        return np.array([self.look + toward(np.interp(q, t, a), np.interp(q, t, p)) * np.interp(q, t, d) for q in u])

    def polish(self, eyes, tries=220, seed=1):
        """Small moves of single points, kept when the whole curve is the better for it."""
        g = np.random.default_rng(seed); at = eyes; got = self.judge(at)
        for k in range(tries):
            f = 1 - .8 * k / tries; a, p, d = polar(at, self.look); j = g.integers(0, 5); a[j] += g.normal() * .2 * f; p[j] += g.normal() * .08 * f; d[j] *= math.exp(g.normal() * .15 * f)
            new = np.array([self.look + toward(x, clamp(y, -.35, 1.2)) * z for x, y, z in zip(a, p, d)]); q = self.judge(new)
            if q[3] > self.most + 6: continue
            if q[0] > got[0]: at, got = new, q
        return at, got

    def find(self):
        """(points, what is to be said of them), or nothing where there is no way round."""
        had, found = [], []
        for score, s, n, row in self.rows():
            if found and score < max(q[1][0] for q in found) - 6 or len(had) > 5: break
            if any(abs(math.degrees(turn(self.az[s], self.az[q])) / STEP) < 4 and abs(n - m) < 4 for q, m in had): continue
            had.append((s, n)); found.append(self.polish(self.points(s, n, row), 90, len(had)))
        # The most promising ones once more, looked at closely.
        self.finer(); good = [q for at, _ in sorted(found, key=lambda q: -q[1][0])[:3] if not (q := self.polish(at, 160, 9))[1][1] and q[1][3] >= self.least - 6]
        if not good: return
        at = max(good, key=lambda q: q[1][0])[0]
        for k in range(3): self.exactly(curve(at, self.look, 17)[0]); at, got = self.polish(at, 100, 5 + k)
        # Out is where Dan goes on, in is where they come from.
        d = (at[-1] - at[0])[[0, 2]]; mid = (at[2] - self.look)[[0, 2]]
        if d @ self.head < 0: at = at[::-1]
        return at, got

    def beyond(self, at):
        """The directions left out, as (first, last) in radians, the long way outside of the way."""
        a = np.unwrap(polar(curve(at, self.look, 129)[0], self.look)[0]); lo, hi = min(a[0], a[-1]), max(a[0], a[-1]); return hi, lo + 2 * math.pi


def among(a, never):
    """Is this direction one of those (from, to) in degrees that were ruled out by looking at the pictures?"""
    return any((math.degrees(a) - b) % 360 <= (c - b) % 360 for b, c in never)


# ---------- a phone scan
def filmed(v, look):
    """Direction, distance of every picture that has the subject in it (not only in its middle)."""
    d = v.eye - look; far = np.linalg.norm(d, axis=1); ok = (-(d * v.to).sum(1) / np.maximum(far, 1e-6)) > .8; return d[ok] / far[ok, None], far[ok], v.eye[ok]


def off(dirs, d):
    """Degrees to the third nearest direction that was filmed."""
    if len(dirs) < 3: return 180.
    return math.degrees(math.acos(clamp(float(np.partition(dirs @ d, -3)[-3]), -1, 1)))


def gaps(dirs):
    """Share of the circle that was filmed, in steps of ten degrees at the height the phone was mostly held."""
    a = np.arctan2(dirs[:, 0], dirs[:, 2]); return np.array([(np.abs(np.arctan2(np.sin(a - b), np.cos(a - b))) < .26).sum() >= 2 for b in np.radians(np.arange(0, 360, STEP))])


def reaches(v, look):
    """Foot and top of the thing itself: from its middle up and down as long as there is something. A stand says it only roughly."""
    st = v.p["stand"]; tall = st["tall"]; k = (np.hypot(v.q[:, 0] - look[0], v.q[:, 2] - look[2]) < .32 * st["across"]) & (v.solid > .5) & (v.size < .3 * tall); h = (v.q[k, 1] - look[1]) / tall
    n = np.histogram(h, 60, (-1.2, 1.8))[0]; full = n > .12 * np.median(n[18:30]) if k.sum() > 300 else np.zeros(60, bool); i = j = 24
    while i < 59 and full[i:i + 3].any(): i += 1
    while j > 0 and full[max(0, j - 2):j + 1].any(): j -= 1
    # Leaves above it, or a tree that it hangs in, are not it.
    return look[1] - clamp(1.2 - j * .05, .4, .6) * tall, look[1] + (clamp(i * .05 - 1.2, .4, 1.) if i * .05 - 1.2 < 1.1 else .5) * tall


def high_up(eye, look, top):
    """Where the top of the thing is in the picture: 0 in the middle, 1 at its upper edge. The camera looks down, and the nearer it is, the
    sooner a head leaves the picture, although all of it would fit."""
    eye = np.asarray(eye, float); far = np.maximum(np.hypot(eye[..., 0] - look[0], eye[..., 2] - look[2]), 1e-3); return np.tan(np.arctan2(top - eye[..., 1], far) - np.arctan2(look[1] - eye[..., 1], far)) / HALF


def lifted(eyes, look, foot, top):
    """The point to look at, raised only as much as the top needs to be in the picture along the whole way."""
    e = curve(eyes, look, 49)[0]
    for l in np.linspace(0, LIFT, 8):
        aim = look + (0, l * (top - foot), 0)
        if high_up(e, aim, top).max() <= HEAD: break
    return aim


def some(q, solid, width):
    """For rough pictures by the hundred a share of the points is enough, each counting for those left out. The large ones all stay."""
    k = width < np.quantile(width, .97); f = max(1, k.sum() / 40000); keep = ~k | (np.random.default_rng(3).random(len(q)) < 1 / f); return q[keep], np.where(k, solid * f, solid)[keep], width[keep]


def phone(v, look, S, room, limits=None, never=(), closer=1):
    """The way round a phone scan. S: simple.py, whose eyes are used."""
    st = v.p["stand"]; edge = st["edge"]; foot, top = reaches(v, look); look = np.array([look[0], (foot + top) / 2, look[2]]); dirs, far, at = filmed(v, look)
    if len(dirs) < 12: return "hardly any picture looks at it", None
    az = np.arctan2(dirs[:, 0], dirs[:, 2]); up = np.arcsin(dirs[:, 1]); near_to = lambda a: np.exp(-(np.arctan2(np.sin(az - a), np.cos(az - a)) / .35) ** 2) + 1e-4
    def mean(x, a): w = near_to(a); return float((w * x).sum() / w.sum())
    high_ = 1.5 * (top - foot); fit = max(high_, 1.5 * st["across"], .3); least = max(high_, 1.2 * st["across"], .25); stood = float(np.median(far))
    if not room and fit > 1.7 * stood: k = max(1.7 * stood, high_) / fit; fit, least = fit * k, max(high_, least * k)   # nearer than that it did not fit into the phone either
    size = fit; aim = look + (0, LIFT * (top - foot), 0)
    def near(a): return closer * clamp(1.08 * math.exp(mean(np.log(far), a)), least, 1.35 * fit) if not room else clamp(math.exp(mean(np.log(far), a)), .6 * fit, 1.6 * fit)
    def high(a): return clamp(mean(up, a), -.1, .6)
    # Thicker than it is: nobody wants to brush past a twig.
    from scipy import ndimage
    v.fat = ndimage.maximum_filter(v.full, 2 * max(1, round(min(.35, .07 * fit) / v.fine)) + 1)
    def in_(g, q): i = np.floor((q - v.low) / v.fine).astype(int); return bool(g[tuple(i)]) if ((i >= 0) & (i < g.shape[0])).all() else False
    grid, fine = {}, [1]; small = edge < 1; room_ = .1 if small else .45
    every = v.seen_; v.seen_ = some(*every)
    def spot(q): a, p, d = polar(q, look); f = fine[0]; return round(math.degrees(a) / 15 * f) % (24 * f), round(p / .16 * f), round(math.log(d / fit) / .3 * f), f
    def picture(q):
        key = spot(q); f = fine[0]
        if key not in grid: e = look + toward(math.radians(key[0] * 15 / f), key[1] * .16 / f) * fit * math.exp(key[2] * .3 / f); grid[key] = S.picture_of(v, e, look, float(np.linalg.norm(e - look)))
        return grid[key]
    usual = max(.12, float(np.percentile([picture(look + toward(a, high(a)) * near(a))[1] for a in np.radians(np.arange(0, 360, 30))], 40)))   # no scan is without soft places
    memo = {}
    def cell(q):
        key = tuple(np.round(q / size * 40).astype(int))
        if key in memo: return memo[key]["cost"]
        a, p, d = polar(q, look); beside = off(dirs, (q - look) / d); walked = float(np.linalg.norm(v.eye - q, axis=1).min()); clear = float(q[1] - v.at(v.wide_roofs, q)); m = memo[key] = {"beside": beside, "clear": clear, "walked": walked, "cost": math.inf, "why": "", "free": 1., "picture": (0, 0, 1, 0)}
        here = walked < min(.6, .15 * fit) or walked < .25   # the phone was here, so there is air
        if among(a, never): m["why"] = "spoiled"; return math.inf
        if beside > 36: m["why"] = "never filmed"; return math.inf
        if room and walked > max(.9, .22 * fit): m["why"] = "beyond where the phone went, in a room"; return math.inf
        if in_(v.full, q) and not here: m["why"] = "blocked"; return math.inf
        if clear < .12 * min(1, fit) and not here: m["why"] = "blocked by the ground or a house"; return math.inf
        free = m["free"] = S.free(v, q, look, edge)
        if free < .4: m["why"] = "hidden"; return math.inf
        front, blur, filled, hid = m["picture"] = picture(q); m["why"] = "hidden" if max(front, hid) > .4 else "blurred" if blur > .35 else "seldom filmed"
        m["cost"] = 1.1 * (1 - free) + .9 * clamp((beside - 10) / 24, 0, 1) ** 1.5 + .5 * in_(v.fat, q) * (not here) + .9 * max(0, room_ - clear) / room_ * (not here) + 1.6 * front + 1.2 * hid + .8 * max(0, blur - usual) + .3 * max(0, .75 - filled) + 5 * max(0, float(high_up(q, aim, top)) - HEAD) + (.25 * clamp(walked / max(1, .4 * fit) - 1, 0, 2) if room else 0) + (.04 if limits and abs(turn(limits[0], a)) > limits[1] + .1 else 0)
        return m["cost"]
    w = Ways(look, cell, near, high, (-.14, -.04, .06, .16, .28, .42, .58), (.9, 1, 1.3, 1.7, 2.15) if not room else (.75, 1, 1.3, 1.6), v.route.course(v.s), v.route.heading(v.s, 60), st.get("azimuth"), wide=.2 if room else WIDE, higher=.03 if room else HIGHER, least=60 if room else LEAST)
    def finer(): fine[0] = 2; memo.clear()
    def exactly(eyes):
        for q in eyes: key = spot(q); grid[key] = tuple(pick(x, y) for pick, x, y in zip((max, max, min, max), S.picture_of(v, q, look, float(np.linalg.norm(q - look))), picture(q)))
        memo.clear()
    w.finer, w.exactly = finer, exactly; got = w.find(); w.memo, w.dirs, w.far, w.size, w.usual, v.seen_ = memo, dirs, far, size, usual, every
    if got: w.aim_ = lifted(got[0], look, foot, top)
    return w, got


# ---------- a drone scan
def drone(look, eye, film, dist, fit, spread, course, head, best, view, never=()):
    """eye(q): hidden, metres clear, degrees beside a photo. dist: from where all of the scan is seen, fit: the thing itself; between them
    it goes where the drone flew. spread: it is no single thing but a stretch of land, where one house always hides another.
    view(q): the rough picture from there."""
    far, up = film["far"], np.arcsin(np.clip(film["dir"][:, 1], -1, 1)); az = np.arctan2(film["dir"][:, 0], film["dir"][:, 2]); memo, grid, fine = {}, {}, [1]
    def spot(q): a, p, d = polar(q, look); f = fine[0]; return round(math.degrees(a) / 15 * f) % (24 * f), round(p / .16 * f), round(math.log(d / dist) / .3 * f), f
    def seen(q): front, blur, _, hid = view(q); return front, blur, 1, hid
    def picture(q):
        k = spot(q); f = fine[0]
        if k not in grid: grid[k] = seen(look + toward(math.radians(k[0] * 15 / f), k[1] * .16 / f) * dist * math.exp(k[2] * .3 / f))
        return grid[k]
    def mean(x, a): w = np.exp(-(np.arctan2(np.sin(az - a), np.cos(az - a)) / .35) ** 2) + 1e-4; return float((w * x).sum() / w.sum())
    def cell(q):
        key = tuple(np.round(q).astype(int))
        if key in memo: return memo[key]["cost"]
        hid, clear, deg = eye(q); m = memo[key] = {"beside": deg, "clear": clear, "free": 1 - hid, "cost": math.inf, "why": "", "picture": (0, 0, 1, 0)}
        if among(polar(q, look)[0], never): m["why"] = "spoiled"; return math.inf
        if deg > 32: m["why"] = "never filmed"; return math.inf
        if clear < 2.5: m["why"] = "blocked by trees or roofs"; return math.inf
        if hid > .7: m["why"] = "hidden"; return math.inf
        front, blur, _, hid_ = m["picture"] = picture(q)
        m["why"] = "hidden" if max(hid, hid_) > .3 else "blurred" if front + blur > usual + .15 else "seldom filmed"; m["cost"] = (.5 if spread else .9) * hid + .8 * clamp((deg - 8) / 22, 0, 1) ** 1.5 + .8 * clamp(6 - clear, 0, 6) / 6 + 1.5 * max(0, front + blur - usual - .06) + 1.4 * max(0, hid_ - .15); return m["cost"]
    # No scan of a drone is without soft places: only what is worse than usual here counts.
    usual = float(np.percentile([sum(view(look + toward(a, .45) * dist * .8)[:2]) for a in np.radians(np.arange(0, 360, 30))], 40))
    low = min(dist, max(.55 * dist, fit))
    w = Ways(look, cell, lambda a: clamp(1.15 * math.exp(mean(np.log(far), a)), low, dist), lambda a: clamp(mean(up, a), .26, .85), (.2, .28, .36, .46, .58, .72, .88, 1.05), (.65, .8, 1, 1.25, 1.55, 1.9), course, head, best, most=270, wide=.35, higher=.06)
    def finer(): fine[0] = 2; memo.clear()
    def exactly(eyes):
        for q in eyes: grid[spot(q)] = tuple(max(x, y) for x, y in zip(seen(q), picture(q)))
        memo.clear()
    w.finer, w.exactly = finer, exactly; got = w.find(); w.memo, w.dirs, w.far, w.spread, w.usual = memo, film["dir"], far, spread, usual
    return w, got


# ---------- what is said of it
def why_not(w):
    """Why there is no way round: what stands against it in most directions."""
    if isinstance(w, str): return w
    n = {}
    for i, a in enumerate(w.az):
        if w.C[i].min() < .5: continue
        eye = w.look + toward(a, w.U[i]) * w.D[i]; w.cost(eye); k = w.memo.get(tuple(np.round(eye / w.size * 40).astype(int)), {}).get("why") or "blocked"; n[k] = n.get(k, 0) + STEP
    k = max(n, key=n.get, default=""); return {"never filmed": "most sides were never filmed", "hidden": "from most sides something hides it", "blurred": "most sides are blurred", "seldom filmed": "most sides were hardly filmed", "": "there is no good stretch long enough"}.get(k, "walls or things stand in the way" if k.startswith("blocked") else "there is no room to go round it")


def told(w, at, got, room=False, by_drone=False):
    """What the board shows: degrees, how sure from 0 to 1, and one plain sentence of why."""
    e, _ = curve(at, w.look, 49); m = []
    for q in e: w.cell(q); m.append(w.memo[tuple(np.round(q).astype(int))] if by_drone else w.memo[tuple(np.round(q / w.size * 40).astype(int))])
    beside, free = np.array([q["beside"] for q in m]), np.array([q["free"] for q in m]); pic = np.array([q["picture"] for q in m]); deg = got[3]
    sure = .96 - .010 * max(0, float(np.mean(beside)) - 6) - (.3 if getattr(w, "spread", False) else .6) * (1 - float(free.mean())) - .5 * float(pic[:, 0].mean()) - .4 * float(pic[:, 3].mean()) - .3 * max(0, .6 - float(pic[:, 2].min())) - .4 * max(0, float(pic[:, 1].mean()) - getattr(w, "usual", .15)); lo, hi = w.beyond(at)
    left = [a for a in np.arange(lo + math.radians(STEP), hi, math.radians(STEP))]; why = {}
    for a in left:
        i = int(round(math.degrees(a) / STEP)) % len(w.az); eye = w.look + toward(w.az[i], w.U[i] + .5 * w.higher) * w.D[i] * 1.15; c = w.cost(eye)
        if by_drone: k = w.memo.get(tuple(np.round(eye).astype(int)), {}).get("why") if c > .35 else ""
        else: k = w.memo.get(tuple(np.round(eye / w.size * 40).astype(int)), {}).get("why") if c > .35 else ""
        why.setdefault(k or "", []).append(w.az[i])
    far = float(np.median(polar(e, w.look)[2][12:37])); who = "drone" if by_drone else "phone"; most = max((q for q in why if q), key=lambda q: len(why[q]), default="")
    text = f"Goes {deg:.0f} degrees round it, from about {far:.0f} m." if far >= 2 else f"Goes {deg:.0f} degrees round it, from about {far * 100:.0f} cm."
    if deg >= 250 and not (most and len(why[most]) > 6): text = text[:-1] + f": the {who} filmed it from all these sides."
    elif most: v = why[most]; mid = v[len(v) // 2]; text = text[:-1] + f"; the {side(mid)} side {SAID.get(most, most)}." if not most.startswith("blocked") else text[:-1] + f"; something stands in the way on the {side(mid)} side."
    else: text = text[:-1] + ", the part that shows it best."
    return {"kind": "round" if deg >= 180 else "part", "degrees": round(deg), "sure": round(clamp(sure, .2, .95), 2), "why": text}
