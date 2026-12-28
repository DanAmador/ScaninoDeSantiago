"""Build site/public/data/journey.json: the open data file the website reads.

Inputs: cached Komoot tracks, public/rawRequest.json (Luma) and the DJI .SRT sidecars.
Format: docs/journey-format.md. Hand edits belong in pipeline/overrides.json. What was approved in the studio is in
pipeline/scenes.json (docs/scene-settings.md) and comes last. Places marked "Leave out" there are not shown.
Which building an indoor scan was made in comes from buildings.json (buildings.py) and from the studio, its walls from rooms.json (rooms.py).
"""
import argparse, copy, glob, json, math, os, re, unicodedata
from datetime import datetime, timezone
import buildings, hubs, parts
import rooms as walls

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# What each flight filmed: found from GPS, gimbal direction and OpenStreetMap, then checked against the pictures.
NAMES = json.load(open(os.path.join(ROOT, "pipeline", "drone_names.json"), encoding="utf8"))
# Real size of every phone scan and how it was filmed; and from which side it is seen on the walk, where that was chosen.
LOWEST, HIGHEST, STEEPER = .04, 1.35, math.radians(15)  # as PITCH in site/src/world/setup.ts; and how much steeper than the phone one may look down
# The page on 5230 runs from another folder and names the one of the studio (start_page.py).
FITS = os.environ.get("CAMINO_FITS") or os.path.join(ROOT, "pipeline")
SIZES, STANDS = os.path.join(FITS, "sizes.json"), os.path.join(FITS, "stands.json")
# Slips of spelling in the titles that were typed into Luma, by place id. Ids, links and files keep the old spelling. The page that saves needs none of it, so
# there it may be missing; needed() asks for it wherever a journey is written.
SPELLINGS = os.path.join(FITS, "phone_names.json")
SPELLED = json.load(open(SPELLINGS, encoding="utf8")) if os.path.exists(SPELLINGS) else {}
OWN = os.path.join(FITS, "own_scans.json")  # phone scans Luma never had, trained here from the recording; in the form of Luma's list
# What was saved in the studio. The page that saves it runs from the project's own folder, this file mostly from _work/studio.
SAVED = os.environ.get("CAMINO_SCENES") or next((f for f in (os.path.join(ROOT, "pipeline", "scenes.json"), os.path.join(os.path.expanduser("~"), "OneDrive", "Documents", "Coding", "ScaninoDeSantiago", "pipeline", "scenes.json"))
                                                 if os.path.exists(f)), os.path.join(ROOT, "pipeline", "scenes.json"))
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


def called(title):
    """The place id of a phone scan. Luma's list is matched by this: names may be spelled better since."""
    return f"luma-{slug(title.strip())}"


