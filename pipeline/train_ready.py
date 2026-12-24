"""Train every place that prepare.py found ready, strongest first. One place failing does not stop the rest.

    python pipeline/train_ready.py test  [--place drone-0062]   compare recipes on frames training never saw, keep the best
    python pipeline/train_ready.py train [places] [--hours 12]  all ready places with that recipe

Each place keeps every step in <footage>/_work/prep/<place>: images, align (cameras), sets (what was trained on),
runs/<recipe> (full-quality .ply, .spz, log, scores), compare.jpg (real frames above the splat). Splats for the site
go to _work/prep/splats. Nothing there is used by the site until it is copied over by hand.
"""
import argparse, json, os, shutil, struct, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import rescue, score as scoring  # noqa: E402
from build_journey import read_srt  # noqa: E402
from gimbal import trusted, read as gimbal  # noqa: E402
from lab import BASE, EXE, FOOTAGE, cool  # noqa: E402
from prepare import GOOD, PREP, load, todo  # noqa: E402
from process_all import busy, leash  # noqa: E402
from run_place import describe, run, train, trim  # noqa: E402

SMALL = {"train-resolution-divisor": 1.5}   # 1920 wide
RECIPES = {                                 # name: (share of the frames, settings)
    "half-the-frames": (2, SMALL),
    "standard": (1, SMALL),
    "full-width": (1, {}),
    "long": (1, {"num-iterations": 15000, "floater-suppression": "moderate"}),
}
PICK = os.path.join(PREP, "recipe.json")


