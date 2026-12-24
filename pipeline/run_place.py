"""Turn one drone place from journey.json into a web-ready splat, using Spirula Studio.

    python pipeline/run_place.py drone-0062

Raw footage is only read. Work goes to <footage>/_work/places/<id>, the splat to
<footage>/_work/splats/<id>.spz. Finished steps are skipped; delete their output to redo them.
"""
import argparse, json, math, os, re, shutil, subprocess, sys, time
from types import SimpleNamespace
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build_journey import read_srt  # noqa: E402
from rescue import aside, load, settle  # noqa: E402

FOOTAGE = os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino"))
FPS = 23.976

LUT = r"C:\ProgramData\Blackmagic Design\DaVinci Resolve\Support\LUT\DJI Mini 4 Pro D-Log M to Rec.709 V1._.cube"


def run(log, *cmd, ok=(0,), timeout=None):
    with open(log, "w", encoding="utf8", errors="replace") as f:
        try: code = subprocess.run([str(c) for c in cmd], stdout=f, stderr=subprocess.STDOUT, timeout=timeout).returncode
        except subprocess.TimeoutExpired: raise SystemExit(f"stopped after {timeout / 60:.0f} min, see {log}")
    if code not in ok:
        tail = open(log, encoding="utf8", errors="replace").read()[-1500:]
        raise SystemExit(f"failed ({code}), see {log}\n{tail}")


def finished(sparse, log):
    """True if a line-up ran to its end; one stopped halfway may lack some of its pieces."""
    if os.path.exists(os.path.join(sparse, "..", "ready")): return True  # put there by rescue.py
    return (os.path.exists(os.path.join(sparse, "0", "gauge.txt")) and os.path.exists(log)
            and "RESULT:" in open(log, encoding="utf8", errors="replace").read())


def sfm(log, exe, images, out, manifest, flags, timeout=None):
    """Line up the frames in images; the pieces go to <out>/sparse/0, 1, ..."""
    if os.path.exists(os.path.join(out, "sparse")): aside(os.path.join(out, "sparse"))
    order = [x for k in sorted(os.listdir(images)) if os.path.isdir(os.path.join(images, k)) for x in ("--sequence", k)]
    run(log, exe, "sfm", "auto", images, "-o", out, "--camera-mode", "folder", "--manifest", manifest, *order, *flags,
        ok=(0, 3), timeout=timeout)  # 3: only part of the frames aligned, the pieces are still usable
    if not os.path.exists(os.path.join(out, "sparse", "0", "gauge.txt")): raise SystemExit(f"no frames lined up, see {log}")


def clips_of(place, footage):
    """Everything about a place's clips, keyed by clip number."""
    journey = json.load(open(os.path.join(HERE, "..", "site", "public", "data", "journey.json"), encoding="utf8"))
    src = {c[-6:-2]: os.path.join(footage, c) for c in next(p["clips"] for p in journey["places"] if p["id"] == place)}
    read = {k: read_srt(v + ".SRT") for k, v in src.items()}
    src = {k: v for k, v in src.items() if read[k][1] >= 2}
    return SimpleNamespace(dir=os.path.join(footage, "_work", "places", place), src=src, exe=os.path.join(footage, "_work", "tools", "spirula", "spirula.exe"),
                           flights={k: f for k, (f, _) in read.items()}, seconds={k: s for k, (_, s) in read.items()}, total=sum(read[k][1] for k in src))


def extract(c, out, lut, every, sharp=(), timeout=None):
    """Take frames from each clip. They appear in out only once all are there, so a stopped run starts over."""
    part, end = out + ".part", time.time() + (timeout or 1e9)
    if os.path.exists(part): shutil.rmtree(part)
    os.makedirs(part)
    for k, v in c.src.items():
        n = min(every, max(1, int(c.seconds[k] * FPS / 4)))  # short clips still give a few frames
        run(os.path.join(c.dir, f"extract_{k}.log"), c.exe, "sam", "extract", v + ".MP4", "-o", os.path.join(part, k), "-s", n,
            "--scale", .5, "--blur-reject", 2 if sharp else 3, *(("--keep", n) if sharp else ()), "-q", 96, "--lut", lut, timeout=max(1, end - time.time()))
    os.rename(part, out)