def merge(base, extra):
    """Overrides win; nested objects are merged key by key. A sphere, a spot of Dan and a path with an `in` count as one value."""
    for k, v in extra.items():
        if k in ("sphere", "me") or k == "path" and isinstance(v, dict) and "in" in v: base[k] = v; continue
        base[k] = merge(dict(base[k]), v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return base


def indoors():
    """The phone scans taken inside a building, from sizes.json."""
    return {id for id, q in read(SIZES).items() if q.get("indoor")}


def start(q, stand):
    """The settings a phone scan begins with (sizes.json, stands.json). The studio reads them here too; what is saved there wins."""
    out, limits = {"setting": "indoor"} if q.get("indoor") else {}, {}
    # Its heading is a guess from the recorded phone path. Where what it shows says better how it lies (metres east and south, and radians to the
    # left), that is a start: whoever moves it by hand in the studio has the last word.
    if stand.get("lie"): out["shift"] = dict(stand["lie"])
    # Filmed from one side only: whoever looks closely does not turn round to where there is nothing. The studio can change it.
    if stand.get("turn"): limits["yaw"] = stand["turn"]
    # Nor does anybody look down much steeper than the phone did (phone_eyes.py): the scan is torn from up there. The views it is
    # first seen from are always allowed.
    if stand.get("steep") is not None: limits["pitch"] = [LOWEST, round(min(HIGHEST, max(stand["steep"] + STEEPER, stand.get("pitch", .24), q["pitch"], .14)), 4)]
    return {**out, "limits": limits} if limits else out


def starts():
    """The same for all phone scans, by name."""
    sizes, stands = read(SIZES), read(STANDS)
    return {id: copy.deepcopy(start(q, stands.get(id, {}))) for id, q in sizes.items() if q.get("scale", 0) > 0 and q.get("focus")}


def read(path):
    if not os.path.exists(path): return {}
    with open(path, encoding="utf8") as f: return json.load(f)


def needed(*more):
    """Stops, if a list that is kept by hand is not in the folder that is used: without it a museum would fall apart, or lose its walls, and nobody would hear of it."""
    if gone := [f for f in (buildings.HAND, buildings.FOOTPRINTS, walls.KEPT, *more) if not os.path.exists(f)]: raise SystemExit("not found: " + ", ".join(gone))


def site(name):
    """A file of the site that does not depend on the scans, for example names.json."""
    return read(os.path.join(ROOT, "site", "public", "data", name))


def sized(p, sizes, stands):
    """Give a phone scan its real size (sizes.json), and say from where it is seen on the walk (`stand`, with the directions of stands.json).
    Comes before the settings of the studio: those were chosen on the scan at its real size."""
    q = sizes.get(p["id"])
    if not q or not p.get("transform") or p.get("transformCertain") is not False or not q.get("scale", 0) > 0: return
    fine = lambda v: round(v, 4)
    k = q["scale"] / p["transform"]["scale"]
    if abs(k - 1) > 1e-4: p["transform"] = {**p["transform"], "scale": q["scale"]}
    if not q.get("focus"): return
    # The subject stands on the land. A scan whose floor lies lower than where the phone was held is lifted by that much.
    up = max(0, -(q.get("base") or 0))
    p["transform"]["offset"] = [q["offset"][0], fine(q["offset"][1] + up), q["offset"][2]]
    focus = [q["focus"][0], fine(q["focus"][1] + up), q["focus"][2]]
    # Looked at closely, it is seen as it was filmed.
    p["view"] = {"azimuth": q["azimuth"], "pitch": q["pitch"], "distance": fine(q["viewDistance"] * .68), "focus": focus}
    stand = dict(stands.get(p["id"], {}))
    begin = start(q, stand)
    for k in ("turn", "steep", "lie"): stand.pop(k, None)
    if begin: p["scene"] = merge(begin, p.get("scene", {}))
    # Something low is as wide as it was cut out, something tall about as wide as it is tall.
    edge = min(q["radius"], 26)
    p["stand"] = {"tall": q["height"], "across": fine(max(q["height"], 2 * (edge - q["height"]))), "edge": edge, "focus": focus,
                  "azimuth": q["azimuth"], "distance": fine(min(q["viewDistance"], 45)), **stand}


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


def build(tracks, luma, srts, overrides, results=(), anchors=None, scenes=None, out=(), ready=None):
    """ready: what was measured after a training (pipeline/preview.py), in the form of overrides.json. The owner's choices come after it."""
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
            "id": f"luma-{slug(title)}", "name": SPELLED.get(f"luma-{slug(title)}", title), "stage": f"stage-{stage:02d}",
            "date": x["date"], "dateCertain": x.get("dateCertain", True), "position": pos, "positionCertain": certain,
            "routeDistance": round(away), "display": "splat",
            "assets": [{"type": "splat", "source": "luma", "url": again(f"luma-{slug(title)}") or
                        "splats/" + re.sub(r"\s+", "_", re.sub(r'[/\\?%*:|"<>]', "", x["title"])) + ".spz"}],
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
    for extra in (anchors or {}, ready or {}, overrides):
        places = [merge(p, extra.get("places", {}).get(p["id"], {})) for p in places]
    for p in places: sized(p, read(SIZES), read(STANDS))
    buildings.begin([p for p in places if p["id"] not in out], scenes, site("terrain.json"))
    places = [chosen(p, (scenes or {}).get("places", {}).get(p["id"], {})) for p in places]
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
    return walls.lay(hubs.lay(buildings.lay({
        "format": "journey", "version": 1, "title": "Camino de Santiago", "stages": stages, "places": places,
        "paths": [{"id": "the-walk", "name": "The walk", "type": "guided", "stages": [s["id"] for s in stages],
                   "stops": [p["id"] for p in places if p["assets"]]}],
    }, scenes, site("names.json"))))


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
    if not r.get("earlier"): p["fitted"] = {**p.get("fitted", {"by": "gps", "within": 4.6}), "lineup": 2}  # Dan's spot is written in these axes, see seats.ts


def approved(scenes, studio=False):
    """The part of scenes.json that belongs in journey.json. What the clean-up takes away is gone from the files of the site
    (compress.py), so only the studio needs to hear of it."""
    def own(k, v):
        if k != "scene": return v
        v = {q: x for q, x in v.items() if q not in ("checked", "inside")}  # what the owner has looked at is his own note; the building stands beside the scene
        if studio or "clean" not in v: return v
        clean = {q: x for q, x in v.pop("clean").items() if q not in ("shapes", "loose")}
        return {**v, "clean": clean} if clean else v
    return {"places": {id: {k: own(k, s[k]) for k in ("scene", "view") if s.get(k) and own(k, s[k])} for id, s in (scenes or {}).get("places", {}).items()}}


def again(id):
    """The splat trained anew from the phone's own recording, put here by phone_splats.py. It stands in the axes of Luma's."""
    f = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work", "prep", "splats", id + ".spz")
    return f"splats/{id}.spz" if os.path.exists(f) else None


def left_out(notes):
    """The places the owner chose to leave out, from comments.json. Only this is read from it: the comments are private."""
    return {id for id, n in notes.items() if n.get("verdict") == "out"}


def along(water, was, now):
    """Waters written for a splat with the transform.offset `was`, for one with `now`. Every training puts the middle elsewhere.
    The same as site/src/world/water/rebase.ts."""
    d = [b - a for a, b in zip(was or [0, 0, 0], now or [0, 0, 0])]
    if not water or sum(map(abs, d)) < .005: return water
    ring = lambda r: [[round(q[0] + d[0], 2), round(q[1] + d[2], 2), *q[2:]] for q in r]
    return [{**w, "level": round(w["level"] + d[1], 2), "outline": ring(w["outline"]), **({"holes": [ring(h) for h in w["holes"]]} if w.get("holes") else {}),
             **({"spouts": ring(w["spouts"])} if w.get("spouts") else {}), **({"zones": [{**z, "at": ring(z["at"])} for z in w["zones"]]} if w.get("zones") else {})} for w in water]


def carry(saved, was, now):
    """What the owner saved (view, scene), with every point in it moved along from a splat with the offset `was` to one with `now`.
    A new training puts the middle of a place elsewhere, and all points count from there. The same as site/src/studio/carry.ts."""
    d = [b - a for a, b in zip(was or now or [0, 0, 0], now or was or [0, 0, 0])]
    if sum(map(abs, d)) < .005: return saved
    spot = lambda q: [round(a + b, 4) for a, b in zip(q, d)]
    def group(v, *points): return {k: spot(x) if k in points and x else x for k, x in v.items()} if isinstance(v, dict) else v
    def view(v):
        v = group(v, "focus")
        return {**v, "portrait": group(v["portrait"], "focus")} if isinstance(v, dict) and v.get("portrait") else v
    out = {k: v for k, v in saved.items()}
    if out.get("view"): out["view"] = view(out["view"])
    c = out.get("scene")
    if not c: return out
    c = out["scene"] = parts.points(c, spot)
    if c.get("walk"): c["walk"] = view(c["walk"])
    if c.get("dan"): c["dan"] = group(c["dan"], "at")
    if c.get("notes"): c["notes"] = [{**group(n, "at"), **({"view": view(n["view"])} if n.get("view") else {})} for n in c["notes"]]
    if (c.get("path") or {}).get("keys"): c["path"] = {**c["path"], "keys": [group(k, "eye", "look") for k in c["path"]["keys"]]}
    if c.get("water"): c["water"] = along(c["water"], was, now)
    if c.get("clean"):
        q = c["clean"] = dict(c["clean"])
        if q.get("shapes"): q["shapes"] = [group(x, "at") for x in q["shapes"]]
        if q.get("middle"): q["middle"] = [round(q["middle"][0] + d[0], 4), round(q["middle"][1] + d[2], 4)]
    return out


def chosen(p, saved, studio=False):
    """Lays what the owner saved over a place, where its scan stands now. Changes p."""
    if saved.get("seat"): saved = carry(saved, saved["seat"].get("offset"), p.get("transform", {}).get("offset"))
    merge(p, approved({"places": {p["id"]: saved}}, studio)["places"][p["id"]])
    return parts.lay(p, saved)  # sphere, path, me, water and fog, worked out by simple.py where nobody chose them


def moved(p, saved):
    """Was the scan trained or placed again since its views and points were chosen? They move along, but should be looked at once more.
    `look` stays until one of them is saved again."""
    seat, scene = saved.get("seat"), saved.get("scene", {})
    if not seat or not (saved.get("view") or any(k in scene for k in ("limits", "path", "notes", "walk", "dan", "water", "sphere", "me")) or scene.get("clean", {}).get("shapes")): return False
    if seat.get("look"): return True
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


def keep(old, new):
    """The new value, but what is the same number stays as it is written (0 or 0.0): compress.py tells by that whether a file is out of date."""
    if isinstance(old, dict) and isinstance(new, dict): return {k: keep(old.get(k), v) for k, v in new.items()}
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new): return [keep(a, b) for a, b in zip(old, new)]
    return old if old == new and type(old) is not bool else new


