"""What a water mirrors: colour and distance of a scan in every direction from one point above the water, drawn on the
processor from the original points. Written to site/public/data/water/<id>.webp, left half colour, right half distance.
  python bake_water.py <id> <spz> <east> <up> <south>"""
import json, subprocess, sys, tempfile, os
from pathlib import Path
import cv2, numpy as np
HERE = Path(__file__).parent; DATA = HERE.parent / 'site/public/data'
# Points nearer than this to the probe are haze over the water.
RMIN = .7
F, N, FOV = 300, 384, 58
def bake(i, spz, at, level):
    p = next(p for p in json.load(open(DATA / 'journey.json', encoding='utf8'))['places'] if p['id'] == i); t = p['transform']
    ring = lambda e, n: [((np.cos(e) * np.sin(a), np.sin(e), np.cos(e) * np.cos(a)), (0, 1, 0)) for a in np.arange(n) * 2 * np.pi / n]
    sides = [((0, 1, 0), (0, 0, 1)), *ring(np.radians(48), 8), *ring(np.radians(6), 9)]
    with tempfile.TemporaryDirectory() as d:
        views = [dict(eye=at, at=[float(a + b) for a, b in zip(at, f)], up=u, fov=FOV, w=F, h=F, out=f'{d}/{k}', depth=True, ymin=level + 0.05, near=0.05, rmin=RMIN) for k, (f, u) in enumerate(sides)]
        json.dump(dict(spz=spz, rotation=t['rotation'], scale=t['scale'], offset=t['offset'], views=views), open(d + '/job.json', 'w'))
        subprocess.run(['node', '--max-old-space-size=6000', HERE / 'draw_splat.mjs', d + '/job.json'], check=True)
        rgb = [np.fromfile(f'{d}/{k}.rgb', np.uint8).reshape(F, F, 3) for k in range(len(sides))]; dep = [np.fromfile(f'{d}/{k}.dep', np.float32).reshape(F, F) for k in range(len(sides))]
    # Same map as seenFrom() in waters.ts: up is the middle, the rim lies a little below the horizon.
    v, u = np.mgrid[0:N, 0:N]; x, z = (u + .5) / N * 2 - 1, (v + .5) / N * 2 - 1; x, z = x / .985, z / .985; q = np.minimum(np.hypot(x, z), 1.)
    y = 1 - 1.3 * q * q; s = np.sqrt(np.maximum(1 - y * y, 0)); l = np.maximum(np.hypot(x, z), 1e-6); D = np.stack([x / l * s, y, z / l * s], -1)
    col = np.zeros((N, N, 3), np.float32); far = np.full((N, N), 60., np.float32); best = np.full((N, N), -1.)
    for (f, up), c, e in zip(sides, rgb, dep):
        f = np.array(f, float); r = np.cross(f, up); r /= np.linalg.norm(r); dn = np.cross(f, r); a = D @ f; k = F / 2 / np.tan(np.radians(FOV / 2)); w = np.maximum(a, 1e-3)
        mx, my = (F / 2 + D @ r / w * k).astype(np.float32), (F / 2 + D @ dn / w * k).astype(np.float32); ok = (a > best) & (mx >= 0) & (mx < F) & (my >= 0) & (my < F) & (a > .5)
        e = np.where(np.isfinite(e), e, 60.); C = cv2.remap(c, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); E = cv2.remap(cv2.medianBlur(cv2.medianBlur(e.astype(np.float32), 5), 5), mx, my, cv2.INTER_NEAREST, borderMode=cv2.BORDER_REPLICATE)
        col[ok] = C[ok]; far[ok] = (E / w)[ok]; best[ok] = a[ok]
    # Holes smaller than a hand belong to what is around them.
    hole = far > 45; far = np.where(hole, cv2.erode(far, np.ones((5, 5))), far)
    code = np.clip(np.log(np.clip(far, .2, 70) / .2) / 5.8, 0, 1); code = np.where(far > 45, 1, np.minimum(code, .9))
    sheet = np.hstack([col[..., ::-1], np.repeat((code * 255)[..., None], 3, -1)]).round().astype(np.uint8)
    (DATA / 'water').mkdir(exist_ok=True); o = DATA / f'water/{i}.webp'; cv2.imwrite(str(o), sheet, [cv2.IMWRITE_WEBP_QUALITY, 88]); print(o, o.stat().st_size, 'open sky', round(float((code > .95).mean()), 2)); return sheet
if __name__ == '__main__':
    i, spz, *at = sys.argv[1:]; at = [float(v) for v in at]
    w = json.load(open(DATA / 'water.json', encoding='utf8'))['places'][i]
    bake(i, spz, at, max(q['level'] for q in w))
