"""How each scan is best filmed (docs/scene-settings.md, "Lens and focus"): a statue from low down with a wide lens, a room with a wider one, a wall
or a small thing as it is, a drone scan as an overlook. Writes pipeline/film.json with a reason for each and how sure it is, and changes no path:
filmed.py makes the film version of whatever way there is, so this can be run again after the ways have changed.

    PY=~/Videos/Camino/_work/tools/osmvenv/Scripts/python.exe
    $PY pipeline/film.py                       every scan that is new or was changed
    $PY pipeline/film.py luma-vakner 0084      these, again
    $PY pipeline/film.py --all                 all of them, again

A low spot counts only where the phone really was near (sfm_poses.json): seen from the thing not more than 25 degrees beside a recorded picture that
shows it, and not looking up steeply. The air around it must be free in the scan and on the land. Then it is drawn (draw_splat.mjs) and thrown out if something large stands before the
lens, if smeared ground covers its foot, if the thing is not to be seen, or if there are holes in the ground. Processor only. Needs simple.py and what that needs. Writes film.json, and
drawings into _work/film (CAMINO_FILM_WORK)."""
import argparse, json, math, os, re, subprocess, sys, time, traceback
for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"): os.environ.setdefault(k, "1")
sys.dont_write_bytecode = True
import numpy as np
from PIL import Image, ImageDraw
import simple as S
import filmed as F
from walk_land import load, toward, turn

VERSION = 3
OUT = os.environ.get("CAMINO_FILM_WORK") or os.path.join(S.WORK, "film")
STEP = math.radians(15)
HEIGHTS = (.35, .45, .6, .8, 1.05, 1.35, 1.7, 2.1)
STEEP = math.radians(16)                      # looking up more than this, a bowl hides the figure on it and houses fall over
LENSES = (72, 62)
NEAR = math.radians(25)                      # beside a recorded picture
W_, H_ = 224, 128
STATUE = {"blur": .5, "fog": .3}
# Looked at on the site, on the ways that go round: no better from low down, for a reason that the numbers do not see. Only a proposal.
BY_EYE = {
    "luma-caravana-de-lys": "The torn lid of the boot hangs over the picture and the goods on the ground are cut off.",
    "luma-fountain-roundabout": "The bowl hides the figure on top of it.",
    "luma-pilgrim-statue": "The scan is full of haze around the statue, and more of it stands before the lens.",
}


def curve(eyes, looks, lens=None, n=33):
    """The way as the site goes along it (track.ts): eye, look and lens at even shares."""
    eyes, looks = np.array(eyes, float), np.array(looks, float); lens = [F.USUAL] * len(eyes) if lens is None else lens; op = [math.log(F.half(q)) for q in lens]; far = np.linalg.norm(eyes - looks, axis=1)
    step = [max(1e-3, abs(op[i] - op[i + 1]), max(np.linalg.norm(eyes[i + 1] - eyes[i]), np.linalg.norm(looks[i + 1] - looks[i])) / max((far[i] + far[i + 1]) / 2, .3)) for i in range(len(eyes) - 1)]; ts = np.r_[0, np.cumsum(step)]; ts /= ts[-1]; m = len(ts) - 1
    def run(p):
        sl = np.diff(p, axis=0) / np.diff(ts)[:, None]; mid = lambda i: (sl[i - 1] * (ts[i + 1] - ts[i]) + sl[i] * (ts[i] - ts[i - 1])) / (ts[i + 1] - ts[i - 1])
        sp = np.array([sl[0]] * 2 if m == 1 else [1.5 * sl[0] - .5 * mid(1), *(mid(i) for i in range(1, m)), 1.5 * sl[-1] - .5 * mid(m - 1)]); return herm(p, sp)
    def herm(p, sp):
        out = []
        for t in np.linspace(0, 1, n):
            i = min(m - 1, max(0, int(np.searchsorted(ts, t, "right")) - 1)); h = ts[i + 1] - ts[i]; u = (t - ts[i]) / h; out.append(p[i] * (2 * u ** 3 - 3 * u ** 2 + 1) + sp[i] * h * (u ** 3 - 2 * u ** 2 + u) + p[i + 1] * (3 * u ** 2 - 2 * u ** 3) + sp[i + 1] * h * (u ** 3 - u ** 2))
        return np.array(out)
    o = np.array(op)[:, None]; sl = np.diff(o[:, 0]) / np.diff(ts); sp = np.array([[0 if i in (0, m) or sl[i - 1] * sl[i] <= 0 else 2 * sl[i - 1] * sl[i] / (sl[i - 1] + sl[i])] for i in range(m + 1)])
    return run(eyes), run(looks), np.degrees(2 * np.arctan(np.exp(herm(o, sp)[:, 0])))


