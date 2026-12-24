"""Compare lab runs with the frames that training never saw. Used by lab.py score."""
import json, os, re, subprocess
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

SITE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site")
WIDTH = 1280


def straight(im, c, w, h):
    """The photo as a camera without lens distortion would have taken it (COLMAP model 4)."""
    fx, fy, cx, cy, k1, k2, p1, p2 = c["p"]
    s = w / c["w"]
    v, u = np.mgrid[0:h, 0:w]
    x, y = ((u + .5) / s - cx) / fx, ((v + .5) / s - cy) / fy
    r = x * x + y * y
    d = 1 + k1 * r + k2 * r * r
    X = (x * d + 2 * p1 * x * y + p2 * (r + 2 * x * x)) * fx + cx
    Y = (y * d + p1 * (r + 2 * y * y) + 2 * p2 * x * y) * fy + cy
    k = im.shape[1] / c["w"]
    return np.stack([ndimage.map_coordinates(im[..., i], [Y * k - .5, X * k - .5], order=1, mode="nearest") for i in range(3)], -1)


def ssim(a, b):
    g = lambda z: ndimage.gaussian_filter(z, 1.5)
    a, b = a.mean(-1), b.mean(-1)
    ma, mb = g(a), g(b)
    va, vb, c = g(a * a) - ma * ma, g(b * b) - mb * mb, g(a * b) - ma * mb
    return float((((2 * ma * mb + 1e-4) * (2 * c + 9e-4)) / ((ma * ma + mb * mb + 1e-4) * (va + vb + 9e-4))).mean())


def score(lab, images):
    held = json.load(open(os.path.join(lab, "ds", "held.json")))
    runs = os.path.join(lab, "runs")
    files = {f[:-4]: f for f in os.listdir(runs) if f.endswith((".spz", ".sog"))}
    names = [f[:-4] for f in sorted(files.values(), key=lambda f: os.path.getmtime(os.path.join(runs, f)))]
    views = []
    for i, v in enumerate(held["views"]):
        c = held["cameras"][str(v["cam"])]
        assert c["model"] == 4, "only the OpenCV lens model is supported"
        s = WIDTH / c["w"]; w, h = WIDTH, round(c["h"] * s)
        fx, fy, cx, cy = (x * s for x in c["p"][:4])
        views.append({"id": i, "q": v["q"], "t": v["t"], "fx": fx, "fy": fy, "cx": cx, "cy": cy, "w": w, "h": h})
    job = os.path.join(lab, "job.json")
    json.dump({"views": views, "runs": [{"name": n, "spz": os.path.join(runs, files[n]), "out": os.path.join(lab, "views", n)} for n in names]}, open(job, "w"))
    subprocess.run(["node", "scripts/score-splats.mjs", job], cwd=SITE, check=True)
    photos = [straight(np.asarray(Image.open(os.path.join(images, v["name"])).convert("RGB"), float) / 255, held["cameras"][str(v["cam"])], q["w"], q["h"]) for v, q in zip(held["views"], views)]
    table = {}
    for n in names:
        psnr, sims, sharp = [], [], []
        for q, photo in zip(views, photos):
            a = np.asarray(Image.open(os.path.join(lab, "views", n, f"{q['id']}.png")).convert("RGB"), float) / 255
            # Training evens out exposure from frame to frame, so match overall colour before comparing.
            A = np.c_[a.reshape(-1, 3), np.ones(a.shape[0] * a.shape[1])]
            a = np.clip(A @ np.linalg.lstsq(A[::7], photo.reshape(-1, 3)[::7], rcond=None)[0], 0, 1).reshape(a.shape)
            psnr.append(-10 * np.log10(((a - photo) ** 2).mean())); sims.append(ssim(a, photo))
            e = lambda z: np.abs(ndimage.laplace(z.mean(-1))).mean()
            sharp.append(e(a) / e(photo))
        info = json.load(open(os.path.join(runs, n + ".json")))
        table[n] = {"psnr": round(float(np.mean(psnr)), 2), "worst": round(float(np.percentile(psnr, 10)), 2), "ssim": round(float(np.mean(sims)), 3),
                    "sharpness": round(float(np.mean(sharp)), 2), **info}
        print(f"{n:12}", table[n], flush=True)
    json.dump(table, open(os.path.join(lab, "scores.json"), "w"), indent=1)
    pick = [len(views) // 5, len(views) // 2, len(views) * 4 // 5]
    W, H = 640, round(640 * views[0]["h"] / WIDTH)
    sheet = Image.new("RGB", (W * len(pick), (H + 22) * (len(names) + 1)))
    d = ImageDraw.Draw(sheet)
    for r, n in enumerate(["real frame"] + names):
        d.text((6, r * (H + 22) + 5), n, fill="white")
        for c, i in enumerate(pick):
            im = Image.fromarray((photos[i] * 255).astype(np.uint8)) if r == 0 else Image.open(os.path.join(lab, "views", n, f"{i}.png")).convert("RGB")
            sheet.paste(im.resize((W, H)), (c * W, r * (H + 22) + 22))
    sheet.save(os.path.join(lab, "compare.jpg"), quality=90)
