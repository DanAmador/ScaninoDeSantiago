"""One version of a place as it would be on the site: only the points inside the square of 512 m that the site draws. No
point is merged or thinned, and the points that stay are copied bit by bit.

    python pipeline/cut.py <scan.spz> <place.json> <folder>     writes scan.spz and info.json {points, all, bytes}

place.json holds the "transform" of the place, as for site/scripts/ground.mjs. progress.py runs this with the lowest
priority. Same square as cut() of the night run, so the size is the one a published file would have.
"""
import gzip, json, os, sys
import numpy as np

HALF = 256.0  # 128 cells of 4 m, see site/scripts/ground.mjs


def turned(q, p):
    x, y, z, w = q
    m = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    return p @ m.T


def cut(raw, transform):
    """raw: an unpacked .spz. Returns the same with fewer points, and (points kept, points in all)."""
    n, version, degree, small = int.from_bytes(raw[8:12], "little"), int.from_bytes(raw[4:8], "little"), raw[12], raw[13]
    if raw[:4] != b"NGSP" or version not in (2, 3): raise SystemExit("not a scan this can read")
    parts = [9, 1, 3, 3, 4 if version == 3 else 3, 3 * ((degree + 1) ** 2 - 1)]
    if len(raw) < 16 + n * sum(parts): raise SystemExit("the scan is not complete")
    b = np.frombuffer(raw, np.uint8); at = b[16:16 + n * 9].reshape(n, 3, 3).astype(np.int32)
    at = ((at[..., 0] | at[..., 1] << 8 | at[..., 2] << 16) << 8 >> 8) / (1 << small)
    at = turned(transform.get("rotation") or [0, 0, 0, 1], at) * (transform.get("scale") or 1) + np.array(transform.get("offset") or [0, 0, 0])
    keep = (abs(at[:, 0]) < HALF) & (abs(at[:, 2]) < HALF) & (abs(at[:, 1]) < 2000)
    out, o = [raw[:8] + int(keep.sum()).to_bytes(4, "little") + raw[12:16]], 16
    for w in parts:
        if w: out.append(b[o:o + n * w].reshape(n, w)[keep].tobytes())
        o += n * w
    return b"".join(out), int(keep.sum()), n


if __name__ == "__main__":
    scan, place, folder = sys.argv[1:4]
    with gzip.open(scan) as f: raw = f.read()
    with open(place, encoding="utf8") as f: small, kept, n = cut(raw, json.load(f)["transform"])
    if kept < 1000: raise SystemExit(f"only {kept} points lie where the site draws them")
    os.makedirs(folder, exist_ok=True); to = os.path.join(folder, "scan.spz")
    with open(to, "wb") as f: f.write(gzip.compress(small, 6, mtime=0))
    with open(os.path.join(folder, "info.json"), "w") as f: json.dump({"points": kept, "all": n, "bytes": os.path.getsize(to)}, f)