# ---------- the numbers of a spot
def floor_at(v, q):
    """The ground under a spot: that of the scan or of the land, whichever is higher."""
    g = v.ground(q[0], q[2], q[1] + 1.2); land = float(v.at(v.land, q)); return max(land, g) if g is not None else land


def room(v, q, r=.3):
    """Is the air around a spot free, in the scan and on the map? Not only of solid things: in a bush there are many small soft points."""
    d = np.linalg.norm(v.q - q, axis=1); k = d < max(r, .3); firm = (k & (v.solid > .35)).sum()
    return firm < 12 and not v.solid_at(np.array([q]), 0)[0] and q[1] > float(v.at(v.roofs, q)) - .1


def recorded(v, look):
    """Directions from the thing to the phone, for the pictures that show it, and how far off it was."""
    d = v.eye - look; far = np.linalg.norm(d, axis=1); ok = (-(d * v.to).sum(1) / np.maximum(far, 1e-6)) > .75; return d[ok] / far[ok, None], far[ok]


def candidates(v, look, dist0, lens):
    """For every direction the lowest clean spot, the best first by what a rough picture says."""
    dirs, far = recorded(v, look); st = v.p["stand"]; out = []; was = S.L.lens
    if len(dirs) < 8: return out
    goal = dist0 * F.half(F.USUAL) / (F.half(lens) * F.GROW); S.L.lens = lambda *_: float(lens)
    try:
        for n in range(round(2 * math.pi / STEP)):
            az = n * STEP - math.pi; best = None; there = [i for i, d in enumerate(dirs) if abs(turn(math.atan2(d[0], d[2]), az)) < .35]
            if len(there) < 3: continue
            real = float(np.median(far[there]))
            for k in (1, 1.15):
                # Not much nearer than the phone was, or the scan is coarse there; and never into the thing itself.
                r = max(goal * k, .62 * real, .5 * st["across"] + .7)
                if r > 1.45 * goal or r > .9 * dist0: continue
                q = look + toward(az, 0) * r; q[1] = look[1] + .5; q[1] = floor_at(v, q); ground = q[1]
                for h in HEIGHTS:
                    q = np.array([q[0], ground + h, q[2]]); d = (q - look) / np.linalg.norm(q - look); beside = float(np.arccos(np.clip(dirs @ d, -1, 1)).min())
                    if d[1] < -math.sin(STEEP) or beside > NEAR or not room(v, q): continue
                    front, blur, filled, hidden = S.picture_of(v, q, look, r); seen = S.free(v, q, look, st["edge"])
                    score = 1 - .35 * (h - .35) - 2.2 * hidden - 1.6 * front - .8 * blur + .5 * seen - .5 * beside - .3 * (k - 1)
                    if seen > .6 and hidden < .35 and front < .3:
                        if best is None or score > best["score"]: best = {"az": az, "q": q, "r": r, "h": h, "score": score, "beside": beside, "front": front, "blur": blur, "hidden": hidden, "seen": seen}
                        if hidden + front < .1: break          # higher up it is not better
                if best: break
            if best: out.append(best)
    finally: S.L.lens = was
    return out


# ---------- drawing
def spz(p):
    name = os.path.basename(p["assets"][0]["url"]) if p.get("assets") else p["id"] + ".spz"
    return next((f for d in ("studio/public/splats", "prep/splats", "splats") if os.path.exists(f := os.path.join(S.WORK, d, name))), None)