def dataset(d, every, held):
    """Frames and cameras for training, without held-back, line-up-only and doubted frames. Images are hard links."""
    info, res = load(d, "frames.json"), load(d, "lineup.json")
    model = rescue.read(os.path.join(d, "align", res["best"], "joined"))
    flights = {c[-6:-2]: gimbal(c) for c in info["clips"]}
    use = sorted(trusted(model[1], flights) & set(info["train"]))
    back = set(use[len(use) // held // 2::max(1, len(use) // held)][:held])
    names = set([n for n in use if n not in back][::every])
    if len(names) < 20: raise SystemExit(f"only {len(names)} usable frames")
    cams, ims, pts = model
    keep = [im for im in ims if im[3].decode() in names]; ids = {im[0] for im in keep}
    cut = [(i, x, b, t[np.isin(t[:, 0], list(ids))]) for i, x, b, t in ((i, x, b, np.asarray(t).reshape(-1, 2)) for i, x, b, t in pts)]
    cut = [p for p in cut if len(set(p[3][:, 0].tolist())) >= 2]; left = {p[0] for p in cut}
    fixed = []
    for i, pose, cam, name, obs in keep:
        obs = obs.copy(); obs["p"] = [p if p in left else -1 for p in obs["p"].tolist()]; fixed.append((i, pose, cam, name, obs))
    out = os.path.join(d, "sets", f"every-{every}")
    if os.path.exists(out): shutil.rmtree(out)
    model = ({c: v for c, v in cams.items() if c in {im[2] for im in fixed}}, fixed, cut)
    wrong = rescue.problems(model)
    if wrong: raise SystemExit(f"broken data set: {', '.join(wrong)}")
    rescue.write(os.path.join(out, "sparse", "0"), *model)
    shutil.copy(os.path.join(d, "align", res["best"], "joined", "gauge.txt"), os.path.join(out, "sparse", "0"))
    for n in names:
        t = os.path.join(out, "images", n); os.makedirs(os.path.dirname(t), exist_ok=True); os.link(os.path.join(d, "images", n), t)
    lens = {}
    for c, b in cams.items():
        m, w, h = struct.unpack_from("<iQQ", b); lens[c] = {"model": m, "w": w, "h": h, "p": struct.unpack_from(f"<{rescue.SIZES[m]}d", b, 20)}
    os.makedirs(os.path.join(d, "ds"), exist_ok=True)
    views = [{"name": im[3].decode(), "q": list(im[1][:4]), "t": list(im[1][4:]), "cam": im[2]} for im in ims if im[3].decode() in back]
    json.dump({"cameras": lens, "views": views}, open(os.path.join(d, "ds", "held.json"), "w"))
    return out, len(names)


def one(place, name, held):
    """Train one place with one recipe; skipped if done. Returns its notes."""
    d = os.path.join(PREP, place); runs = os.path.join(d, "runs"); note = os.path.join(runs, name + ".json")
    if os.path.exists(note): return json.load(open(note))
    every, flags = RECIPES[name]
    os.makedirs(runs, exist_ok=True)
    if os.path.exists(os.path.join(runs, name)): rescue.aside(os.path.join(runs, name))
    ds, n = dataset(d, every, held); cool(); start = time.time()
    train(os.path.join(runs, name + ".log"), EXE, "train", "--data", ds, "--output-dir-prefix", runs, "--output-dir-name", name,
          *[x for k, v in {**BASE, **flags}.items() for x in ("--" + k, v)])
    at = lambda f: os.path.join(runs, name, f)
    ply = at(name + ".ply")
    if not os.path.exists(ply): raise SystemExit(f"training left no splat, see {runs}/{name}.log")
    trim(ply, at("trimmed.ply"))
    spz = os.path.join(runs, name + ".spz")
    run(os.path.join(runs, name + "-export.log"), EXE, "export", at("trimmed.ply"), spz, "--sh-degree", 0, "--spz-version", 3)
    os.remove(at("trimmed.ply"))
    r = {"recipe": name, "frames": n, "minutes": round((time.time() - start) / 60, 1), "megabytes": round(os.path.getsize(spz) / 1e6, 1)}
    json.dump(r, open(note, "w"))
    return r


def judge(place):
    d = os.path.join(PREP, place)
    try: scoring.score(d, os.path.join(d, "images")); return load(d, "scores.json")
    except (SystemExit, Exception) as e: print(f"{place}: not scored, {type(e).__name__}: {str(e)[:200]}", flush=True); return {}


def finish(place, name):
    d = os.path.join(PREP, place); out = os.path.join(PREP, "splats"); os.makedirs(out, exist_ok=True)
    flights = [read_srt(os.path.join(FOOTAGE, c + ".SRT"))[0] for c in load(d, "frames.json")["clips"]]
    r = {"id": place, "asset": {"type": "splat", "source": "drone", "url": f"splats/{place}.spz"},
         **describe(os.path.join(d, "runs", name, name + ".ply"), os.path.join(d, "sets", f"every-{RECIPES[name][0]}", "sparse", "0", "gauge.txt"), [f for f in flights if f]),
         "alignment": f"{load(d, 'lineup.json')['share']:.0%} of the frames", "megabytes": load(os.path.join(d, "runs"), name + ".json")["megabytes"]}
    shutil.copy2(os.path.join(d, "runs", name + ".spz"), os.path.join(out, place + ".spz"))
    json.dump(r, open(os.path.join(d, "result.json"), "w"), indent=1)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["test", "train"]); a.add_argument("places", nargs="*")
    a.add_argument("--place", default="drone-0062"); a.add_argument("--hours", type=float, default=12)
    a = a.parse_args()
    if busy(): sys.exit("Spirula is already running; wait for it to finish, then start this again")
    leash()
    if a.what == "test":
        for name in RECIPES:
            try: print(a.place, name, one(a.place, name, 24), flush=True)
            except (SystemExit, Exception) as e: print(a.place, name, "failed:", str(e)[:300], flush=True)
        s = {k: v for k, v in judge(a.place).items() if k in RECIPES and k != "half-the-frames"}
        # A slower recipe has to be clearly better: 0.005 SSIM for every extra ten minutes.
        best = max(s, key=lambda k: s[k]["ssim"] - .0005 * s[k]["minutes"]) if s else "standard"
        json.dump({"recipe": best, "scores": s}, open(PICK, "w"), indent=1); print("recipe:", best, flush=True)
        return
    name = json.load(open(PICK))["recipe"] if os.path.exists(PICK) else "standard"
    ready = []
    for p in todo():
        i, l = load(os.path.join(PREP, p), "frames.json"), load(os.path.join(PREP, p), "lineup.json")
        if a.places and p not in a.places: continue
        if l.get("share", 0) >= GOOD and p != "drone-0050": ready.append((l["share"] - i["smear"][0] / 20, p))  # 0050: people swimming, left out
    end = time.time() + a.hours * 3600
    print(f"{len(ready)} places ready, recipe {name}", flush=True)
    for _, p in sorted(ready, reverse=True):
        if os.path.exists(os.path.join(PREP, p, "result.json")): continue
        if time.time() > end: print("time is up; run again to go on"); break
        if shutil.disk_usage(PREP).free < 40e9: print("less than 40 GB of disk left; stopping"); break
        try:
            r = one(p, name, 8); finish(p, name)
            s = judge(p).get(name, {})
            print(p, r, {k: s.get(k) for k in ("psnr", "ssim", "sharpness")}, flush=True)
        except (SystemExit, Exception) as e: print(p, "failed:", str(e)[:300], flush=True)


if __name__ == "__main__":
    main()
