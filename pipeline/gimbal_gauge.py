"""Metres, north and up for a line-up that GPS alone cannot place, from the gimbal's stored direction.

    python pipeline/gimbal_gauge.py drone-0055 --sight 0055/00022.jpg 75 2207 -8.873499 41.751077

For a flight along one straight line (0055 only sinks 60 m) GPS gives size and position but says nothing about the
turn around that line. The gimbal knows which way was up to about a degree. Its compass can be 80 degrees out, so the
heading comes from a landmark: --sight names a frame, the pixel where it is seen, and its longitude and latitude on the
map. For 0055 that is Montedor lighthouse, 960 m away, so a few metres of GPS error turn the scan by only 0.3 degrees.
(--heading gives the compass error directly.) Nothing in _work/prep is changed: the moved model and its gauge.txt go to
out/<place>/sparse/0, ready to train from.

    python pipeline/gimbal_gauge.py --test      the same sum for short pieces of flights whose answer is known
"""
import argparse, json, math, os, struct, sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import rescue  # noqa: E402
from build_journey import read_srt  # noqa: E402

FOOTAGE = Path(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
PREP = FOOTAGE / "_work/prep"
OUT = HERE.parent / "out"
AXIS = -0.43  # the lens looks this much lower than the gimbal says; middle of 60 clips lined up by GPS


def cameras(folder):
    """[(name, turn world to camera, centre)] without reading the points."""
    b, o, out = (Path(folder) / "images.bin").read_bytes(), 8, []
    for _ in range(struct.unpack_from("<Q", b)[0]):
        pose = np.array(struct.unpack_from("<7d", b, o + 4)); e = b.index(b"\0", o + 64)
        r = rescue.rotation(pose[:4]); out.append((b[o + 64:e].decode(), r, -r.T @ pose[4:]))
        o = e + 9 + 24 * struct.unpack_from("<Q", b, e + 1)[0]
    return out


def looking(pitch, roll, yaw):
    """Turn from (east, north, up) to a camera (right, down, forward)."""
    p, r, y = np.radians([pitch + AXIS, roll, yaw])
    f = np.array([math.cos(p) * math.sin(y), math.cos(p) * math.cos(y), math.sin(p)])
    a = np.array([math.cos(y), -math.sin(y), 0]); d = np.cross(f, a)
    return np.stack([a * math.cos(r) + d * math.sin(r), d * math.cos(r) - a * math.sin(r), f])


def metres(lat):
    """Metres in a degree of longitude and of latitude (WGS-84)."""
    f = math.radians(lat)
    return 111412.84 * math.cos(f) - 93.5 * math.cos(3 * f), 111132.954 - 559.822 * math.cos(2 * f) + 1.175 * math.cos(4 * f)


def level(cams, gimbal):
    """Mean turn from the model to (roughly east, roughly north, up), and how far single frames stray from it."""
    turns = np.array([looking(*gimbal[int(n[-9:-4])]).T @ r for n, r, _ in cams])
    w = np.ones(len(turns))
    for _ in range(8):  # frames taken while the gimbal swings count less
        u, _, v = np.linalg.svd((turns * w[:, None, None]).sum(0)); mean = u @ np.diag([1, 1, np.linalg.det(u @ v)]) @ v
        off = np.array([rescue.degrees(t @ mean.T) for t in turns]); w = 1 / (1 + (off / 1.5) ** 2)
    return mean, off


def scale(cams, turn, gps):
    """Size and position: least squares of the levelled camera path on GPS, for a known heading."""
    a = np.array([turn @ c for _, _, c in cams]); b = np.array([gps[int(n[-9:-4])] for n, _, _ in cams])
    w = np.ones(len(a))
    for _ in range(10):
        ma, mb = np.average(a, 0, w), np.average(b, 0, w)
        s = (w[:, None] * (a - ma) * (b - mb)).sum() / (w[:, None] * (a - ma) ** 2).sum()
        r = np.linalg.norm(s * (a - ma) - (b - mb), axis=1); w = 1 / (1 + (r / .7) ** 2)
    return float(s), mb - s * ma, r


def about_up(deg):
    """Turn clockwise seen from above, as compass headings count."""
    a = math.radians(deg)
    return np.array([[math.cos(a), math.sin(a), 0], [-math.sin(a), math.cos(a), 0], [0, 0, 1]])


def track(clip, origin=None):
    f = np.array(read_srt(str(FOOTAGE / (clip + ".SRT")))[0]); o = np.array(origin if origin is not None else np.median(f, 0))
    mx, my = metres(o[1])
    return np.c_[(f[:, 0] - o[0]) * mx, (f[:, 1] - o[1]) * my, f[:, 2] - (o[2] if origin is not None else 0)], o


def solve(cams, clip, heading):
    g = np.load(FOOTAGE / f"_work/cache/gimbal/{clip}.npy"); gps, o = track(clip)
    mean, off = level(cams, g)
    turn = about_up(heading) @ mean
    s, t, miss = scale(cams, turn, gps)
    return turn, s, t, o, off, miss


def place(pid, heading, way="standard"):
    d = PREP / pid; info = json.loads((d / "frames.json").read_text())
    src = d / "align" / way / "sparse/0"
    turn, s, t, o, off, miss = solve(cameras(src), info["clips"][0], heading)
    cams, ims, pts = rescue.read(str(src))
    moved = []
    for i, pose, cam, name, obs in ims:
        r = rescue.rotation(pose[:4]); c = s * turn @ (-r.T @ pose[4:]) + t; r = r @ turn.T
        k = np.array([[r[0, 0] - r[1, 1] - r[2, 2], 0, 0, 0], [r[0, 1] + r[1, 0], r[1, 1] - r[0, 0] - r[2, 2], 0, 0],
                      [r[0, 2] + r[2, 0], r[1, 2] + r[2, 1], r[2, 2] - r[0, 0] - r[1, 1], 0],
                      [r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1], np.trace(r)]])
        q = np.linalg.eigh(k)[1][[3, 0, 1, 2], -1]
        assert rescue.degrees(rescue.rotation(q) @ r.T) < .01
        moved.append((i, np.concatenate([q, -r @ c]), cam, name, obs))
    out = OUT / pid / "sparse/0"
    rescue.write(str(out), cams, moved, [(i, s * turn @ x + t, b, k) for i, x, b, k in pts])
    (out / "gauge.txt").write_text(f"""# Placed by pipeline/gimbal_gauge.py: up from the gimbal, size and position from GPS, heading error {heading:.2f} degrees.
oriented 1
metric 1
up sensors
scale gps
scale_sigma {1.0 / max(np.ptp(track(info['clips'][0])[0], 0).max(), 1) / 2:.4g}
# x east, y north of this WGS-84 point, in metres
origin_lat {o[1]:.9f}
origin_lon {o[0]:.9f}
origin_alt 0.000
alt_source dji-srt
""")
    np.savetxt(OUT / pid / "transform.txt", np.vstack([np.c_[s * turn, t], [0, 0, 0, 1]]), header="line-up to metres east, north, up of the gauge origin; 4x4")
    print(f"{pid}: 1 unit = {s:.3f} m, frames stray {np.median(off):.2f} deg (median) from one up, camera path misses GPS by {np.median(miss):.2f} m (median), {miss.max():.2f} m at most")
    return out


