"""Everything before training, for every drone place: colour, sharp frames, camera line-up. Never trains.

    python pipeline/prepare.py run [places]      all places, or only these; safe to stop and start again
    python pipeline/prepare.py status            what is ready to train

Work goes to <footage>/_work/prep/<place>, apart from earlier results. The first pass prepares every place and
lines it up once. The second gives weak places stronger matching. Learned matching (ALIKED + LightGlue) makes
Spirula download its models, so it is only used once the file _work/prep/learned-ok exists.
"""
import argparse, json, os, queue, shutil, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gimbal, make_place_lut as grade, pick_frames as picker, rescue  # noqa: E402
from lab import EXE, FOOTAGE, WORK, cool, places  # noqa: E402
from process_all import busy, leash  # noqa: E402
from run_place import LUT, finished, sfm  # noqa: E402

PREP = os.path.join(WORK, "prep")
MERGE = {"drone-0078": ["drone-0079"]}   # filmed over the same ground: one scan
GOOD = 0.85
AGAIN = 2   # attempts for a way that crashed; "GPS does not say where" and the time limit are final
WIDTH = 2880
FIRST = {"standard": ["--quality", "high"]}
LEARNED = {"learned": ["--quality", "high", "--features", "aliked-n16rot", "--matcher", "lightglue"]}
STRONG = {"by-gps": ["--quality", "high", "--sensor-pairs", "--sensor-pair-radius", "40"],
          "every-pair": ["--quality", "high", "--pairs", "exhaustive"]}


def todo():
    all_ = {p["id"]: list(p["clips"]) for p in places()}
    for a, others in MERGE.items():
        for b in others: all_[a] = sorted(all_[a] + all_.pop(b, []))
    return all_


def grab(clip, numbers, out, lut, width):
    """Write exactly these frames of a clip, graded. The colour matrices are stated: left out, ffmpeg turns reds crimson."""
    os.makedirs(out, exist_ok=True)
    numbers, f = sorted(set(numbers)), out + ".filter"
    c = lut.replace("\\", "/").replace(":", "\\:")
    with open(f, "w") as h:
        h.write("select='" + "+".join(f"eq(n\\,{n})" for n in numbers) + f"',scale={width}:-2:flags=lanczos:in_color_matrix=bt709:in_range=tv,format=gbrp10le,"
                f"lut3d='{c}':interp=tetrahedral,scale=out_color_matrix=bt601:out_range=pc,format=yuvj444p")
    subprocess.run([picker.ffmpeg(), "-v", "error", "-y", "-hwaccel", "cuda", "-i", os.path.join(FOOTAGE, clip + ".MP4"), "-an", "-vsync", "0",
                    "-filter_script:v", f, "-q:v", "2", os.path.join(out, "t%05d.jpg")], check=True)
    os.remove(f)
    got = sorted(x for x in os.listdir(out) if x[0] == "t")
    if len(got) != len(numbers): raise SystemExit(f"{clip}: {len(got)} of {len(numbers)} frames came out")
    for t, n in zip(got, numbers): os.replace(os.path.join(out, t), os.path.join(out, f"{n:05d}.jpg"))


