"""Build site/public/data/journey.json: the open data file the website reads.

Inputs: cached Komoot tracks, public/rawRequest.json (Luma) and the DJI .SRT sidecars.
Format: docs/journey-format.md. Hand edits belong in pipeline/overrides.json. What was approved in the studio is in
pipeline/scenes.json (docs/scene-settings.md) and comes last. Places marked "Leave out" there are not shown.
"""
import argparse, glob, json, math, os, re, unicodedata
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# What each flight filmed: found from GPS, gimbal direction and OpenStreetMap, then checked against the pictures.
NAMES = json.load(open(os.path.join(ROOT, "pipeline", "drone_names.json"), encoding="utf8"))
TRIP = ("2024-08-05", "2024-08-28")
JOIN_METRES = 30
SPACING_METRES = 25

# Hours to add to the drone's clock to get UTC: (first clip, last clip, hours, certain).
# Clips up to 0077 were filmed with a wrong clock. Each value is where clips shot beside the
# route line up with the moment the walker passed; one value fits every clip in its block.
CLOCK = [(1, 2, -2, True), (3, 8, 1794.55, True), (9, 12, 1798.65, False), (13, 51, 1800.97, True),
         (52, 77, 1851.08, True), (78, 9999, -2, True)]


def clip_time(cid, stamp):
    """UTC start of a clip in epoch seconds, and whether its clock correction is well supported."""
    hours, certain = next((h, c) for a, b, h, c in CLOCK if a <= int(cid) <= b)
    return epoch(stamp.replace(" ", "T") + "Z") + hours * 3600, certain