def lean(cams, clips):
    """Degrees the scan must rise towards the east and the north to agree with the gimbal, and how evenly the flight
    looked around (0 to 1; below about 0.2 the answer means little)."""
    rows = []
    for k, clip in clips.items():
        g = np.load(FOOTAGE / f"_work/cache/gimbal/{clip}.npy")
        for n, r, _ in cams:
            i = int(n[-9:-4])
            if not n.startswith(k + "/") or i >= len(g) or np.isnan(g[i]).any(): continue
            az = math.atan2(r[2, 0], r[2, 1])
            rows.append((math.sin(az), math.cos(az), math.degrees(math.asin(np.clip(r[2, 2], -1, 1))) - g[i, 0] - AXIS))
    if len(rows) < 20: return 0.0, 0.0, 0.0
    a = np.array(rows); x, y = a[:, :2], a[:, 2]; w = np.ones(len(a))
    for _ in range(10):
        s = np.linalg.solve((x * w[:, None]).T @ x + np.eye(2) * 1e-3 * len(x), (x * w[:, None]).T @ y); w = 1 / (1 + ((y - x @ s) / .7) ** 2)
    return -float(s[0]), -float(s[1]), float(2 * np.linalg.eigvalsh(np.cov(x.T, bias=True))[0])


def bearing(folder, frame, u, v, lon, lat):
    """Heading error from a landmark on the map seen at pixel u, v of a frame: the camera's direction needs only the levelled model."""
    g = rescue.gauge(str(folder)); mx, my = metres(float(g["origin_lat"]))
    b = (Path(folder) / "cameras.bin").read_bytes(); model, w, h = struct.unpack_from("<iQQ", b, 12)
    if model != 4: raise SystemExit("only written for the OPENCV lens model")
    fx, fy, cx, cy, k1, k2, p1, p2 = struct.unpack_from("<8d", b, 32)
    a, c = (u - cx) / fx, (v - cy) / fy; x, y = a, c
    for _ in range(20):
        r = x * x + y * y; d = 1 + k1 * r + k2 * r * r
        x, y = (a - 2 * p1 * x * y - p2 * (r + 2 * x * x)) / d, (c - p1 * (r + 2 * y * y) - 2 * p2 * x * y) / d
    _, r, at = next(q for q in cameras(folder) if q[0] == frame); seen = r.T @ [x, y, 1]
    to = [(lon - float(g["origin_lon"])) * mx - at[0], (lat - float(g["origin_lat"])) * my - at[1]]
    return float((math.degrees(math.atan2(*to)) - math.degrees(math.atan2(seen[0], seen[1])) + 180) % 360 - 180), math.hypot(*to)