def more_frames(place, timeout=None, frames=500, footage=FOOTAGE):
    """Twice the usual frames, each the sharpest of its stretch of video. Kept apart from the first set."""
    c = clips_of(place, footage)
    out = os.path.join(c.dir, "ds-more", "images")
    if not os.path.exists(out): extract(c, out, os.path.join(c.dir, "place.cube"), max(3, round(c.total * FPS / frames)), True, timeout)
    return out


def train(log, *cmd):
    """Spirula keeps its viewer open after training, so stop it once training reports done."""
    with open(log, "w", encoding="utf8", errors="replace") as f:
        p = subprocess.Popen([str(c) for c in cmd], stdout=f, stderr=subprocess.STDOUT)
        while p.poll() is None:
            time.sleep(2)
            if "Training complete. Viewer" in open(log, encoding="utf8", errors="replace").read()[-400:]:
                p.terminate()
                p.wait()
                return
    if p.returncode:
        raise SystemExit(f"training failed ({p.returncode}), see {log}")


def read_ply(path):
    with open(path, "rb") as f:
        head = b""
        while not head.endswith(b"end_header\n"):
            head += f.readline()
        names = re.findall(rb"property float (\w+)", head)
        n = int(re.search(rb"vertex (\d+)", head)[1])
        data = np.fromfile(f, np.float32, n * len(names)).reshape(n, -1)
    col = lambda k: data[:, names.index(k)]
    return np.stack([col(b"x"), col(b"y"), col(b"z")], 1), 1 / (1 + np.exp(-col(b"opacity")))


def trim(ply, out, reach=1500, faint=0.02):
    """Drop stray points: SPZ cannot store any beyond 2048 m, and nearly invisible ones only add size."""
    xyz, alpha = read_ply(ply)
    keep = (np.abs(xyz).max(1) < reach) & (alpha > faint)
    with open(ply, "rb") as f:
        head = b""
        while not head.endswith(b"end_header\n"):
            head += f.readline()
        rows = np.fromfile(f, np.uint8).reshape(len(xyz), -1)
    with open(out, "wb") as f:
        f.write(re.sub(rb"vertex \d+", b"vertex %d" % keep.sum(), head) + rows[keep].tobytes())
    print(f"kept {keep.sum()} of {len(keep)} points, {(np.abs(xyz).max(1) >= reach).sum()} were too far away", flush=True)


