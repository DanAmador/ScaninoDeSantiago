"""Find out what works before spending a night on it.

    python pipeline/lab.py survey                    every drone place: length, coverage, height, blur risk (no GPU)
    python pipeline/lab.py align drone-0015          try several ways of lining up the frames
    python pipeline/lab.py train drone-0062 [names]  train variants without every 8th frame
    python pipeline/lab.py score drone-0062          compare each variant with the frames it never saw

Everything goes to <footage>/_work/lab. Finished runs are skipped, so any command can be stopped and
started again. Scores come from site/scripts/score-splats.mjs, which draws the splat as the site does.
"""
import argparse, json, math, os, re, statistics, struct, subprocess, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build_journey import read_srt  # noqa: E402
from rescue import TRIES as ALIGN  # noqa: E402
from run_place import FOOTAGE, finished, run, sfm, train, trim  # noqa: E402

WORK = os.path.join(FOOTAGE, "_work")
EXE = os.path.join(WORK, "tools", "spirula", "spirula.exe")
HOLD = 8
BASE = {"num-iterations": 7000, "cap-max": 1000000, "sh-degree": 0, "distraction-robustness": "mild"}
TRAIN = {
    "now": {},
    "half-size": {"cap-max": 500000},
    "clean": {"floater-suppression": "moderate"},
    "long-half": {"num-iterations": 15000, "cap-max": 500000, "floater-suppression": "moderate"},
    "long": {"num-iterations": 15000, "floater-suppression": "moderate"},
}


