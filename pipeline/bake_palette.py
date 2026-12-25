"""Measures the colours of the scans, so the map around every stop can take after them.

Drone places are measured from their graded photos, phone scans from the scan itself. Per stop:
woods, fields, dry ground, roofs, walls, and how much mist hung in the air. The site blends them
along the route (site/src/world/light.ts). The numbers written are changes against the plain
colours of the map: 1 means leave as it is.

Usage: python pipeline/bake_palette.py [--photos folder] [--scans folder ...]
Reads only; writes site/public/data/palette.json.
"""
import argparse
import glob
import gzip
import json
import math
import os

import cv2
import numpy as np

cv2.setNumThreads(2)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "site", "public", "data")
KINDS = ["wood", "field", "earth", "roof", "wall"]
# Mean colour of each kind as the map paints it before any of this, see ground() in terrain.ts and towns.ts.
PLAIN = {"wood": (0.125, 0.205, 0.118), "field": (0.330, 0.365, 0.195), "earth": (0.450, 0.400, 0.330), "roof": (0.548, 0.410, 0.330), "wall": (0.640, 0.605, 0.540)}
# How far each kind follows the photos, and a final change of lightness. Houses stay calmer than the
# land, so that the scans are what catches the eye.
FOLLOW = {"wood": (0.65, 1.08), "field": (0.8, 1.0), "earth": (0.8, 1.0), "roof": (0.5, 0.9), "wall": (0.5, 0.97)}
GREY = np.array([0.30, 0.55, 0.15])


def photos(folder):
    """A few hundred thousand pixels of a place, as rgb 0..1, and how misty it was."""
    files = sorted(f for f in glob.glob(os.path.join(folder, "**", "*.*"), recursive=True) if f.lower().endswith((".jpg", ".png")))
    if not files:
        return None
    out, lift = [], []
    for f in files[:: max(1, len(files) // 16)][:16]:
        im = cv2.imread(f, cv2.IMREAD_REDUCED_COLOR_8)
        im = im[:, :, ::-1].astype(np.float32) / 255
        out.append(im.reshape(-1, 3))
        # Mist leaves nothing black. The darkest things in most parts of a picture tell how thick it was.
        low = im[im.shape[0] // 3 :].min(axis=2)
        h, w = low.shape[0] // 4, low.shape[1] // 6
        lift.append(np.median([np.percentile(low[j * h : j * h + h, i * w : i * w + w], 3) for j in range(4) for i in range(6)]))
    return np.concatenate(out), float(np.median(lift))


def scan(path):
    """Solid points of a .spz, as rgb 0..1."""
    b = np.frombuffer(gzip.open(path).read(), np.uint8)
    n = int(b[8:12].view("<u4")[0])
    a = b[16 + 9 * n : 16 + 10 * n]
    rgb = b[16 + 10 * n : 16 + 13 * n].reshape(-1, 3).astype(np.float32)
    rgb = np.clip(0.5 + 0.282095 * ((rgb / 255 - 0.5) / 0.15), 0, 1)
    return rgb[a > 90][::4], None


def measure(rgb):
    """Median colour and share of every kind of thing."""
    hsv = cv2.cvtColor(rgb.reshape(1, -1, 3).astype(np.float32), cv2.COLOR_RGB2HSV)[0]
    h, s, v = hsv.T
    lum = rgb @ GREY
    green = (h > 52) & (h < 150) & (s > 0.16) & (v > 0.06) & (v < 0.85)
    leaf = np.median(lum[green]) if green.sum() > 200 else 0.2
    is_ = {
        "wood": green & (lum < leaf),
        "field": green & (lum >= leaf),
        "earth": (h > 18) & (h < 52) & (s > 0.10) & (s < 0.6) & (v > 0.30) & (v < 0.92),
        "roof": ((h < 24) | (h > 352)) & (s > 0.38) & (v > 0.28) & (v < 0.95),
        "wall": (s < 0.20) & (v > 0.55) & (v < 0.93),
    }
    return {k: (np.median(rgb[m], axis=0) if m.sum() > 200 else None, float(m.mean())) for k, m in is_.items()}


def change(kind, colour):
    """From measured colour to a change of the plain one: mostly hue and strength of colour, little
    lightness, because every camera chose its own exposure."""
    own, plain = np.array(colour, float), np.array(PLAIN[kind])
    tone = (own / (own @ GREY)) / (plain / (plain @ GREY))
    follow, light = FOLLOW[kind]
    return np.clip(light * tone**follow * ((own @ GREY) / (plain @ GREY)) ** 0.2, 0.75, 1.32)


def misty(lift, shares):
    """0 to 1. Pale sand has no dark spots either, so beaches never count."""
    if lift is None or shares["earth"][1] > 0.24:
        return 0.0
    t = min(1.0, max(0.0, (lift - 0.17) / 0.05))
    return t * t * (3 - 2 * t)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--photos", default=os.path.join(os.path.expanduser("~"), "Videos", "Camino", "_work", "prep"))
    p.add_argument("--scans", nargs="*", default=[os.path.join(ROOT, "public", "splats")])
    a = p.parse_args()
    journey = json.load(open(os.path.join(DATA, "journey.json"), encoding="utf8"))
    found = []
    for place in journey["places"]:
        if place["display"] == "none":
            continue
        got, trust = photos(os.path.join(a.photos, place["id"], "images")), 1.0
        for q in [] if got else place["assets"]:
            f = next((f for d in a.scans if os.path.exists(f := os.path.join(d, os.path.basename(q["url"])))), None)
            if f and f.endswith(".spz"):
                # Phones brighten and sweeten their greens, and see a few metres instead of a landscape.
                got, trust = scan(f), 0.25
        if not got:
            continue
        m = measure(got[0])
        # Hardly any pixels of a kind say little about it. A phone sees no roofs worth the name.
        found.append((place, trust, misty(got[1], m), {k: (change(k, c), trust * min(1.0, n / 0.04)) for k, (c, n) in m.items() if c is not None and not (trust < 1 and k == "roof")}))
        print(place["id"][:32].ljust(33), "mist %.2f" % found[-1][2], *("%s %s" % (k, " ".join("%.2f" % x for x in c)) for k, (c, _) in found[-1][3].items()))
    mean = {k: sum(f[3][k][0] * f[3][k][1] for f in found if k in f[3]) / sum(f[3][k][1] for f in found if k in f[3]) for k in KINDS}
    print("mean", {k: v.round(2).tolist() for k, v in mean.items()})
    stops = []
    for place, trust, mist, m in found:
        row = [round(place["position"][1], 4), round(place["position"][0], 4), trust, round(mist, 2)]
        for k in KINDS:
            c, n = m.get(k, (mean[k], 0.0))
            # What was hardly seen here falls back to the whole walk.
            t = min(1.0, n / trust)
            row += [round(float(x), 3) for x in c * t + mean[k] * (1 - t)]
        stops.append(row)
    with open(os.path.join(DATA, "palette.json"), "w") as f:
        json.dump({"version": 1, "columns": ["lat", "lon", "trust", "mist"] + [k + " rgb" for k in KINDS], "mean": [round(float(x), 3) for k in KINDS for x in mean[k]], "stops": stops}, f, separators=(",", ":"))
