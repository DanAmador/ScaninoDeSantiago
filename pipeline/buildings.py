"""Which building every indoor scan was made in, and how the rooms of one building lie beside each other.

buildings.json is written by hand: id, name, the ("inside the ..."), named (confirmed), osm, the scans made in it, and what arrange.py found
(`arranged`). What was answered in the review page is in scenes.json, `buildings` and `places[id].scene.inside`, and wins. Everything
else is worked out here: order, village, place on the map, outline. Used by build_journey.py and by the review page (progress.py).
"""
import json, math, os, re

FITS = os.environ.get("CAMINO_FITS") or os.path.dirname(os.path.abspath(__file__))
HAND, FOOTPRINTS, ROOFS = (os.path.join(FITS, n + ".json") for n in ("buildings", "footprints", "roofs"))
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
NEAR = os.environ.get("CAMINO_NEAR") or os.path.join(WORK, "inside", "near.json")  # private: the houses round each scan, houses.py
SUGGESTED = os.environ.get("CAMINO_SUGGESTED") or os.path.join(WORK, "inside", "suggestions.json")  # private: names nobody has confirmed
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,79}")
SAID = ("name", "the", "named", "osm", "at", "order")  # what the review page may answer about a building
ALONE = "house-"  # and the id of the scan: a building of its own, for an indoor scan of which nobody knows more


def read(path):
    if not os.path.exists(path): return {}
    with open(path, encoding="utf8") as f: return json.load(f)


def spun(v, a):
    """East and south after a turn to the left, as spun() in site/src/world/shift.ts."""
    c, s = math.cos(a), math.sin(a)
    return [v[0] * c + v[1] * s, v[1] * c - v[0] * s]


def small(a): return math.atan2(math.sin(a), math.cos(a))


def indoor(p, saved=None):
    """saved: what the studio says about it, before that was laid over the place."""
    return ((saved or {}).get("scene") or {}).get("setting", (p.get("scene") or {}).get("setting")) == "indoor" and p.get("display") != "none" and bool(p.get("assets"))


def homes(places, scenes=None, hand=None):
    """{building id: ids of its rooms in the order of the visit}. places: with setting and date. Every indoor scan is in exactly one."""
    hand = read(HAND).get("buildings", []) if hand is None else hand
    said, saved = (scenes or {}).get("buildings") or {}, (scenes or {}).get("places") or {}
    first, known = {r: b["id"] for b in hand for r in b["rooms"]}, {b["id"] for b in hand} | said.keys()
    when, out = {}, {}
    for p in places:
        if not indoor(p, saved.get(p["id"])): continue
        own = (saved.get(p["id"], {}).get("scene") or {}).get("inside")
        home = own if own in known else own if own == ALONE + p["id"] else first.get(p["id"], ALONE + p["id"])
        out.setdefault(home, []).append(p["id"]); when[p["id"]] = p.get("date") or ""
    for b, rooms in out.items():
        order = (said.get(b) or {}).get("order") or []
        # By the clock, unless somebody dragged them. A room that came later than that goes where its time is.
        rooms.sort(key=lambda r: (when[r], r)); mine = [r for r in order if r in rooms]
        if mine:
            row = list(mine)
            for r in rooms:
                if r not in mine: row.insert(next((i for i, q in enumerate(row) if when[q] > when[r]), len(row)), r)
            out[b] = row
    return out


def town(p, journey, names):
    """The village where the walk passes, as names.json has it."""
    from build_journey import metres
    stage = next((s for s in journey["stages"] if s["id"] == p.get("stage")), None)
    along = (names.get(p.get("stage")) or {}).get("along") or []
    if not stage or not along: return None
    i = min(range(len(stage["coordinates"])), key=lambda i: metres(p["position"], stage["coordinates"][i]))
    return next((n for k, n in reversed(along) if k <= i), along[0][1])


def shifts(places, rooms, b, terrain):
    """How far each room is moved from its GPS point, and turned, so that they lie beside each other as arrange.py found."""
    a = b.get("arranged") or {}
    if len(rooms) < 2 or not a.get("rooms"): return {}
    lon, lat = a["from"]; out = {}
    for p in places:
        r = a["rooms"].get(p["id"]) if p["id"] in rooms else None
        if not r: continue
        turn = small(r["lies"] + math.radians(r["turned"])); x, z = spun(r["middle"], turn)
        out[p["id"]] = {"east": round((lon - p["position"][0]) * terrain["mPerLon"] + r["at"][0] - x, 2), "south": round((p["position"][1] - lat) * terrain["mPerLat"] + r["at"][1] - z, 2), "turn": round(turn, 4)}
    return out


def begin(places, scenes, terrain, hand=None):
    """Puts the rooms of one building beside each other: scene.shift, as a start. What was saved in the studio is laid over it later and wins.
    To be called before that. Changes the places."""
    hand = read(HAND).get("buildings", []) if hand is None else hand
    by = {b["id"]: b for b in hand}
    for id, rooms in homes(places, scenes, hand).items():
        for i, s in shifts(places, rooms, by.get(id, {}), terrain).items():
            p = next(p for p in places if p["id"] == i); p["scene"] = {**(p.get("scene") or {}), "shift": s}
            # The directions one may look from turn with it, as everything that was measured in the scan.
            if (y := p["scene"].get("limits", {}).get("yaw")): p["scene"]["limits"] = {**p["scene"]["limits"], "yaw": [round(small(y[0] + s["turn"]), 4), y[1]]}