def metres(a, b):
    """Distance between [lng, lat] points; accurate at trip scale."""
    x = math.radians(b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    return 6371000 * math.hypot(x, math.radians(b[1] - a[1]))


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def epoch(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def merge(base, extra):
    """Overrides win; nested objects are merged key by key."""
    for k, v in extra.items():
        base[k] = merge(dict(base[k]), v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return base


def thin(points, spacing=SPACING_METRES):
    out = [points[0]]
    for p in points[1:-1]:
        if metres(out[-1], p) >= spacing:
            out.append(p)
    return out + [points[-1]]


def read_srt(path):
    text = open(path, encoding="utf8", errors="replace").read()
    rows = re.findall(r"\[latitude: ?(-?[\d.]+)\] \[longitude: ?(-?[\d.]+)\] \[rel_alt: ?(-?[\d.]+)", text)
    fixes = [(float(lo), float(la), float(h)) for la, lo, h in rows if abs(float(la)) > 1]
    return fixes, text.count("FrameCnt") * 0.0417


def group_clips(clips):
    """Join clips whose flight paths come within JOIN_METRES of each other."""
    groups = []
    for clip in clips:
        near = [g for g in groups if any(
            metres(p, q) < JOIN_METRES for c in g for p in c["fixes"][::48] for q in clip["fixes"][::48])]
        joined = [clip] + [c for g in near for c in g]
        groups = [g for g in groups if g not in near] + [sorted(joined, key=lambda c: c["id"])]
    return groups


def coverage(fixes):
    """Degrees of the circle around the flight's centre that were visited."""
    c = [sum(p[i] for p in fixes) / len(fixes) for i in (0, 1)]
    k = math.cos(math.radians(c[1]))
    xy = [((p[0] - c[0]) * k, p[1] - c[1]) for p in fixes]
    far = max(math.hypot(*p) for p in xy)
    return 15 * len({int(math.degrees(math.atan2(y, x)) // 15) for x, y in xy if math.hypot(x, y) > far * .35})


def turned(w, q):
    """Quaternion q [x, y, z, w] followed by a turn of |w| radians about w."""
    t = math.hypot(*w); k = math.sin(t / 2) / t if t > 1e-12 else 0
    a, b, c, d = w[0] * k, w[1] * k, w[2] * k, math.cos(t / 2); x, y, z, s = q
    return [d * x + a * s + b * z - c * y, d * y - a * z + b * s + c * x, d * z + a * y - b * x + c * s, d * s - a * x - b * y - c * z]


def spin(q, v):
    x, y, z, w = q; a, b, c = v
    t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
    return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]


def on_map(p, fix):
    """Move a drone scan the way anchor_scans.py found (anchors.json, "drones"; "earlier" for splats from the first line-ups
    in _work/places). The fix is a movement on the Earth, so it suits every splat trained from that line-up. The place moves along with its scan, so
    everything given in metres from the place (view, focus, ground patch) stays on the same spot of the scan."""
    lon, lat = p["position"][:2]; f = math.radians(lat)
    mx, my = 111412.84 * math.cos(f) - 93.5 * math.cos(3 * f), 111132.954 - 559.822 * math.cos(2 * f) + 1.175 * math.cos(4 * f)
    offset = p["transform"]["offset"]; r = math.radians
    # In the place's axes (east, up, south): level first, then turn clockwise.
    q = turned([0, -r(fix["turn"]), 0], turned([r(fix["lean"][1]), 0, r(fix["lean"][0])], [0, 0, 0, 1]))
    about = [(fix["about"][0] - lon) * mx, 0, -(fix["about"][1] - lat) * my]
    x, _, z = (a - b for a, b in zip(about, spin(q, about)))
    a, b, c, d = q; e, g, h, i = p["transform"]["rotation"]  # q after the scan's own turn
    whole = [d * e + a * i + b * h - c * g, d * g - a * h + b * i + c * e, d * h + a * g - b * e + c * i, d * i - a * e - b * g - c * h]
    p["position"] = [round(lon + (x + fix["shift"][0]) / mx, 7), round(lat - (z - fix["shift"][1]) / my, 7)]
    if fix.get("height") is not None: p["position"].append(fix["height"])  # of the land there; the site seats the scan itself
    p["transform"] = {**p["transform"], "rotation": [round(v, 7) for v in whole], "offset": [round(v, 2) for v in spin(q, offset)]}
    p["view"] = {**p["view"], "azimuth": round(p["view"]["azimuth"] - r(fix["turn"]), 3)}
    p["fitted"] = {"by": fix["by"], "within": fix["within"]}


def build(tracks, luma, srts, overrides, results=(), anchors=None, scenes=None, out=()):
    stages, points = [], []
    for n, (name, start, coords) in enumerate(tracks, 1):
        full = [[p["lng"], p["lat"], p["alt"], start + p["t"] / 1000] for p in coords]
        points += [(p, n) for p in full]
        line = thin(full)
        stages.append({
            "id": f"stage-{n:02d}", "name": name, "start": iso(full[0][3]), "end": iso(full[-1][3]),
            "distance": round(sum(metres(a, b) for a, b in zip(full, full[1:]))),
            "coordinates": [[p[0], p[1], round(p[2], 1)] for p in line],
            "times": [round(p[3] - start) for p in line],
        })

    def locate(pos):
        return min(((metres(pos, p), n) for p, n in points), key=lambda x: x[0])

    places = []
    for x in luma:
        if x["status"]["stage"] != "Finished" or not TRIP[0] < x["date"] < TRIP[1]:
            continue
        loc, t = x.get("location") or {}, epoch(x["date"])
        certain = bool(loc.get("latitude"))
        pos = [loc["longitude"], loc["latitude"]] if certain else min(points, key=lambda p: abs(p[0][3] - t))[0][:2]
        away, stage = locate(pos)
        title = x["title"].strip()
        places.append({
            "id": f"luma-{slug(title)}", "name": title, "stage": f"stage-{stage:02d}",
            "date": x["date"], "dateCertain": True, "position": pos, "positionCertain": certain,
            "routeDistance": round(away), "display": "splat",
            "assets": [{"type": "splat", "source": "luma",
                        "url": "splats/" + re.sub(r"\s+", "_", re.sub(r'[/\\?%*:|"<>]', "", x["title"])) + ".spz"}],
        })

    clips = []
    for path in srts:
        fixes, seconds = read_srt(path)
        cid = path[-10:-6]
        stamp = re.search(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", open(path, encoding="utf8", errors="replace").read(400))
        if fixes:
            clips.append({"id": cid, "file": os.path.basename(path)[:-4], "fixes": fixes, "seconds": seconds,
                          "time": clip_time(cid, stamp[0])})
        else:
            print(f"clip {cid}: no GPS, left out until placed by hand")
    for g in group_clips(sorted(clips, key=lambda c: c["id"])):
        fixes = [p for c in g for p in c["fixes"][::12]]
        pos = [round(sum(p[i] for p in fixes) / len(fixes), 6) for i in (0, 1)]
        away, stage = locate(pos)
        angle, seconds = coverage(fixes), sum(c["seconds"] for c in g)
        when, sure = max(((c["time"], c["seconds"]) for c in g), key=lambda x: x[1])[0]
        stage = min(range(len(stages)), key=lambda i: max(epoch(stages[i]["start"]) - when, when - epoch(stages[i]["end"]), 0)
                    + 60 * min(metres(pos, q) for q in stages[i]["coordinates"])) + 1
        places.append({
            "id": f"drone-{g[0]['id']}", "name": NAMES.get(f"drone-{g[0]['id']}", f"Drone {g[0]['id']}"), "stage": f"stage-{stage:02d}",
            "date": iso(when), "dateCertain": sure, "position": pos, "positionCertain": True,
            "routeDistance": round(away), "display": "splat" if angle >= 300 and seconds >= 20 else "window",
            "coverage": angle, "seconds": round(seconds), "clips": [c["file"] for c in g], "assets": [],
        })
    done = {r["id"]: r for r in results}
    for p in places:
        if p["id"] in done:
            settle(p, done[p["id"]], anchors)
    for extra in (anchors or {}, overrides, approved(scenes)):
        places = [merge(p, extra.get("places", {}).get(p["id"], {})) for p in places]
    for p in places:
        if p["id"] in out:  # known, but nothing of it is shown
            p.update(assets=[], display="none"); p.pop("scene", None)
    for p in places:
        if p["id"] not in out and moved(p, (scenes or {}).get("places", {}).get(p["id"], {})):
            print(f"{p['id']}: the scan was placed again after its view was approved, look at it once more in the studio")
    assert len({p["id"] for p in places}) == len(places), "duplicate place id"
    order = {s["id"]: i for i, s in enumerate(stages)}

    def along(p):
        line = stages[order[p["stage"]]]["coordinates"]
        return order[p["stage"]], min(range(len(line)), key=lambda i: metres(p["position"], line[i]))
    places.sort(key=along)
    return {
        "format": "journey", "version": 1, "title": "Camino de Santiago", "stages": stages, "places": places,
        "paths": [{"id": "the-walk", "name": "The walk", "type": "guided", "stages": [s["id"] for s in stages],
                   "stops": [p["id"] for p in places if p["assets"]]}],
    }


def older(before, fix):
    """The fix for a splat from an earlier line-up. If that one was not matched to the map, it takes over where the newer
    one was moved to. How a line-up leans and is turned is its own, so those are never taken over."""
    if before and before["by"] == "map": return before
    own = before or {**fix, "lean": [0, 0]}
    return {**own, "turn": 0, "shift": fix["shift"], "by": fix["by"], "within": max(fix["within"], 2.0)}


def settle(p, r, anchors):
    """Give a drone place its trained splat (r is its result.json) and move it to where the map says it belongs."""
    p.update(position=r["position"], transform=r["transform"], view=r["view"], assets=[r["asset"]])
    fix = (anchors or {}).get("drones", {}).get(p["id"])
    before = (anchors or {}).get("earlier", {}).get(p["id"])
    if r.get("earlier") and fix: fix = older(before, fix)
    if fix: on_map(p, fix)


def approved(scenes):
    """The part of scenes.json that belongs in journey.json."""
    return {"places": {id: {k: s[k] for k in ("scene", "view") if s.get(k)} for id, s in (scenes or {}).get("places", {}).items()}}


def left_out(notes):
    """The places the owner chose to leave out, from comments.json. Only this is read from it: the comments are private."""
    return {id for id, n in notes.items() if n.get("verdict") == "out"}


def moved(p, saved):
    """Was the scan trained or placed again since these settings were saved? Then points given in metres from the place may be off."""
    seat, scene = saved.get("seat"), saved.get("scene", {})
    if not seat or not (saved.get("view") or any(k in scene for k in ("limits", "path", "notes"))): return False
    was, now = seat.get("offset") or [0, 0, 0], p.get("transform", {}).get("offset") or [0, 0, 0]
    return metres(seat["position"], p["position"]) > .5 or max(abs(a - b) for a, b in zip(was, now)) > .5


def trained(work):
    """result.json of every trained drone place. Newer ones in prep win over those in places; one still being written,
    or without its splat, waits for the next run."""
    out = {}
    for d, splats in (("places", "splats"), ("prep", os.path.join("prep", "splats"))):
        for f in sorted(glob.glob(os.path.join(work, d, "*", "result.json"))):
            try: r = json.load(open(f, encoding="utf8"))
            except ValueError: continue
            if os.path.exists(os.path.join(work, splats, os.path.basename(r["asset"]["url"]))): out[r["id"]] = {**r, "earlier": d == "places"}
    return list(out.values())


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("--footage", default=os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
    a.add_argument("--out", default=os.path.join(ROOT, "site", "public", "data", "journey.json"))
    a = a.parse_args()
    load = lambda p: json.load(open(p, encoding="utf8"))
    over = os.path.join(ROOT, "pipeline", "overrides.json")
    scenes = os.environ.get("CAMINO_SCENES") or os.path.join(ROOT, "pipeline", "scenes.json")  # saved by the studio
    anchors = os.path.join(ROOT, "pipeline", "anchors.json")  # made by anchor_scans.py
    notes = os.environ.get("PROGRESS_NOTES") or os.path.join(a.footage, "_work", "prep", "comments.json")  # as in progress.py
    out = left_out(load(notes)) if os.path.exists(notes) else set()
    if not os.path.exists(notes): print(f"no decisions found ({notes}), so nothing is left out")
    data = build(load(os.path.join(a.footage, "_work", "cache", "komoot_tracks.json")),
                 load(os.path.join(ROOT, "public", "rawRequest.json"))["response"],
                 glob.glob(os.path.join(a.footage, "*.SRT")), load(over) if os.path.exists(over) else {},
                 trained(os.path.join(a.footage, "_work")),
                 load(anchors) if os.path.exists(anchors) else {},
                 load(scenes) if os.path.exists(scenes) else {}, out)
    if out: print("left out, as chosen in the studio:", ", ".join(f"{p['name']} ({p['id']})" for p in data["places"] if p["id"] in out))
    for p in data["places"]:
        for s in p["assets"]:
            if s["source"] == "luma" and not os.path.exists(os.path.join(ROOT, "public", s["url"])):
                raise SystemExit(f"missing file: {s['url']}")
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(data, open(a.out, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(len(data["stages"]), "stages,", len(data["places"]), "places,", os.path.getsize(a.out) // 1024, "KB")
    import compress  # reads the journey.json just written
    if os.path.abspath(a.out) == os.path.abspath(os.path.join(ROOT, "site", "public", "data", "journey.json")) and (old := compress.stale()):
        raise SystemExit(f"\nThe website still has older points for: {', '.join(old)}\nNow run, in this order:\n"
                         f"  python pipeline/compress.py --only {' '.join(old)}\n  cd site && npm run captures")


if __name__ == "__main__":
    main()