def draw(p, views, tag):
    """views: (eye, look, lens). The pictures, and how far away what they show is (nan: nothing)."""
    d = os.path.join(OUT, "tmp"); os.makedirs(d, exist_ok=True); t = p["transform"]; base = os.path.join(d, f"{p['id']}-{tag}-")
    job = {"spz": spz(p), "rotation": t["rotation"], "scale": t.get("scale", 1), "offset": t["offset"], "views": [{"out": base + str(i), "w": W_, "h": H_, "eye": [float(x) for x in e], "at": [float(x) for x in a], "fov": float(f), "depth": True, "rmin": .55, "bg": [.62, .7, .78]} for i, (e, a, f) in enumerate(views)]}
    with open(base + "job.json", "w") as f: json.dump(job, f)
    subprocess.run(["node", "--max-old-space-size=6000", os.path.join(S.HERE, "draw_splat.mjs"), base + "job.json"], check=True, creationflags=S.LOW if os.name == "nt" else 0); out = []
    for i in range(len(views)):
        out.append((np.fromfile(base + f"{i}.rgb", np.uint8).reshape(H_, W_, 3), np.fromfile(base + f"{i}.dep", np.float32).reshape(H_, W_)))
        for e in (".rgb", ".dep"): os.remove(base + str(i) + e)
    os.remove(base + "job.json"); return out


def judge(v, eye, look, lens, dep, rgb):
    """What a drawn picture is like: how much of it stands before the thing, how much of the ground is missing, whether the thing is there."""
    st = v.p["stand"]; go = look - eye; far = np.linalg.norm(go); go = go / far; right = np.cross(go, (0, 1, 0)); right /= np.linalg.norm(right); up = np.cross(right, go); k = F.half(lens); y = k * (1 - 2 * (np.arange(H_) + .5) / H_)[:, None]; x = k * W_ / H_ * (2 * (np.arange(W_) + .5) / W_ - 1)[None]
    ray = go + x[..., None] * right + y[..., None] * up; at = eye + ray * np.nan_to_num(dep, nan=1e4)[..., None]; hole = np.isnan(dep); low = floor_at(v, eye); calm = 1 - .6 * abs(np.linspace(-1, 1, W_))[None] * np.ones((H_, 1))
    front = (~hole) & (dep < .32 * far) & (at[..., 1] > low + .3); below = ray[..., 1] < -.04; box = (abs(x) < .42 * st["across"] / far) & (abs(y) < .38 * st["tall"] / far); own = (~hole) & (abs(dep - far) < max(.8 * st["across"], .3 * far))
    g = rgb.astype(float).mean(2); edge = np.hypot(*np.gradient(g)); near = below & (dep < .6 * far); foot = (abs(x) < .42 * st["across"] / far) & (y > -.5 * st["tall"] / far) & (y < -.15 * st["tall"] / far)
    return {"front": float((front * calm).sum() / calm.sum()), "holes": float(hole[below].mean()) if below.any() else 0, "there": float(own[box].mean()) if box.any() else 0, "veil": float((~hole & (dep < .6 * far))[box].mean()) if box.any() else 1, "fine": float(edge[near].mean()) if near.sum() > 50 else 9., "sharp": float(edge[box].mean()) if box.any() else 0,
            "foot": float((~hole & (dep < far - max(.6 * st["across"], .15 * far)))[foot].mean()) if foot.any() else 0}


# A thin statue fills little of its box: so what counts is above all that nothing stands before it, also no haze. And its foot must be free where
# the ground before it is smeared: leaves or stones may cover a little of it, a white smear looks like a fault.
good = lambda j: not (j["foot"] > .3 and j["fine"] < 6) and j["front"] < .2 and j["holes"] < .3 and j["veil"] < .12 and j["there"] > .15
def runs(rows):
    """The longest row of directions next to each other."""
    a = sorted(q["n"] for q in rows); s = set(a); n = round(2 * math.pi / STEP); best = []
    for i in a:
        if (i - 1) % n in s and len(s) < n: continue
        r = [i]
        while (r[-1] + 1) % n in s and len(r) < n: r.append((r[-1] + 1) % n)
        if len(r) > len(best): best = r
    return best


