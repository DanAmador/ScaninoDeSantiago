"""Joins two made-up scans of one place and looks at what comes out: python -B tests/join-phone.py    (a few seconds, processor only)

A flat ground and a post. Luma's: everywhere even, brighter, with a wall far out, a ball of sky, and a hole in the ground. The new one: dense
near the post, thin further out, with a blur in the air, a bit of sky at the post, and a hole of its own."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
sys.dont_write_bytecode = True
root = Path(__file__).resolve().parent.parent; sys.path.insert(0, str(root / "pipeline"))
import numpy as np
from scipy.spatial import cKDTree
import join_phone as J

rng = np.random.default_rng(3); bad = 0
def ok(what, good, x=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, x)

PLACE = {"id": "luma-test", "name": "Test", "transform": {"rotation": [.5, .5, -.5, .5], "scale": 1.3, "offset": [.4, 1, -.2]}, "stand": {"focus": [1, 1.5, 2], "edge": 4, "tall": 3, "distance": 9}}
def scan(parts):
    """parts: (metres from the focus on the ground, size m, colour, alpha). Returned as read_spz gives it."""
    m, big, rgb, al = (np.concatenate(x) for x in zip(*[(p, np.full(len(p), s), np.tile(c, (len(p), 1)), np.full(len(p), a, np.uint8)) for p, s, c, a in parts])); t = PLACE["transform"]
    x = (m + [1, 0, 2] - np.array(t["offset"])) @ J.spun(t["rotation"]) / t["scale"]; size = np.clip(np.rint((np.log(big / t["scale"]) + 10) * 16), 0, 255).astype(np.uint8)
    return {"n": len(m), "xyz": x, "alpha": al, "rgb": rgb.astype(float), "size": np.repeat(size[:, None], 3, 1), "q": np.tile([0, 0, 0, 1.], (len(m), 1))}
def ground(n, near, far, hole=None):
    d = np.sqrt(rng.uniform(near ** 2, far ** 2, n)); a = rng.uniform(0, 2 * np.pi, n); p = np.c_[np.sin(a) * d, rng.normal(0, .01, n), np.cos(a) * d]
    return p if hole is None else p[np.hypot(p[:, 0] - hole[0], p[:, 2] - hole[1]) > hole[2]]
def post(n): a = rng.uniform(0, 2 * np.pi, n); return np.c_[np.sin(a) * .3, rng.uniform(0, 3, n), np.cos(a) * .3]
ball = rng.normal(size=(J.BALL, 3)); ball *= 200 / np.linalg.norm(ball, axis=1)[:, None]
GREY, BRIGHT = np.array([.4, .36, .32]), np.array([.5, .45, .4])
wall = np.c_[rng.uniform(-30, 30, 20000), rng.uniform(0, 8, 20000), np.full(20000, 28)]
luma = scan([(ground(150000, 0, 30, (0, -12, 1)), .12, BRIGHT, 250), (post(4000), .06, BRIGHT, 250), (wall, .3, BRIGHT, 250)])
t = PLACE["transform"]
for k, v in {"xyz": ball / t["scale"], "alpha": np.full(J.BALL, 255, np.uint8), "rgb": np.tile([.5, .7, .9], (J.BALL, 1)), "size": np.full((J.BALL, 3), 170, np.uint8), "q": np.tile([0, 0, 0, 1.], (J.BALL, 1))}.items(): luma[k] = np.concatenate([luma[k], v])
luma["n"] += J.BALL
new = scan([(ground(120000, 0, 9, (6, 0, 1)), .07, GREY, 250), (ground(1500, 9, 25), .3, GREY, 250), (post(20000), .02, GREY, 250), (np.c_[rng.uniform(-4, -3, 40), np.zeros(40), rng.uniform(-4, -3, 40)], .15, [.2, .25, .5], 250), (np.array([[2.5, 2, 0]] * 30) + rng.normal(0, .05, (30, 3)), .5, GREY, 250), (np.array([[.35, 2.9, 0]] * 40) + rng.normal(0, .03, (40, 3)), .05, [.5, .7, .95], 250)])

# What may be joined
yes = {"same_frame_as_luma": True, "position_sure": True}
def said(result, place=PLACE):
    try: J.allowed(result, place)
    except J.Refused as e: return str(e)
ok("a sure one is joined", said(yes) is None)
for k in yes:
    for v in (False, None, "yes", 1): ok(f"refused: {k} = {v!r}", k in (said({**yes, k: v}) or ""))
    ok(f"refused: {k} is missing", bool(said({x: v for x, v in yes.items() if x != k})))
ok("refused: no such place", bool(said(yes, None)))

s, n, seen = J.join(new, luma, PLACE, say=lambda *_: None)
a = J.measured({**s, "n": len(s["xyz"])}, PLACE); body = ~a["ball"]; from_new = np.arange(a["n"]) < n["from the new one"]; firm = body & (a["alpha"] > 77)
ok("the ball of sky is still at the end", a["ball"].sum() == J.BALL)
ok("the subject is the new one", (from_new[body & (a["d"] < 4)]).mean() > .999)
ok("far out it is Luma's", from_new[body & (a["d"] > 16)].mean() < .02, round(float(from_new[body & (a["d"] > 16)].mean()), 4))
r = np.array(n["border_m"]); ok("the border lies where the new one gets thin", ((r > 7) & (r < 11)).all(), [r.min(), r.max()])
ok("the wall is there", (firm & (a["m"][:, 2] > 29)).sum() > 19000)
tree = cKDTree(a["m"][firm][:, [0, 2]]); y, x = np.mgrid[-20:20:.25, -20:20:.25]; g = np.c_[x.ravel(), y.ravel()]; g = g[np.hypot(*g.T) < 20]; g = g[np.hypot(g[:, 0], g[:, 1] + 12) > 1.2] + [1, 2]
ok("no hole in the ground, not even where the new one had one", tree.query(g)[0].max() < .5, round(float(tree.query(g)[0].max()), 2))
low = firm & (a["m"][:, 1] < .2); c = a["m"][low] - [1, 0, 2]; cell = np.floor(c[:, [0, 2]] / .5).astype(int); _, k = np.unique(cell, axis=0, return_inverse=True); k = k.ravel(); share = np.bincount(k, from_new[low]) / np.bincount(k); d = np.hypot(*((np.unique(cell, axis=0) + .5) * .5).T)
ok("both together only right at the border", ((share > .1) & (share < .9) & ((d < r.min() - 1.6) | (d > r.max() + 1.6)))[np.hypot(*((np.unique(cell, axis=0) + .5) * .5 - [6, 0]).T) > 1.6].mean() < .01)
ok("the blur in the air is gone", not (body & (a["big"] > .4) & (a["m"][:, 1] > 1.5) & (a["d"] < 4)).any())
ok("the bit of sky is gone", not (body & (a["rgb"][:, 2] > .8)).any())
ok("the blue patch under the grass has the colour of the ground", not (body & (a["rgb"][:, 2] > a["rgb"][:, 0] + .05)).any() and n["blue patches coloured as the ground"] >= 35)
far = a["rgb"][firm & ~from_new & (a["d"] < 14)].mean(0); ok("Luma's colours match the new ones", abs(far - GREY).max() < .03, far.round(3).tolist())

with tempfile.TemporaryDirectory() as d:
    f = os.path.join(d, "x.spz"); J.write_spz(f, s); b = J.read_spz(f)
    ok("the file reads back the same", b["n"] == a["n"] and abs(b["xyz"] - s["xyz"]).max() < 2e-4 and (b["size"] == s["size"]).all() and abs(b["rgb"] - s["rgb"]).max() < .01 and abs((b["q"] * s["q"]).sum(1)).min() > .9999)
    # The whole program refuses, and writes nothing.
    os.makedirs(os.path.join(d, "in", "luma-vakner")); json.dump({"id": "luma-vakner", "file": "x.spz", "same_frame_as_luma": True, "position_sure": False}, open(os.path.join(d, "in", "luma-vakner", "result.json"), "w"))
    p = subprocess.run([sys.executable, "-B", str(root / "pipeline/join_phone.py"), "luma-vakner"], capture_output=True, text=True, encoding="utf8", env={**os.environ, "CAMINO_PHONES": os.path.join(d, "in"), "CAMINO_JOINED": os.path.join(d, "out")})
    ok("the program refuses and writes nothing", p.returncode == 1 and "position_sure" in p.stdout and not os.path.exists(os.path.join(d, "out")), p.stdout.strip().splitlines()[-1] if p.stdout else p.stderr[-300:])
print("all fine" if not bad else f"{bad} failed"); sys.exit(bool(bad))
