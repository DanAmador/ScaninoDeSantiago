"""Choose the frames worth training on: sharp, evenly spread over what the camera saw.

    python pipeline/pick_frames.py measure drone-0062        how far each frame is smeared, in pixels
    python pipeline/pick_frames.py pick drone-0062 [--frames 700]

Blur is measured, not guessed: how far the picture moves between two frames, times the share of that
time the shutter stood open (from the SRT). Frames are then spaced by how much the view changes, so a
hover gives few and a fast pass many, and the sharpest frame near each point is taken.
"""
import argparse, json, os, re, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
FOOTAGE = os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino"))
WORK = os.path.join(FOOTAGE, "_work")
W, H = 480, 270          # flow is measured small, and given in pixels of a 1920 wide picture
UP = 1920 / W


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def clips(place):
    j = json.load(open(os.path.join(HERE, "..", "site", "public", "data", "journey.json"), encoding="utf8"))
    return next(p["clips"] for p in j["places"] if p["id"] == place)


def save(out, rows):
    """Written under another name first, so that a stopped run cannot leave half a file behind."""
    os.makedirs(os.path.dirname(out), exist_ok=True)
    part = f"{out}.{os.getpid()}.part"
    with open(part, "wb") as f: np.save(f, rows)
    os.replace(part, out)


def measure(clip):
    """Per frame: blur, view change since the frame before (both px at 1920 wide), and fine detail."""
    out = os.path.join(WORK, "cache", "blur", clip + ".npy")
    if os.path.exists(out): return np.load(out)
    import cv2
    srt = open(os.path.join(FOOTAGE, clip + ".SRT"), encoding="utf8", errors="replace").read()
    shutter = np.array([1 / float(x) for x in re.findall(r"shutter: 1/([\d.]+)", srt)])
    p = subprocess.Popen([ffmpeg(), "-v", "error", "-hwaccel", "cuda", "-i", os.path.join(FOOTAGE, clip + ".MP4"), "-vsync", "0", "-an",
                          "-vf", f"scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"], stdout=subprocess.PIPE, bufsize=W * H * 8)
    dis, last, rows = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_ULTRAFAST), None, []
    while len(b := p.stdout.read(W * H)) == W * H:
        im = np.frombuffer(b, np.uint8).reshape(H, W)
        move, side = 0.0, 0.0
        if last is not None:
            f = dis.calc(last, im, None)[8:-8:4, 8:-8:4]
            m = np.hypot(f[..., 0], f[..., 1])
            side, move = float(np.percentile(m, 75)), float(np.median(m))
        rows.append((side * UP, move * UP, cv2.Laplacian(im, cv2.CV_32F).std()))
        last = im
    p.stdout.close()
    code, want = p.wait(), srt.count("FrameCnt")
    r = np.array(rows, np.float32)
    # A decoder that gives up half way must not pass for a short clip, now or in later runs.
    if code or len(r) < 3 or len(r) < want - 5: raise SystemExit(f"{clip}: read {len(r)} of {want} frames, ffmpeg ended with {code}")
    fps = 23.976
    # The shutter opens within the frame, so average the movement before and after it.
    side = np.r_[r[1, 0], r[1:, 0]]; side = (side + np.r_[side[1:], side[-1]]) / 2
    s = np.resize(shutter, len(r)) if len(shutter) >= len(r) else np.pad(shutter, (0, len(r) - len(shutter)), "edge")
    r[:, 0] = side * fps * s[:len(r)]
    save(out, r)
    return r


def pick(rows, frames, limit=4.0, step_min=30.0, step_max=90.0, useless=10.0):
    """rows: {clip key: measured array}. Returns frames to train on, extra frames only for the
    camera line-up (both {clip key: frame numbers}), and the step in px."""
    total = sum(r[:, 1].sum() for r in rows.values())
    step = min(max(step_min, total / frames), step_max)
    out, bridges = {}, {}
    for k, r in rows.items():
        path = np.cumsum(r[:, 1]); chosen, extra = [], []
        for a in np.arange(0, path[-1] + 1e-3, step):
            i, j = np.searchsorted(path, [a, a + step])
            j = min(max(j, i + 1), len(r))
            if i >= len(r): break
            n = np.arange(i, j)
            score = r[n, 0] + 0.15 * step / 30 * np.abs(path[n] - a - step / 2) / step  # sharp first, then centred
            n = int(n[score.argmin()])
            if r[n, 0] > useless:
                # Too smeared to train on, but it can still tie the cameras on both sides together.
                if path[n] - path[max([0] + chosen[-1:] + extra[-1:])] > 250: extra.append(n)
                continue
            # Leave out smeared frames, unless that would tear a hole in the camera path.
            if r[n, 0] > limit and chosen and path[n] - path[chosen[-1]] < 6 * step and path[n] - path[chosen[-1]] < 250: continue
            if chosen and n <= chosen[-1]: continue
            chosen.append(n)
        out[k], bridges[k] = chosen, extra
    return out, bridges, step


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["measure", "pick"]); a.add_argument("places", nargs="+")
    a.add_argument("--frames", type=int, default=700); a.add_argument("--limit", type=float, default=4.0)
    a = a.parse_args()
    for place in a.places:
        rows = {c[-6:-2]: measure(c) for c in clips(place)}
        r = np.concatenate(list(rows.values())); q = np.percentile(r[:, 0], [10, 50, 90])
        line = f"{place}: {len(r)} frames, smear 10/50/90% {q[0]:.1f}/{q[1]:.1f}/{q[2]:.1f} px, under 1.5 px {np.mean(r[:, 0] < 1.5):.0%}"
        if a.what == "pick":
            got, bridges, step = pick(rows, a.frames, a.limit)
            b = np.concatenate([rows[k][v, 0] for k, v in got.items() if v])
            line += f" | picked {len(b)} (+{sum(map(len, bridges.values()))} for line-up only), every {step:.0f} px, smear median {np.median(b):.1f}, worst {b.max():.1f}, over limit {np.mean(b > a.limit):.0%}"
            json.dump({"frames": got, "bridges": bridges, "step": step}, open(os.path.join(WORK, "cache", "blur", place + ".json"), "w"))
        print(line, flush=True)


if __name__ == "__main__":
    main()