# ---------- one scan
def statue(v, path, look, sphere):
    """Low spots all round, and the way through them checked. What is wrong, if it cannot be done."""
    eyes = [path["in"], *path["via"], path["out"]]; dist0 = float(np.linalg.norm(np.array(eyes) - look, axis=1)[1:-1].mean()); why, seen = "no direction has a clean low spot near a recorded picture", []
    for lens in LENSES:
        rows = candidates(v, look, dist0, lens)
        if not rows: continue
        pics = draw(v.p, [(q["q"], look, lens) for q in rows], f"low{lens}"); ok = []
        for q, (rgb, dep) in zip(rows, pics): q.update(judge(v, q["q"], look, lens, dep, rgb), rgb=rgb, n=round((q["az"] + math.pi) / STEP) % 24)
        ok = [q for q in rows if good(q)]
        seen = rows
        if not ok: why = "drawn from low down, something stands before it or it is not to be seen"; continue
        # Where the spot had to be further off, less lens: the thing is as large from every side.
        sized = lambda r: round(min(lens, max(F.USUAL, math.degrees(2 * math.atan(F.half(F.USUAL) * dist0 / (r * F.GROW))))), 1)
        film = {"style": "statue low and wide", "lens": lens, "step": round(STEP, 4), **STATUE, "low": [[round(q["az"], 3), round(float(q["q"][1]), 3), round(float(q["r"]), 3), sized(q["r"])] for q in ok]}
        for up in (0, .15, .3, .5):
            low = [[a, y + up, *q] for a, y, *q in film["low"]]; new = F.filmed(path, {**film, "low": low}, sphere)
            if "lens" not in new: break
            e, t, w = curve([new["in"], *new["via"], new["out"]], np.broadcast_to(look, (2 + len(new["via"]), 3)), new["lens"]); clear = [q[1] - floor_at(v, q) for q in e]
            if min(clear) > .28 and all(room(v, q, .25) for q in e): return {**film, "low": [[round(c, 3) for c in q] for q in low]}, rows, new, {"clear": round(float(min(clear)), 2), "directions": len(ok), "span": len(runs(ok)) * 15}
            why = f"on the way down it comes within {min(clear):.2f} m of the ground or through something"
        else: continue
        why = "there are clean low spots, but not on the side the way goes past" if "lens" not in new else why
        # Another way may well pass them: the spots are kept, only this one is not filmed.
        return {**film}, rows, None, {"directions": len(ok), "span": len(runs(ok)) * 15, "no": why}
    return None, seen, None, {"no": why}