def restand(old, new):
    """The journey as it is, but its phone scans stand, are limited, and have the file as in the new one."""
    now = {p["id"]: p for p in new["places"]}
    for p in old["places"]:
        q = now.get(p["id"])
        if not q or p.get("transformCertain") is not False: continue
        for k in ("stand", "scene", "assets", "position", "transform", "view", "fitted"):
            if q.get(k): p[k] = keep(p.get(k), q[k])
            else: p.pop(k, None)
    return old


def rooms(data, saved):
    """Puts the buildings of the indoor scans into a journey that is there: outside or inside, `buildings`, `inside`, the order of the rooms, and how
    they lie beside each other, and the walls of the rooms. Everything else in it stays, and what was saved in the studio wins. Changes data."""
    needed(); first = starts(); own = read(os.path.join(ROOT, "pipeline", "overrides.json")).get("places", {}); lying = []
    for p in data["places"]:
        i, was = p["id"], (p.get("scene") or {}).get("setting")
        says = next((s["setting"] for q in ((saved.get("places") or {}).get(i), own.get(i), {"scene": first.get(i)}) if (s := (q or {}).get("scene") or {}).get("setting")), None if i in first else "outdoor" if was == "indoor" else was)  # nobody but the studio says of a drone scan that it is indoors
        if says != was:
            print(f"{i}: {was or 'outdoor'} -> {says or 'outdoor'}"); p.setdefault("scene", {})["setting"] = says
            if says is None: p["scene"].pop("setting")
        # One that was in a room until now goes back to where it was scanned.
        if "indoor" in (was, says): lying.append({**p, "scene": {**first.get(i, {}), "setting": says}})
    buildings.begin(lying, saved, site("terrain.json"))
    lie = {p["id"]: p["scene"] for p in lying}
    for p in data["places"]:
        if p["id"] not in lie: continue
        p.setdefault("scene", {})
        for k in ("shift", "limits"):
            v = merge(copy.deepcopy(lie[p["id"]].get(k) or {}), ((own.get(p["id"]) or {}).get("scene") or {}).get(k) or {})
            v = merge(v, (((saved.get("places") or {}).get(p["id"]) or {}).get("scene") or {}).get(k) or {})
            if v: p["scene"][k] = keep(p["scene"].get(k), v)
            else: p["scene"].pop(k, None)
    return walls.lay(hubs.lay(buildings.lay(data, saved, site("names.json"))))


