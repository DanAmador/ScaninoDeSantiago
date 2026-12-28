"""Do all versions of a place share one set of axes? Offset between point clouds (metres), by nearest neighbours. Reads only."""
import gzip, sys
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
work = Path(__file__).resolve().parents[3]
def pts(f):
    b = gzip.decompress(Path(f).read_bytes()); n = int.from_bytes(b[8:12], "little"); frac = 1 / (1 << b[13])
    r = np.frombuffer(b, np.uint8, n * 9, 16).reshape(n, 3, 3).astype(np.int32); v = r[..., 0] | r[..., 1] << 8 | r[..., 2] << 16; v = np.where(v & 0x800000, v - 0x1000000, v) * frac
    a = np.frombuffer(b, np.uint8, n, 16 + n * 9); s = np.frombuffer(b, np.uint8, n * 3, 16 + n * 13).reshape(n, 3)
    size = np.exp(s / 16 - 10).max(1); return v[(a > 150) & (size < .5)]
def shift(A, B, R=60):
    A = A[np.hypot(*(A[:, :2] - np.median(A[:, :2], 0)).T) < R]; A = A[np.random.default_rng(0).choice(len(A), min(20000, len(A)), False)]; t = cKDTree(B); d = np.zeros(3)
    for _ in range(40):
        q, i = t.query(A + d, workers=2); k = q < np.quantile(q, .7); d += np.median(B[i[k]] - (A + d)[k], 0) 
    return d.round(2), np.median(q).round(3)
for id, base, others in (("drone-0062", "standard", ["half-the-frames", "full-width", "long"]), ("drone-0084", "full-width", ["soft-solid", "soft-shadows", "soft-solid-clean"])):
    A = pts(work / f"prep/{id}/runs/{base}.spz"); print(id, base, len(A))
    for o in others: print("   ", o, *shift(A, pts(work / f"prep/{id}/runs/{o}.spz")))
    if id == "drone-0062": print("    published splat, earlier line-up", *shift(A, pts(work / "splats/drone-0062.spz")))