def one(id, check=False):
    S.W.low(); t = time.time(); J = S.journeys(); p = next(p for p in J["places"] if p["id"] == id); known = S.load(S.FILE)["places"][id]; scene, seat = known["scene"], known["seat"]
    path, mid = scene["path"], scene["sphere"]["c"]; look = path.get("look") or mid; each = isinstance(look[0], list); notes, new, rows, v = {}, None, [], None
    if check and not id.startswith("drone-"):
        # Only the last look again: the spots stay.
        had = load(os.path.join(OUT, "parts", id + ".json")); film, notes = {k: q for k, q in had["film"].items() if k != "seat"}, had["notes"]; v = S.Phone(p, S.W.World().route)
        if "found" in notes: film.update(notes.pop("found"))
    elif id.startswith("drone-"):
        film = {"style": "overlook", "fog": .15 if not scene.get("fog") else 0, "sure": .5, "why": "Filmed from the air: high and far off, where a wider lens would only show more of its rim and a blur would make a toy of it. A little of the air of the land over its rim."}
    else:
        v = S.Phone(p, S.W.World().route); inside = p.get("scene", {}).get("setting") == "indoor"; st = p["stand"]; eyes = [path["in"], *path["via"], path["out"]]; looks = look if each else [look] * len(eyes)
        if "lens" in path: film = {"style": "wall or detail", "sure": .7, "why": "The way was chosen by looking at the pictures, with a lens of its own."}
        elif not inside and (each or min(np.linalg.norm(np.subtract(e, mid)) for e in eyes) < .5 * st["edge"]):
            film = {"style": "wall or detail", "sure": .7, "why": "The way is close by already and looks at one thing after another: a wider lens would only make them small."}
        elif inside:
            got = {w: [judge(v, np.array(e), np.array(a), w, dep, rgb) for (rgb, dep), e, a in zip(draw(p, [(e, a, w) for e, a in zip(eyes, looks)], f"room{w}"), eyes, looks)] for w in (42, 58, 52)}; worst = {w: max(q["holes"] + q["front"] for q in g) for w, g in got.items()}
            wide = next((w for w in (58, 52) if worst[w] < max(.12, worst[42] + .05)), None); notes = {"worst": {k: round(q, 2) for k, q in worst.items()}}
            film = {"style": "room", "lens": wide, "sure": .7, "why": f"The way leads through it: with {wide} degrees one sees more of the walls at once, and no more holes than today."} if wide else {"style": "wall or detail", "sure": .7, "why": "The way leads through it, but a wider lens shows holes: it stays as it is."}
        elif st["tall"] < .5 or st["across"] > 3.2 * st["tall"] or st["tall"] > 9:
            film = {"style": "wall or detail", "blur": .35 if st["across"] < 7 else 0, "sure": .6 if st["across"] < 7 else .7, "why": "Too small to get below it." if st["tall"] < .5 else "Too large to stand before it." if st["tall"] > 9 else "Much wider than high: from low down one would only see its front edge."}
        else:
            film, rows, new, notes = statue(v, path, np.array(look, float), mid)
            if new: film = {**film, "sure": round(min(.9, .45 + .05 * notes["directions"]), 2), "why": f"It stands free: {notes['directions']} of 24 directions have a clean low spot near a recorded picture. The way sinks to {min(clear_of(v, new)):.2f} m above the ground and opens to {film['lens']} degrees."}
            elif film: film = {**film, "sure": .4, "why": notes["no"][0].upper() + notes["no"][1:] + ". Another way could use them."}
            else: film = {"style": "wall or detail", "blur": .35, "sure": .6, "why": notes["no"][0].upper() + notes["no"][1:] + "."}
    # The last look: the way as it would be filmed beside today's, at three spots of it.
    was, now = picture(id, v, scene, film, rows, mid)
    if was and F.filmed(path, film, mid).get("lens"):
        worse = [w for w, bad in (("more stands before the lens", now["front"] > was["front"] + .1), ("the subject is hidden more", now["veil"] > was["veil"] + .06 or now["veil"] > max(.15, was["veil"])), ("it is less clear", now["sharp"] < .72 * was["sharp"]), ("there are holes", now["holes"] > was["holes"] + .1)) if bad]
        notes["looked"] = {"today": was, "film": now}
        if worse and film["sure"] >= F.SURE: notes["found"] = {"sure": film["sure"], "why": film["why"]}; film = {**film, "sure": .5, "why": "Drawn beside today's way it is not better: " + ", ".join(worse) + "."}
    if id in BY_EYE and film.get("low") and film["sure"] >= F.SURE: film = {**film, "sure": .5, "why": "Looked at: " + BY_EYE[id]}
    os.makedirs(os.path.join(OUT, "parts"), exist_ok=True); out = {"film": {**film, "seat": seat}, "notes": notes, "seconds": round(time.time() - t), "stamp": stamp(id, p)}; S.W.put(os.path.join(OUT, "parts", id + ".json"), out); print(f"{id}: {film['style']}, sure {film['sure']}, {film['why']} {notes} {out['seconds']} s", flush=True)


def clear_of(v, path): return [e[1] - floor_at(v, np.array(e, float)) for e in (path["in"], *path["via"], path["out"])]