def main():
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("--footage", default=os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
    a.add_argument("--out", default=os.path.join(ROOT, "site", "public", "data", "journey.json"))
    a.add_argument("--parts", action="store_true", help="only the five simple parts (simple.json, and what was saved in the studio) go into the journey.json that is there")
    a.add_argument("--stands", action="store_true", help="only how the phone scans stand (stands.json, sizes.json) goes into the journey.json that is there; the rest of it stays")
    a.add_argument("--rooms", action="store_true", help="only the buildings and rooms of the indoor scans (buildings.json, rooms.json, and what was answered in the studio) and the towns where paths meet (hubs.json) go into the journey.json that is there")
    a.add_argument("--names", action="store_true", help="only the names of the places (drone_names.json, phone_names.json) go into the journey.json that is there")
    a = a.parse_args()
    load = lambda p: json.load(open(p, encoding="utf8"))
    if a.parts:
        data, saved = load(a.out), read(SAVED).get("places", {})
        for p in data["places"]:
            q = saved.get(p["id"], {})
            if p["assets"]: parts.lay(p, carry(q, (q.get("seat") or {}).get("offset"), p.get("transform", {}).get("offset")))
        with open(a.out, "w", encoding="utf8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        return print(sum("sphere" in p.get("scene", {}) for p in data["places"]), "places with their simple parts")
    if a.rooms:
        data = rooms(load(a.out), read(SAVED))
        with open(a.out, "w", encoding="utf8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        for b in data["buildings"]: print(f'{b["id"]}: {b.get("name") or "indoors, " + b.get("town", "?")}, {len(b["stops"])} scans')
        for q in data["paths"]:
            for v in q.get("visits", []): print(f'{q["id"]}, {v.get("name") or v["hub"]}: after {v.get("after")}, {", ".join(v.get("stops", [])) or "no stops"}')
        print("with walls:", ", ".join(p["id"] for p in data["places"] if p.get("room")) or "none")
        return
    if a.names:
        needed(SPELLINGS); data = load(a.out)
        for p in data["places"]:
            new = {**NAMES, **SPELLED}.get(p["id"], p["name"])
            if new != p["name"]: print(f'{p["id"]}: {p["name"]} -> {new}'); p["name"] = new
        with open(a.out, "w", encoding="utf8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        return
    needed(SPELLINGS, OWN)
    over = os.path.join(ROOT, "pipeline", "overrides.json")
    scenes = SAVED
    anchors = os.path.join(ROOT, "pipeline", "anchors.json")  # made by anchor_scans.py
    notes = os.environ.get("PROGRESS_NOTES") or os.path.join(a.footage, "_work", "prep", "comments.json")  # as in progress.py
    out = left_out(load(notes)) if os.path.exists(notes) else set()
    if not os.path.exists(notes): print(f"no decisions found ({notes}), so nothing is left out")
    data = build(load(os.path.join(a.footage, "_work", "cache", "komoot_tracks.json")),
                 load(os.path.join(ROOT, "public", "rawRequest.json"))["response"] + load(OWN),
                 glob.glob(os.path.join(a.footage, "*.SRT")), load(over) if os.path.exists(over) else {},
                 trained(os.path.join(a.footage, "_work")),
                 load(anchors) if os.path.exists(anchors) else {},
                 load(scenes) if os.path.exists(scenes) else {}, out)
    if out: print("left out, as chosen in the studio:", ", ".join(f"{p['name']} ({p['id']})" for p in data["places"] if p["id"] in out))
    for p in data["places"]:
        for s in p["assets"]:
            if s["source"] == "luma" and not again(p["id"]) and not os.path.exists(os.path.join(ROOT, "public", s["url"])):
                raise SystemExit(f"missing file: {s['url']}")
    if a.stands: data = rooms(restand(load(a.out), data), read(SAVED))
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    json.dump(data, open(a.out, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(len(data["stages"]), "stages,", len(data["places"]), "places,", os.path.getsize(a.out) // 1024, "KB")
    import compress  # reads the journey.json just written
    if os.path.abspath(a.out) == os.path.abspath(os.path.join(ROOT, "site", "public", "data", "journey.json")) and (old := compress.stale()):
        raise SystemExit(f"\nThe website still has older points for: {', '.join(old)}\nNow run, in this order:\n"
                         f"  python pipeline/compress.py --only {' '.join(old)}\n  cd site && npm run captures")


if __name__ == "__main__":
    main()