def frames(place, clips):
    """Colour and frames for one place. images/ appears only once complete."""
    d = os.path.join(PREP, place)
    if os.path.exists(os.path.join(d, "images")): return
    os.makedirs(d, exist_ok=True)
    name = {c[-6:-2]: c for c in clips}
    with ThreadPoolExecutor(2) as pool: rows = dict(zip(name, pool.map(picker.measure, name.values())))
    rows = {k: r for k, r in rows.items() if len(r) > 48}
    lut = os.path.join(d, "place.cube")
    if not os.path.exists(lut):
        stops = []
        for k, r in rows.items():
            grab(name[k], range(5, len(r), max(1, len(r) // 12)), os.path.join(d, "probe", k), LUT, 480)
            stops.append(grade.choose_stops(os.path.join(d, "probe", k))[0])
        subprocess.run([sys.executable, os.path.join(HERE, "make_place_lut.py"), LUT, os.path.join(d, "probe", k), lut + ".part", "--stops", str(float(np.median(stops)))],
                       check=True, capture_output=True)
        os.replace(lut + ".part", lut)
    use, bridge, step = picker.pick(rows, 700)
    soft = sum(map(len, use.values())) < 60
    if soft: use, bridge, step = picker.pick(rows, 700, limit=8, useless=20)  # little sharp footage: take what there is, and say so
    part = os.path.join(d, "images.part")
    if os.path.exists(part): shutil.rmtree(part)
    for k in rows:
        if use[k] or bridge[k]: grab(name[k], use[k] + bridge[k], os.path.join(part, k), lut, WIDTH)
    smear = np.concatenate([rows[k][v, 0] for k, v in use.items() if v] or [np.zeros(1)])
    json.dump({"clips": clips, "train": [f"{k}/{n:05d}.jpg" for k, v in use.items() for n in v], "lineup_only": [f"{k}/{n:05d}.jpg" for k, v in bridge.items() for n in v],
               "smear": [round(float(x), 1) for x in np.percentile(smear, [50, 90])], "soft": bool(soft), "step": round(float(step))}, open(os.path.join(d, "frames.json"), "w"))
    with open(os.path.join(d, "capture.json"), "w") as f:
        json.dump({"captures": [{"prefix": k, "telemetry": f"{FOOTAGE}/{name[k]}.MP4".replace("\\", "/")} for k in sorted(os.listdir(part))]}, f)
    os.rename(part, os.path.join(d, "images"))


def load(d, f): return json.load(open(os.path.join(d, f))) if os.path.exists(os.path.join(d, f)) else {}


def agreeing(sparse, out, flights):
    """Copy the pieces that point the way the gimbal says into out. Returns the names of those that do not."""
    if os.path.exists(out): shutil.rmtree(out)
    bad, base = [], {}
    size = lambda k: -rescue.frames(os.path.join(sparse, k))
    for k in sorted((k for k in os.listdir(sparse) if k.isdigit()), key=size):
        e = gimbal.errors(rescue.read(os.path.join(sparse, k))[1], flights)
        off = {c: gimbal.middle(v[:, 1]) for c, v in e.items()}
        tilt = np.median(np.concatenate([v[:, 0] for v in e.values()])) if e else 0
        # The same clip keeps its compass error; other clips of the place come close.
        apart = max((abs(gimbal.turn(o - base[c])) - 10 if c in base else abs(gimbal.turn(o - gimbal.middle(list(base.values())))) - 30) for c, o in off.items()) if base and off else 0
        if abs(tilt) > 5 or apart > 0: bad.append(k); continue
        base.update({c: o for c, o in off.items() if c not in base})
        shutil.copytree(os.path.join(sparse, k), os.path.join(out, k))
    return bad


class Verdict(ValueError):
    """The line-up ran to its end and this is what came out: trying again would change nothing."""


def again(t): return "error" in t and not t.get("final") and t.get("attempts", 1) < AGAIN


def line_up(place, way, flags, minutes=60):
    """One way of lining up; keeps the best in best/. Returns the share of training frames that got a camera."""
    d = os.path.join(PREP, place); info, res = load(d, "frames.json"), load(d, "lineup.json")
    before = res.get("tries", {}).get(way)
    if before and not again(before): return res["share"]
    o, start = os.path.join(d, "align", way), time.time()
    os.makedirs(o, exist_ok=True)
    try:
        if not finished(os.path.join(o, "sparse"), o + ".log"):
            cool(); sfm(o + ".log", EXE, os.path.join(d, "images"), o, os.path.join(d, "capture.json"), flags, minutes * 60)
        flights = {c[-6:-2]: gimbal.read(c) for c in info["clips"]}
        wrong = agreeing(os.path.join(o, "sparse"), os.path.join(o, "agreeing"), flights)
        n, pieces = rescue.join(os.path.join(o, "agreeing"), os.path.join(o, "joined"))
        if not n: raise Verdict("lined up, but GPS does not say where")
        got = gimbal.trusted(rescue.read(os.path.join(o, "joined"))[1], flights)
        t = {"share": round(len(got & set(info["train"])) / max(len(info["train"]), 1), 3), "joined": sum(p["verdict"] == "joined" for p in pieces) + 1, "pieces": len(pieces), "wrong_way": wrong, "doubted": n - len(got)}
    except (SystemExit, Exception) as e:
        t = {"share": 0, "error": (str(e).strip().splitlines() or [type(e).__name__])[0][:200], "attempts": (before or {}).get("attempts", 1) + 1 if before else 1}
        if isinstance(e, Verdict) or t["error"].startswith(("stopped after", "no frames lined up")): t["final"] = True
    t["minutes"] = round((time.time() - start) / 60, 1)
    worth = lambda x: x["share"] - rescue.SEAM * (x.get("joined", 1) - 1)
    tries = {**res.get("tries", {}), way: t}
    best = max(tries, key=lambda k: worth(tries[k]))
    json.dump({"tries": tries, "best": best, "share": tries[best]["share"]}, open(os.path.join(d, "lineup.json"), "w"), indent=1)
    print(f"{place} {way}: {t.get('error') or format(t['share'], '.0%')} of {len(info['train'])} frames, {t['minutes']} min", flush=True)
    return tries[best]["share"]


def status(all_):
    rows = []
    for p in all_:
        i, l = load(os.path.join(PREP, p), "frames.json"), load(os.path.join(PREP, p), "lineup.json")
        s = "waiting" if not i else "frames ready" if not l else "ready to train" if l["share"] >= GOOD else "weak"
        rows.append(s)
        print(f"{p} {s:15}" + (f"{len(i['train']):4} frames, smear {i['smear'][0]} px{', soft' if i['soft'] else ''}" if i else "") + (f", {l['share']:.0%} lined up ({l['best']})" if l else ""))
    print({s: rows.count(s) for s in sorted(set(rows))})


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["run", "status"]); a.add_argument("places", nargs="*")
    a = a.parse_args()
    all_ = {k: v for k, v in todo().items() if not a.places or k in a.places}
    if a.what == "status": return status(all_)
    if busy(): sys.exit("Spirula is already running; wait for it to finish, then start this again")
    leash(); ready = queue.Queue()

    def supply():  # frames are cut while the graphics card lines up the place before
        for p, clips in all_.items():
            if shutil.disk_usage(WORK).free < 40e9: print("less than 40 GB of disk left; no more frames", flush=True); break
            t = time.time()
            try: frames(p, clips); print(f"{p}: frames ready, {(time.time() - t) / 60:.1f} min", flush=True); ready.put(p)
            except (SystemExit, Exception) as e: print(f"{p}: no frames, {type(e).__name__}: {str(e)[:200]}", flush=True)
        ready.put(None)
    threading.Thread(target=supply, daemon=True).start()
    done = []
    while p := ready.get(): done.append((line_up(p, *next(iter(FIRST.items()))), p))
    ways = {**(LEARNED if os.path.exists(os.path.join(PREP, "learned-ok")) else {}), **STRONG}
    for share, p in sorted(done, reverse=True):
        for way, flags in ways.items():
            if share >= GOOD: break
            share = line_up(p, way, flags)
    status(all_)


if __name__ == "__main__":
    main()
