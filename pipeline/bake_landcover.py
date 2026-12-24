"""Bake ESA WorldCover into one small map of ground types for the terrain shader.

  python pipeline/bake_landcover.py <folder with WorldCover *.tif>

Run with the Python in _work/tools/osmvenv (needs rasterio, scipy). Writes
site/public/data/landcover.json and landcover.bin: raw-deflated, one byte per 64 m
cell, rows north to south, on the terrain's projection and block grid.
"""
import json, sys, time, zlib
from pathlib import Path
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from scipy import ndimage

DATA = Path(__file__).resolve().parents[1] / "site/public/data"
CELL, SUB = 64, 4
NAMES = ["none", "forest", "crop", "grass", "scrub", "sand", "rock", "wetland", "town", "water"]
FROM = {10: 1, 20: 4, 30: 3, 40: 2, 50: 8, 60: 6, 70: 6, 80: 9, 90: 7, 95: 7, 100: 4}
SHORE = 500  # bare ground this near the sea is beach

t0 = time.time()
T = json.loads((DATA / "terrain.json").read_text(encoding="utf8"))
(lon0, lat0), mx, mz, S = T["origin"], T["mPerLon"], T["mPerLat"], T["coarse"]["size"]
b = np.array([x[:2] for x in T["coarse"]["blocks"]])
(x0, z0), (x1, z1) = b.min(0) * S, (b.max(0) + 1) * S
W, H = (x1 - x0) // CELL, (z1 - z0) // CELL
fine = np.zeros((H * SUB, W * SUB), np.uint8)
step = CELL / SUB
xs = lon0 + (x0 + (np.arange(W * SUB) + .5) * step) / mx
ys = lat0 - (z0 + (np.arange(H * SUB) + .5) * step) / mz
for f in sorted(Path(sys.argv[1]).glob("*.tif")):
    with rasterio.open(f) as r:
        i = np.flatnonzero((xs >= r.bounds.left) & (xs < r.bounds.right))
        j = np.flatnonzero((ys > r.bounds.bottom) & (ys <= r.bounds.top))
        if not len(i) or not len(j): continue
        c0, r0 = (~r.transform) * (xs[i[0]], ys[j[0]])
        c1, r1 = (~r.transform) * (xs[i[-1]], ys[j[-1]])
        w = rasterio.windows.Window(int(c0), int(r0), int(c1) - int(c0) + 1, int(r1) - int(r0) + 1)
        a = r.read(1, window=w)
        ci = ((~r.transform) * (xs[i], np.full(len(i), ys[j[0]])))[0].astype(int) - int(c0)
        rj = ((~r.transform) * (np.full(len(j), xs[i[0]]), ys[j]))[1].astype(int) - int(r0)
        fine[j[0]:j[-1] + 1, i[0]:i[-1] + 1] = a[rj][:, ci]
lut = np.zeros(256, np.uint8)
for k, v in FROM.items(): lut[k] = v
fine = lut[fine]
votes = np.stack([(fine == k).reshape(H, SUB, W, SUB).sum((1, 3)) for k in range(10)])
water = votes[9] > SUB * SUB / 2
lab, n = ndimage.label(water)
sizes = np.bincount(lab.ravel()); sizes[0] = 0
sea = np.isin(lab, np.flatnonzero(sizes * CELL * CELL > 30e6)) | (votes[0] > SUB * SUB / 2)
shore = ndimage.distance_transform_edt(~sea) * CELL < SHORE
votes[5] = np.where(shore, votes[6] * 2, 0)  # beaches are narrow, so they count double
votes[6] = np.where(shore, 0, votes[6])
votes[0] = 0
cover = votes.argmax(0).astype(np.uint8)
cover[votes.max(0) == 0] = 9
c = zlib.compressobj(9, zlib.DEFLATED, -15)
z = c.compress(cover.tobytes()) + c.flush()
(DATA / "landcover.bin").write_bytes(z)
meta = {"version": 1, "x": int(x0), "z": int(z0), "cell": CELL, "width": int(W), "height": int(H), "classes": NAMES,
        "attribution": "Ground types: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0), simplified."}
(DATA / "landcover.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf8")
J = json.loads((DATA / "journey.json").read_text(encoding="utf8"))
p = np.array([c[:2] for s in J["stages"] for c in s["coordinates"]])
i, j = (((p[:, 0] - lon0) * mx - x0) // CELL).astype(int), ((-(p[:, 1] - lat0) * mz - z0) // CELL).astype(int)
near = np.bincount(cover[j, i], minlength=10) / len(p)
print(f"{W}x{H}, {len(z) / 1e6:.2f} MB, {time.time() - t0:.0f} s")
print("on the path:", {k: f"{v:.0%}" for k, v in zip(NAMES, near) if v > .001})
from PIL import Image
pal = np.array([[0,0,0],[30,80,45],[200,180,90],[130,170,80],[150,110,130],[240,215,150],[130,130,130],[60,110,100],[210,110,80],[60,110,160]], np.uint8)
Image.fromarray(pal[cover]).save(sys.argv[2]) if len(sys.argv) > 2 else None
