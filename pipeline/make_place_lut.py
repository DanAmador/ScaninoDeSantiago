"""Bake one exposure offset for a place into the DJI log-to-Rec.709 table.

Measures frames already graded with the plain table, so every frame of a place gets
the same correction and the lift is applied to the 10-bit source. The base table is
DJI's file and is not included in this repository.
"""
import argparse, glob, os
import numpy as np
from PIL import Image

GAMMA = 2.4
KNEE = 0.8


def exposure(rgb, stops):
    """Gain in linear light; values above KNEE roll off so highlights do not clip."""
    v = (np.clip(rgb, 0, None) ** GAMMA * 2.0 ** stops) ** (1 / GAMMA)
    over = v > KNEE
    v[over] = KNEE + (1 - KNEE) * (1 - np.exp(-(v[over] - KNEE) / (1 - KNEE)))
    return v


def lift_shadows(rgb, amount):
    """Brighten only the dark end. All three channels get the same factor, so hues stay; one curve per place keeps every frame alike."""
    y = np.clip(rgb @ [.2126, .7152, .0722], 1e-4, None)
    return np.clip(rgb * (1 + np.exp(-(y / .22) ** 1.5) * amount * (.16 / (y + .05)) ** .55)[:, None], 0, 1)


def choose_stops(images, mid=0.42, limit=2.0):
    """Stops that bring the median brightness to `mid`; never darkens, never exceeds limit."""
    files = sorted(glob.glob(os.path.join(images, "*.jpg")))
    files = files[::max(1, len(files) // 24)]
    if not files:
        raise SystemExit(f"no .jpg frames in {images}")
    luma = [np.asarray(Image.open(f).convert("L").resize((192, 108))) for f in files]
    median = max(np.median(luma) / 255, 1e-3)
    return float(np.clip(GAMMA * np.log2(mid / median), 0, limit)), float(median)


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("base"); a.add_argument("images"); a.add_argument("out")
    a.add_argument("--stops", type=float, help="set by hand instead of measuring")
    a.add_argument("--shadows", type=float, default=0, help="open crushed shadows, 0 to 1.2")
    a = a.parse_args()
    stops, median = (a.stops, None) if a.stops is not None else choose_stops(a.images)
    lines = [l.split() for l in open(a.base, encoding="utf8", errors="replace")]
    size = next(int(l[1]) for l in lines if l and l[0] == "LUT_3D_SIZE")
    rows = np.array([[float(x) for x in l] for l in lines if len(l) == 3 and l[0][0] in "-.0123456789"])
    assert len(rows) == size ** 3, f"expected {size ** 3} entries, found {len(rows)}"
    with open(a.out, "w") as f:
        f.write(f"# exposure {stops:+.2f} stops, shadows {a.shadows:g}\nLUT_3D_SIZE {size}\n")
        f.writelines("%.6f %.6f %.6f\n" % tuple(r) for r in lift_shadows(exposure(rows, stops), a.shadows))
    print(("" if median is None else f"median brightness {median:.3f}, ") + f"exposure {stops:+.2f} stops")


if __name__ == "__main__":
    main()
