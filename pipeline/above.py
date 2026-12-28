"""The rooms of a house with several, seen straight from above: small pictures that lie on the drawn floor for as long as a room is too far off to be there itself.

    python pipeline/above.py                    of every room in a building with several rooms
    python pipeline/above.py --only luma-carts  of these only

One picture a room, site/public/data/shells/<scan>-above.webp: its outline and as much behind it as the drawn walls stand off, in the axes of the room (rooms.json),
nothing higher than `cut`, clear where nothing was filmed, and beyond the `heart` of a room that has one. rooms.py puts it into places[].room, `above`. Drawn on the processor. Needs numpy, Pillow, Node and the originals
(as compress.py). A scan is only ever read.
"""
import argparse, json, math, os, subprocess, sys, tempfile

from rooms import SHELLS, WALL, kept

LONG, MOST = 512, 38000  # pixels along the longer side, and bytes of one picture


def turned(q, a):
    """A quaternion after a turn to the left, as setFromAxisAngle(up, a) * q."""
    s, c = math.sin(a / 2), math.cos(a / 2); x, y, z, w = q
    return [c * x + s * z, c * y + s * w, c * z - s * x, c * w - s * y]


def soft(v, by):
    """Blurred. by: pixels."""
    import numpy as np
    n = round(3 * by); k = np.exp(-.5 * (np.arange(-n, n + 1) / by) ** 2); k /= k.sum()
    for _ in (0, 1): v = np.stack([np.convolve(np.pad(row, n, "edge"), k, "valid") for row in v]).T
    return v


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--only", nargs="+", metavar="ID"); a.add_argument("--out", default=SHELLS, help="folder of the pictures"); a = a.parse_args()
    import compress, numpy as np; from PIL import Image
    rooms = kept(); found, _ = compress.scans(); files = dict(found)
    with open(os.path.join(compress.DATA, "journey.json"), encoding="utf8") as f: data = json.load(f)
    places = {p["id"]: p for p in data["places"]}; os.makedirs(a.out, exist_ok=True)
    for i in a.only or [i for b in data["buildings"] if len(b["stops"]) > 1 for i in b["stops"]]:
        if i not in files or i not in rooms: sys.exit(f"no original or no room for {i}")
        r, t = rooms[i], places[i]["transform"]; c, s = math.cos(r["turn"]), math.sin(r["turn"]); x, y, z = t.get("offset", [0, 0, 0]); by = r.get("wall", WALL)
        xs, zs = [[q[k] for q in r["outline"]] for k in (0, 1)]; box = [min(xs) - by, min(zs) - by, max(xs) + by, max(zs) + by]
        px = LONG / max(box[2] - box[0], box[3] - box[1]); w, h = (round((box[k + 2] - box[k]) * px) for k in (0, 1))
        with tempfile.TemporaryDirectory() as d:
            view = {"w": w, "h": h, "top": box, "ymin": r["floor"] - .4, "ymax": r["floor"] + r.get("cut", 2.4), "big": min(r["blur"], 1.2)}
            job = {"spz": files[i], "rotation": turned(t["rotation"], r["turn"]), "scale": t.get("scale", 1), "offset": [x * c + z * s, y, z * c - x * s], "views": [{**view, "out": f"{d}/{n}", "bg": [n] * 3} for n in (0, 1)]}
            with open(f"{d}/job.json", "w") as f: json.dump(job, f)
            subprocess.run(["node", "--max-old-space-size=6000", os.path.join(os.path.dirname(os.path.abspath(__file__)), "draw_splat.mjs"), f"{d}/job.json"], check=True)
            dark, light = (np.fromfile(f"{d}/{n}.rgb", np.uint8).reshape(h, w, 3) / 255. for n in (0, 1))
        solid = (1 - (light - dark).mean(2)).clip(0, 1); colour = dark / np.maximum(solid, .02)[..., None]
        # Where nothing was filmed the colours around it go on, and its rim is soft: that is hardly seen on the floor, and small.
        near = soft(solid, 6)
        around = np.dstack([soft(dark[..., k], 6) for k in range(3)]) / np.maximum(near, .01)[..., None]; k = (solid[..., None] - .1).clip(0, .5) * 2
        rim = ((soft(solid, 2.5) - .25) / .5).clip(0, 1); im = Image.fromarray((np.dstack([colour * k + around * (1 - k), rim]) * 255).clip(0, 255).round().astype("uint8"), "RGBA")
        if "heart" in r:
            # The rest of such a room is a smear from above: there the plain drawn floor stays.
            X, Z = np.meshgrid(box[0] + (np.arange(w) + .5) / px, box[1] + (np.arange(h) + .5) / px); x0, z0, x1, z1 = r["heart"]
            off = np.hypot(np.maximum(np.maximum(x0 - X, X - x1), 0), np.maximum(np.maximum(z0 - Z, Z - z1), 0)); rim = np.asarray(im).copy(); rim[..., 3] = rim[..., 3] * (1 - off / .8).clip(0, 1); rim[off > .8] = 0; im = Image.fromarray(rim, "RGBA")
        to = os.path.join(a.out, i + "-above.webp")
        for q in range(82, 20, -6):
            im.save(to, quality=q, alpha_quality=40, method=6)
            if os.path.getsize(to) <= MOST: break
        print(f"{i}: {w} x {h}, {solid.mean():.0%} filmed, {os.path.getsize(to)} bytes")


if __name__ == "__main__": main()