def lay(journey, scenes, names, hand=None, say=print, studio=False):
    """Writes `buildings` and `places[].inside` into a journey, and brings the rooms of a building together on the walk, where the first of
    them passes. A name that is not confirmed stays out of it. studio: `named` and `rev` too, for the review page. Changes the journey."""
    hand = read(HAND).get("buildings", []) if hand is None else hand
    said, by, by_id = (scenes or {}).get("buildings") or {}, {b["id"]: b for b in hand}, {p["id"]: p for p in journey["places"]}
    prints = {**(read(NEAR).get("houses") or {}), **read(FOOTPRINTS)}
    taken, out = {p["id"] for p in journey["places"]} | {s["id"] for s in journey["stages"]}, []; found = homes(journey["places"], scenes, hand)
    used = {i for i in found if i in by or ((said.get(i) or {}).get("named") and (said.get(i) or {}).get("name"))}  # ids that stay as they are
    for p in journey["places"]: p.pop("inside", None); (p.get("scene") or {}).pop("inside", None)
    for id, rooms in found.items():
        b = {**by.get(id, {}), **{k: v for k, v in (said.get(id) or {}).items() if k in SAID}}
        if id in taken: raise ValueError(f"the building {id} has the id of a place or a stage")
        first = by_id[rooms[0]]; house = prints.get(b.get("osm") or ""); named = bool(b.get("named") and b.get("name"))
        # An id can be made from a name that was taken back, and a house on the map says as much as a name. The review page keeps the id: it saves by it.
        if not named and not studio and id not in by:
            id = ALONE + rooms[0]; n = 2
            while id in used: id = f"{ALONE}{rooms[0]}-{n}"; n += 1
        used.add(id)
        at = named and (b.get("at") or (house or {}).get("at")) or [round(sum(by_id[r]["position"][i] for r in rooms) / len(rooms), 7) for i in (0, 1)]
        q = {"id": id, "named": named}
        if q["named"]: q |= {"name": b["name"], "the": bool(b.get("the"))}
        elif b.get("name"): say(f"{id}: its name is not confirmed yet, so it is not in the journey")
        if (t := b.get("town") or town(first, journey, names)): q["town"] = t
        q["position"] = at
        # An outline says as much as a name.
        if q["named"] and house: q["footprint"] = {"source": "osm:" + b["osm"], "outline": house["outline"], "courts": house["courts"], **({"roof": roof} if len(rooms) > 1 and (roof := read(ROOFS).get(b["osm"])) else {})}
        q |= {"door": None, "eaves": b.get("eaves", 7.5), "look": b.get("look", "stone"), "stops": rooms, "outside": [i for i in b.get("outside", []) if q["named"] and i in by_id]}
        if len(rooms) > 1: q["layout"] = b.get("layout", "arranged")
        q["when"] = "passing"
        if studio: q["rev"] = (said.get(id) or {}).get("rev", 0)
        out.append(q)
        for r in rooms: by_id[r]["inside"] = id
    # The rooms go on together, from where the first of them passes now.
    row = []
    done = set()
    group = {r: b["stops"] for b in out for r in b["stops"]}
    for p in journey["places"]:
        if p["id"] in done: continue
        for i in group.get(p["id"], [p["id"]]): row.append(by_id[i]); done.add(i)
    journey["places"] = row; at = {p["id"]: i for i, p in enumerate(row)}
    for path in journey["paths"]: path["stops"] = sorted(path["stops"], key=at.get)
    journey["buildings"] = sorted(out, key=lambda b: at[b["stops"][0]])
    return journey


NOTHING = {"fountain", "parking", "bench", "artwork", "information", "attraction", "viewpoint", "tomb", "memorial", "wayside_cross", "wayside_shrine", "waste_basket", "recycling"}  # nobody is inside of these


def suggest(id):
    """For the review page: names that a building could have, and the houses round a scan, nearest first. Nothing of it is saved without a Yes."""
    near = read(NEAR); houses, rows = near.get("houses") or {}, (near.get("places") or {}).get(id, [])
    place = {r["osm"]: r for r in rows}
    def named(s):  # a point on the map stands in a house: that one has the outline
        r = place.get(s.get("osm"), {}); house = r.get("house") or s.get("osm"); at = r.get("at") or (houses.get(house) or {}).get("at")
        return {**s, "osm": house, **({"at": at} if at else {})}
    def row(r):
        house = r.get("house") or r["osm"]; q = houses.get(house) or {}
        kind = next((r[k] for k in ("tourism", "amenity", "shop", "historic", "building") if r.get(k) and r[k] != "yes"), "")
        return {"osm": house, "off": r["off"], **({"name": r["name"]} if r.get("name") else {}), "kind": kind, "at": r.get("at") or q.get("at"), "outline": q.get("outline")}
    return {"suggested": [named(s) for s in (read(SUGGESTED).get("places") or {}).get(id, [])], "houses": [row(r) for r in rows if not NOTHING & {r.get(k) for k in ("tourism", "amenity", "historic")}]}
