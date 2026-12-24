"""The camera's own direction for every frame, from the hidden data track (djmd) of DJI videos.

    python pipeline/gimbal.py DJI_20240525132605_0050_D

read() gives pitch, roll and yaw in degrees per frame (yaw clockwise from north, pitch below the horizon is
negative). It is not given to Spirula, which would believe the compass; it checks the line-up afterwards.
"""
import os, struct, subprocess, sys
import numpy as np
from pick_frames import FOOTAGE, WORK, ffmpeg, save


def number(b, o):
    r = s = 0
    while True:
        c = b[o]; o += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, o


def fields(b):
    """One level of a protobuf message as (field, value) pairs."""
    o = 0
    while o < len(b):
        k, o = number(b, o)
        if k & 7 == 0: v, o = number(b, o)
        elif k & 7 == 2:
            n, o = number(b, o); v = b[o:o + n]; o += n
        elif k & 7 in (1, 5):
            n = 8 if k & 7 == 1 else 4; v = b[o:o + n]; o += n
        else: raise ValueError("not a DJI data track")
        yield k >> 3, v


def read(clip):
    out = os.path.join(WORK, "cache", "gimbal", clip + ".npy")
    if os.path.exists(out): return np.load(out)
    b = subprocess.run([ffmpeg(), "-v", "error", "-i", os.path.join(FOOTAGE, clip + ".MP4"), "-map", "0:1", "-c", "copy", "-f", "data", "-"], capture_output=True, check=True).stdout
    rows = []
    for f, frame in fields(b):
        if f != 3: continue
        g = dict(fields(dict(fields(frame)).get(4, b"")))
        a = dict(fields(g[3])) if 3 in g else {}
        signed = lambda v: (v - (1 << 64) if v >> 63 else v) / 10
        rows.append([signed(a.get(i, 0)) for i in (1, 2, 3)] if a else [np.nan] * 3)
    r = np.array(rows, np.float32).reshape(-1, 3)
    save(out, r)
    return r


def errors(images, flights):
    """{clip number: rows of (tilt error, heading error in degrees, index into images)} for lined-up cameras.

    images: records from rescue.read, axes east, north, up; flights: {clip number: read()}. Tilt is good to
    about a degree. Heading carries a steady compass error, up to 40 degrees, so only its steadiness counts.
    """
    from rescue import rotation
    out = {}
    for i, (_, pose, _, name, _) in enumerate(images):
        k, n = name.decode().split("/"); g = flights.get(k); n = int(n[:5])
        if g is None or n >= len(g) or np.isnan(g[n]).any(): continue
        v = rotation(pose[:4])[2]
        out.setdefault(k, []).append((np.degrees(np.arcsin(np.clip(v[2], -1, 1))) - g[n][0], turn(np.degrees(np.arctan2(v[0], v[1])) - g[n][2]), i))
    return {k: np.array(v) for k, v in out.items()}


def turn(d): return (np.asarray(d) + 180) % 360 - 180


def middle(d):
    """Median of angles, safe across +-180."""
    a = np.median(np.cos(np.radians(d))), np.median(np.sin(np.radians(d)))
    return float(np.degrees(np.arctan2(a[1], a[0])))


def trusted(images, flights, tilt=5, heading=10):
    """Names of the cameras that point where the gimbal says."""
    good, seen = set(), set()
    for v in errors(images, flights).values():
        ok = (abs(v[:, 0]) < tilt) & (abs(turn(v[:, 1] - middle(v[:, 1]))) < heading)
        seen |= {images[int(i)][3].decode() for i in v[:, 2]}; good |= {images[int(i)][3].decode() for i in v[ok, 2]}
    return good | {im[3].decode() for im in images if im[3].decode() not in seen}  # no reading: cannot say


if __name__ == "__main__":
    r = read(sys.argv[1]); print(len(r), "frames; pitch, roll, yaw:", r[0], r[len(r) // 2], r[-1])