def cool(limit=78, wait=420):
    """Let the graphics card cool down between jobs, or it slows itself down."""
    end = time.time() + wait
    while time.time() < end:
        t = float(subprocess.run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader"], capture_output=True, text=True).stdout.split()[0])
        if t < limit: return t
        time.sleep(10)
    return t


def places():
    j = json.load(open(os.path.join(HERE, "..", "site", "public", "data", "journey.json"), encoding="utf8"))
    return [p for p in j["places"] if p.get("clips")]


def measure(p):
    """How risky one place is: length, coverage, height, blur, and how much neighbouring frames overlap."""
    blur, heights, speeds, total = [], [], [], 0
    for c in p["clips"]:
        t = open(os.path.join(FOOTAGE, c + ".SRT"), encoding="utf8", errors="replace").read()
        fixes, seconds = read_srt(os.path.join(FOOTAGE, c + ".SRT"))
        if seconds >= 2: total += seconds
        shut = [1 / float(x) for x in re.findall(r"shutter: 1/([\d.]+)", t)]
        high = [float(x) for x in re.findall(r"rel_alt: (-?[\d.]+)", t)]
        if len(fixes) < 48 or not shut or not high: continue
        rate = len(fixes) / max(seconds, 1)
        k = max(1, int(rate))
        for i in range(k, len(fixes), k):
            a, b = fixes[i - k], fixes[i]
            v = math.hypot((b[0] - a[0]) * 83500, (b[1] - a[1]) * 111000, b[2] - a[2]) * rate / k
            h = max(high[min(i, len(high) - 1)], 5)
            speeds.append((v, h)); heights.append(h)
            blur.append(v * shut[min(i, len(shut) - 1)] / (h * 1.3) * 1350)  # pixels in a 1920 wide frame
    r = {"id": p["id"], "clips": len(p["clips"]), "seconds": p["seconds"], "coverage": p["coverage"],
         "height": round(statistics.median(heights)) if heights else None,
         "speed": round(statistics.median(v for v, _ in speeds), 1) if speeds else None,
         "blur": round(float(np.percentile(blur, 75)), 1) if blur else None}
    # Share of the view kept from one frame to the next, at the usual 250 frames per place.
    every = max(6, round(total * 23.976 / 250)) / 23.976
    r["overlap"] = round(max(0.0, 1 - float(np.percentile([v * every / (h * 1.3) for v, h in speeds], 75))), 2) if speeds else None
    why = []
    if r["seconds"] < 12: why.append("very short")
    if r["coverage"] < 120: why.append("one side only")
    if (r["blur"] or 0) > 8: why.append("motion blur")  # the church, which came out well, measures 3.5
    if r["overlap"] is not None and r["overlap"] < .7: why.append("little overlap")
    if (r["height"] or 99) < 8: why.append("very low")
    r["risk"] = why
    r["group"] = "least likely" if "very short" in why and len(why) > 1 else "check closely" if why or r["coverage"] < 300 else "strong"
    return r


def survey():
    rows = [measure(p) for p in places()]
    out = os.path.join(WORK, "lab"); os.makedirs(out, exist_ok=True)
    json.dump(rows, open(os.path.join(out, "survey.json"), "w"), indent=1)
    print(f"{'place':11} clips  sec  cover height speed blur overlap  group")
    for r in sorted(rows, key=lambda r: (r["group"], -r["seconds"])):
        print(f"{r['id']:11} {r['clips']:5} {r['seconds']:4} {r['coverage']:5}  {str(r['height']):>5} {str(r['speed']):>5} {str(r['blur']):>4} {str(r['overlap']):>7}  {r['group']}: {', '.join(r['risk'])}")


def line_up(place, name, flags, images=None, seconds=None):
    """One way of lining up a place's frames, skipped if finished. Returns the folder of the pieces."""
    src, d = os.path.join(WORK, "places", place), os.path.join(WORK, "lab", place, "align")
    o, log = os.path.join(d, name), os.path.join(d, name + ".log")
    if not finished(os.path.join(o, "sparse"), log):
        os.makedirs(o, exist_ok=True)
        start = time.time(); cool()
        left = None if seconds is None else max(1, seconds - (time.time() - start))
        sfm(log, EXE, images or os.path.join(src, "ds", "images"), o, os.path.join(src, "capture.json"), flags, left)
    return os.path.join(o, "sparse")


def align(place, names):
    for n in names or ALIGN:
        if n not in ALIGN: raise SystemExit(f"unknown way to line up: {n} (there are {', '.join(ALIGN)})")
        line_up(place, n, ALIGN[n])
        t = open(os.path.join(WORK, "lab", place, "align", n + ".log"), encoding="utf8", errors="replace").read()
        print(n, "|", " ".join(re.findall(r"Total: (\S+)", t)[-1:]), "|", *re.findall(r"RESULT: ([^.]*\.\d+ px)", t), "|", *re.findall(r"covering \S+ distinct", t),
              "| pieces:", *re.findall(r"Wrote model \d+ \((\d+) images", t), flush=True)


def split(place):
    """A copy of the lined-up frames without every 8th one."""
    src, out = os.path.join(WORK, "places", place, "ds"), os.path.join(WORK, "lab", place, "ds")
    s0, o0 = os.path.join(src, "sparse", "0"), os.path.join(out, "sparse", "0")
    if os.path.exists(os.path.join(out, "held.json")): return out
    os.makedirs(o0, exist_ok=True)
    b = open(os.path.join(s0, "images.bin"), "rb").read()
    n, o, recs = struct.unpack_from("<Q", b)[0], 8, []
    for _ in range(n):
        a = o
        head = struct.unpack_from("<I7dI", b, o); o += 64
        e = b.index(b"\0", o); name = b[o:e].decode(); o = e + 1
        o += 8 + 24 * struct.unpack_from("<Q", b, o)[0]
        recs.append((name, head, b[a:o]))
    recs.sort(key=lambda r: r[0])
    held, keep = recs[HOLD // 2::HOLD], [r for i, r in enumerate(recs) if i % HOLD != HOLD // 2]
    gone = {r[1][0] for r in held}
    open(os.path.join(o0, "images.bin"), "wb").write(struct.pack("<Q", len(keep)) + b"".join(r[2] for r in keep))
    b = open(os.path.join(s0, "points3D.bin"), "rb").read()
    n, o, pts = struct.unpack_from("<Q", b)[0], 8, []
    for _ in range(n):
        m = struct.unpack_from("<Q", b, o + 43)[0]
        track = np.frombuffer(b, "<u4", 2 * m, o + 51).reshape(-1, 2)
        track = track[~np.isin(track[:, 0], list(gone))]
        if len(track) >= 2: pts.append(b[o:o + 43] + struct.pack("<Q", len(track)) + track.tobytes())
        o += 51 + 8 * m
    open(os.path.join(o0, "points3D.bin"), "wb").write(struct.pack("<Q", len(pts)) + b"".join(pts))
    for f in ("cameras.bin", "gauge.txt"):
        open(os.path.join(o0, f), "wb").write(open(os.path.join(s0, f), "rb").read())
    for name, *_ in keep:
        t = os.path.join(out, "images", name); os.makedirs(os.path.dirname(t), exist_ok=True)
        if not os.path.exists(t): os.link(os.path.join(src, "images", name), t)
    b, cams = open(os.path.join(s0, "cameras.bin"), "rb").read(), {}
    o = 8
    for _ in range(struct.unpack_from("<Q", b)[0]):
        cid, model, w, h = struct.unpack_from("<IiQQ", b, o); o += 24
        k = {0: 3, 1: 4, 2: 4, 3: 5, 4: 8}[model]
        cams[cid] = {"model": model, "w": w, "h": h, "p": struct.unpack_from(f"<{k}d", b, o)}; o += 8 * k
    json.dump({"cameras": cams, "views": [{"name": r[0], "q": r[1][1:5], "t": r[1][5:8], "cam": r[1][8]} for r in held]}, open(os.path.join(out, "held.json"), "w"))
    print(f"{len(keep)} frames to train on, {len(held)} held back", flush=True)
    return out


def variants(place, names):
    ds, d = split(place), os.path.join(WORK, "lab", place, "runs")
    os.makedirs(d, exist_ok=True)
    for n in names or TRAIN:
        spz = os.path.join(d, n + ".spz")
        if os.path.exists(spz): continue
        t, start = cool(), time.time()
        flags = [x for k, v in {**BASE, **TRAIN[n]}.items() for x in ("--" + k, v)]
        train(os.path.join(d, n + ".log"), EXE, "train", "--data", ds, "--output-dir-prefix", d, "--output-dir-name", n, *flags)
        ply = next(os.path.join(d, n, f) for f in os.listdir(os.path.join(d, n)) if f.endswith(".ply"))
        trim(ply, os.path.join(d, n, "trimmed.ply"))
        run(os.path.join(d, n + "-export.log"), EXE, "export", os.path.join(d, n, "trimmed.ply"), spz, "--sh-degree", 0, "--spz-version", 3)
        json.dump({"minutes": round((time.time() - start) / 60, 1), "start_temp": t, "megabytes": round(os.path.getsize(spz) / 1e6, 1)}, open(os.path.join(d, n + ".json"), "w"))
        print(n, open(os.path.join(d, n + ".json")).read(), flush=True)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["survey", "align", "train", "score"])
    a.add_argument("place", nargs="?")
    a.add_argument("names", nargs="*")
    a = a.parse_args()
    if a.what == "survey": survey()
    elif a.what == "align": align(a.place, a.names)
    elif a.what == "train": variants(a.place, a.names)
    else:
        from score import score
        score(os.path.join(WORK, "lab", a.place), os.path.join(WORK, "places", a.place, "ds", "images"))


if __name__ == "__main__":
    main()