def describe(ply, gauge, flights):
    """Where the subject is and where to look from. Splat axes are metres east, north, up."""
    g = dict(l.split() for l in open(gauge) if l.strip() and l[0] != "#")
    if g.get("metric") != "1" or "origin_lat" not in g:
        raise SystemExit("cameras were not placed by GPS; this place needs aligning by hand")
    lat0, lon0 = float(g["origin_lat"]), float(g["origin_lon"])
    east = 111320 * math.cos(math.radians(lat0))
    fly = np.array([[(lo - lon0) * east, (la - lat0) * 110574] for f in flights for lo, la, _ in f[::12]])
    xyz, alpha = read_ply(ply)
    xyz = xyz[alpha > .3]
    mid = fly.mean(0)
    span = np.percentile(np.hypot(*(fly - mid).T), 80)
    near = xyz[np.hypot(*(xyz[:, :2] - mid).T) < max(span, 25)]
    centre = np.median(near[:, :2], 0)
    ground = np.percentile(near[:, 2], 10)
    away = (fly - centre).mean(0)
    return {
        "position": [round(lon0 + centre[0] / east, 7), round(lat0 + centre[1] / 110574, 7)],
        "transform": {"rotation": [-0.7071068, 0, 0, 0.7071068], "scale": 1,
                      "offset": [round(float(-centre[0]), 2), round(float(-ground), 2), round(float(centre[1]), 2)]},
        "view": {"azimuth": round(math.atan2(away[0], -away[1]), 3), "pitch": 0.5,
                 "distance": round(float(np.clip(span * 1.1, 35, 120)), 1)},
    }


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("place")
    a.add_argument("--footage", default=FOOTAGE)
    a.add_argument("--frames", type=int, default=250, help="target number of frames for the place")
    a.add_argument("--steps", type=int, default=7000)
    a.add_argument("--splats", type=int, default=1000000)
    a.add_argument("--lineup-only", action="store_true", help="stop before training")
    a.add_argument("--minutes", type=float, help="give up lining up after this long")
    a = a.parse_args()
    c = clips_of(a.place, a.footage)
    work, exe, d, src, flights = os.path.join(a.footage, "_work"), c.exe, c.dir, c.src, c.flights
    at = lambda *p: os.path.join(d, *p)
    settle(d)
    os.makedirs(at("ds"), exist_ok=True)
    skip = max(6, round(c.total * FPS / a.frames))
    clock = time.time()

    def step(name):
        nonlocal clock
        print(f"{name}: {time.time() - clock:.0f} s", flush=True)
        clock = time.time()

    if not os.path.exists(at("place.cube")):
        if not os.path.exists(at("probe")): extract(c, at("probe"), LUT, skip * 8)
        import glob
        from PIL import Image  # noqa: F401  (make_place_lut needs it)
        import make_place_lut as m
        stops = float(np.median([m.choose_stops(p)[0] for p in glob.glob(at("probe", "*"))]))
        run(at("lut.log"), sys.executable, os.path.join(HERE, "make_place_lut.py"), LUT,
            glob.glob(at("probe", "*"))[0], at("place.cube"), "--stops", stops)
        step(f"exposure {stops:+.2f} stops")
    if not os.path.exists(at("ds", "images")):
        extract(c, at("ds", "images"), at("place.cube"), skip)
        step("frames")
    if not finished(at("ds", "sparse"), at("sfm.log")):
        with open(at("capture.json"), "w") as f:
            json.dump({"captures": [{"prefix": k, "telemetry": (v + ".MP4").replace("\\", "/")} for k, v in src.items()]}, f)
        sfm(at("sfm.log"), exe, at("ds", "images"), at("ds"), at("capture.json"), ["--quality", "medium"], a.minutes and a.minutes * 60)
        step("cameras")
    if a.lineup_only:
        return
    if os.path.exists(at("ds", "ready")):
        saved = load(d)
        result = f"{saved.get('share', 0):.0%} of the frames, second try: {saved.get('best')}"
    else:
        result = " ".join(x or y for x, y in re.findall(r"RESULT: (.*)|Registered: (\S+) images", open(at("sfm.log"), encoding="utf8", errors="replace").read()))
    ply = at("runs", "web", "web.ply")
    if not os.path.exists(ply):
        train(at("train.log"), exe, "train", "--data", at("ds"), "--output-dir-prefix", at("runs"), "--output-dir-name",
              "web", "--num-iterations", a.steps, "--cap-max", a.splats, "--sh-degree", 0, "--distraction-robustness", "mild")
        step("training")
    os.makedirs(os.path.join(work, "splats"), exist_ok=True)
    spz = os.path.join(work, "splats", a.place + ".spz")
    trim(ply, at("runs", "web", "trimmed.ply"))
    run(at("export.log"), exe, "export", at("runs", "web", "trimmed.ply"), spz, "--sh-degree", 0, "--spz-version", 3)
    out = {"id": a.place, "asset": {"type": "splat", "source": "drone", "url": f"splats/{a.place}.spz"},
           **describe(ply, at("ds", "sparse", "0", "gauge.txt"), [flights[k] for k in src if flights[k]]),
           "alignment": result, "megabytes": round(os.path.getsize(spz) / 1e6, 1)}
    json.dump(out, open(at("result.json"), "w"), indent=1)
    step("export")
    print(json.dumps(out))


if __name__ == "__main__":
    main()