def picture(id, v, scene, film, rows, mid):
    """Today above, the film version below, then every low spot that was drawn, a cross over those that were thrown out. Gives back what the middle of both is like."""
    if not v: return None, None
    p = v.p
    path = scene["path"]; new = F.filmed(path, film, mid); full = lambda q: ([q["in"], *q["via"], q["out"]], (lambda l: l if isinstance(l[0], list) else [l] * (2 + len(q["via"])))(q.get("look") or mid)); shots = []
    for q in (path, new):
        lens = q.get("lens"); n = 2 + len(q["via"]); lens = lens if isinstance(lens, list) else [lens or F.USUAL] * n; e, a, w = curve(*full(q), lens, 9); shots += [(e[i], a[i], w[i]) for i in (0, 2, 4, 6, 8)]
    got = draw(p, shots, "way"); pics = [q[0] for q in got]; seen = [judge(v, e, a, w, dep, rgb) for (e, a, w), (rgb, dep) in zip(shots, got)]; low = [q for q in rows if "rgb" in q]; im = Image.new("RGB", (5 * W_, H_ * (2 + -(-len(low) // 5)))); d = ImageDraw.Draw(im)
    for i, q in enumerate(pics): im.paste(Image.fromarray(q), (i % 5 * W_, i // 5 * H_)); d.text((i % 5 * W_ + 4, i // 5 * H_ + 2), f"{'today' if i < 5 else 'film'} {shots[i][2]:.0f} deg", fill="white")
    for i, q in enumerate(low):
        x, y = i % 5 * W_, (2 + i // 5) * H_; im.paste(Image.fromarray(q["rgb"]), (x, y)); d.text((x + 4, y + 2), f"az {math.degrees(q['az']):.0f} h {q['h']} r {q['r']:.1f} front {q['front']:.2f} holes {q['holes']:.2f} there {q['there']:.2f} veil {q['veil']:.2f} foot {q['foot']:.2f} fine {q['fine']:.1f}/{q['sharp']:.1f}", fill="yellow" if good(q) else "red")
        if not good(q): d.line([x, y, x + W_, y + H_], fill="red")
    if rows or not os.path.exists(os.path.join(OUT, "pictures", id + ".jpg")): os.makedirs(os.path.join(OUT, "pictures"), exist_ok=True); im.save(os.path.join(OUT, "pictures", id + ".jpg"), quality=85)
    # The sharpness is counted by what the subject covers: from low down it stands before the sky.
    return [{k: round(float(max(q[k] for q in part) if k != "sharp" else np.mean([q[k] for q in part])), 2) for k in ("front", "veil", "holes", "sharp")} for part in (seen[1:4], seen[6:9])]


def stamp(id, p):
    f = spz(p); k = S.load(S.FILE)["places"][id]; return S.hashlib.sha1(json.dumps([VERSION, k, f and [os.path.getsize(f), os.path.getmtime(f)], p.get("stand")], sort_keys=True).encode()).hexdigest()[:12]


def join(ids):
    """parts/ to film.json, one line for each scan."""
    rows = [f'{json.dumps(i)}: {json.dumps(r["film"], separators=(",", ":"), ensure_ascii=False)}' for i in ids if (r := load(os.path.join(OUT, "parts", i + ".json"))).get("film")]
    with open(F.FILE + ".part", "w", encoding="utf8", newline="\n") as f: f.write('{"about": "Made by film.py, do not edit by hand. How each scan is best filmed; filmed.py lays it over any way that nobody chose by hand. low: direction, height, distance and lens of the clean low spots, in the axes of `seat`.",\n"places": {\n' + ",\n".join(rows) + "\n}}\n")
    os.replace(F.FILE + ".part", F.FILE); print(len(rows), "scans in", F.FILE)


def main():
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding="utf8", errors="replace")
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("ids", nargs="*"); a.add_argument("--all", action="store_true"); a.add_argument("--jobs", type=int, default=3); a.add_argument("--check", action="store_true", help="only the last look again, beside today's way"); a.add_argument("--one", help=argparse.SUPPRESS); a = a.parse_args()
    if a.one: return one(a.one, a.check)
    S.W.low(); places = {p["id"]: p for p in S.journeys()["places"]}; ids = [i for i in S.load(S.FILE)["places"] if i in places]; some = ["drone-" + i if re.fullmatch(r"\d{4}", i) else i for i in a.ids]
    if wrong := [i for i in some if i not in ids]: sys.exit(f"not known: {', '.join(wrong)}")
    wait, run = some or list(ids) if a.check else some or [i for i in ids if a.all or load(os.path.join(OUT, "parts", i + ".json")).get("stamp") != stamp(i, places[i])], []
    while wait or run:
        while wait and len(run) < a.jobs: i = wait.pop(0); run.append((i, subprocess.Popen([sys.executable, "-B", os.path.abspath(__file__), *["--check"] * a.check, "--one", i], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf8", errors="replace", creationflags=S.LOW if os.name == "nt" else 0)))
        for q in [q for q in run if q[1].poll() is not None]: run.remove(q); print(q[1].stdout.read().strip()[-1500:], flush=True)
        time.sleep(.2)
    join(ids)


if __name__ == "__main__": main()