def test():
    """Cut 18-second pieces out of flights placed by GPS, forget their placing, and find up and size again from the gimbal."""
    rows = []
    for d in sorted(PREP.glob("drone-*")):
        try: way = json.loads((d / "lineup.json").read_text())["best"]
        except (FileNotFoundError, KeyError): continue
        folder = d / "align" / way / "joined"
        if not (folder / "images.bin").exists(): continue
        clips = {c[-6:-2]: c for c in json.loads((d / "frames.json").read_text())["clips"]}
        everyone = cameras(folder)
        for k, clip in clips.items():
            own = [c for c in everyone if c[0].startswith(k + "/")]
            gps, _ = track(clip); own = [c for c in own if int(c[0][-9:-4]) < len(gps)]
            for start in range(0, 20000, 440):
                cams = [c for c in own if start <= int(c[0][-9:-4]) < start + 440]
                if len(cams) < 25: continue
                path = gps[[int(c[0][-9:-4]) for c in cams]]
                if np.ptp(path, 0).max() < 25: continue
                m = level(cams, np.load(FOOTAGE / f"_work/cache/gimbal/{clip}.npy"))[0]
                turn, s, *_ = solve(cams, clip, -math.degrees(math.atan2(m[0, 1], m[0, 0])))
                tilt = math.degrees(math.acos(min(1, turn[2, 2])))  # the true answer is no turn except about up
                rows.append((d.name, k, tilt, s, np.ptp(path[:, 2]) > 3 * np.hypot(*np.ptp(path[:, :2], 0))))
    t, s = np.array([r[2] for r in rows]), np.array([r[3] for r in rows])
    print(f"{len(rows)} pieces of {len({r[0] for r in rows})} places; up is off by {np.median(t):.2f} deg (median), {np.percentile(t, 90):.2f} (90%), {t.max():.2f} (worst)")
    print(f"size is off by {np.median(abs(s - 1)):.1%} (median), {np.percentile(abs(s - 1), 90):.1%} (90%)")
    for r in rows:
        if r[4] or r[2] > 2: print(f"  {r[0]} clip {r[1]}: up {r[2]:.2f} deg, size {r[3]:.3f}{', straight up or down like 0055' if r[4] else ''}")


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("place", nargs="?"); a.add_argument("--heading", type=float, default=0); a.add_argument("--sight", nargs=5, metavar=("FRAME", "X", "Y", "LON", "LAT"))
    a.add_argument("--test", action="store_true")
    a = a.parse_args()
    if a.test: test()
    elif a.place:
        if a.sight:
            for _ in range(3):  # the camera's own position moves a little with the heading
                more, far = bearing(place(a.place, a.heading), a.sight[0], *map(float, a.sight[1:])); a.heading += more
            print(f"landmark {far:.0f} m away, compass error {a.heading:.2f} degrees")
        print(place(a.place, a.heading))
    else: sys.exit(__doc__)
