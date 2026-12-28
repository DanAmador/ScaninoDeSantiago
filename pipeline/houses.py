"""The houses round every scan that was made indoors, out of OpenStreetMap: for "Where was this?" in the review page, and the outline of
a building once it is known which one it was.

    python -X utf8 pipeline/houses.py <file.osm.pbf> [...]      (Python from _work/tools/osmvenv, about 4 minutes for both extracts)

Writes _work/inside/near.json (CAMINO_NEAR). That file stays private: it says what a place could have been, not what it was. Only the
outline of a building that is named in buildings.json by hand goes from there into pipeline/footprints.json, which is public.
Of the map only names, kinds and outlines are kept, no telephone numbers and no addresses. Data (c) OpenStreetMap contributors, ODbL.
"""
import json, math, os, sys
from buildings import FOOTPRINTS, HAND, NEAR, read
from build_journey import ROOT, metres

REACH = 100  # metres round the scan
FINE = .2  # metres an outline may be off
KINDS = ("tourism", "amenity", "shop", "historic", "building")


def tidy(area):
    """Outline and courts without needless corners, and a point that lies under the roof (the middle may lie in a court)."""
    from shapely.geometry import Polygon
    x0, y0 = area["outer"][0]; k = 111320 * math.cos(math.radians(y0))
    flat = lambda r: [((x - x0) * k, (y - y0) * 111132) for x, y in r]
    back = lambda r: [[round(x / k + x0, 7), round(y / 111132 + y0, 7)] for x, y in r]
    p = Polygon(flat(area["outer"]), [flat(r) for r in area["inner"]]).buffer(0)
    if p.geom_type != "Polygon": p = max(p.geoms, key=lambda q: q.area)
    p = p.simplify(FINE)
    return {"at": back([p.representative_point().coords[0]])[0], "outline": back(p.exterior.coords[:-1]), "courts": [back(r.coords[:-1]) for r in p.interiors]}, p.area


def inside(at, ring):
    x, y, hit = *at, False
    for (a, b), (c, d) in zip(ring, ring[1:] + ring[:1]):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a: hit = not hit
    return hit


def off(at, ring):
    """Metres from a point to an outline, 0 inside of it."""
    if inside(at, ring): return 0
    k = 111320 * math.cos(math.radians(at[1])); q = [((x - at[0]) * k, (y - at[1]) * 111132) for x, y in ring]; best = 1e9
    for (a, b), (c, d) in zip(q, q[1:] + q[:1]):
        n = (c - a) ** 2 + (d - b) ** 2; t = max(0, min(1, -(a * (c - a) + b * (d - b)) / n)) if n else 0
        best = min(best, math.hypot(a + t * (c - a), b + t * (d - b)))
    return best


def main():
    import osmium
    journey = json.load(open(os.environ.get("CAMINO_JOURNEY") or os.path.join(ROOT, "site", "public", "data", "journey.json"), encoding="utf8"))
    spots = {p["id"]: p["position"][:2] for p in journey["places"] if (p.get("scene") or {}).get("setting") == "indoor"}
    want = {b["osm"] for b in read(HAND).get("buildings", []) if b.get("osm")}
    shapes, points = {}, []

    class Map(osmium.SimpleHandler):
        def area(self, a):
            t = a.tags; key = ("w" if a.from_way() else "r") + str(a.orig_id())
            if "building" not in t and not ("name" in t and any(k in t for k in KINDS)): return
            try: outer = max(([(n.lon, n.lat) for n in o] for o in a.outer_rings()), key=len); inner = [[(n.lon, n.lat) for n in i] for o in a.outer_rings() for i in a.inner_rings(o)]
            except (ValueError, RuntimeError): return
            if key in want or any(abs(outer[0][0] - x) < .004 and abs(outer[0][1] - y) < .003 for x, y in spots.values()): shapes[key] = {"outer": outer, "inner": inner, "tags": {k: t[k] for k in ("name", *KINDS) if k in t}}

        def node(self, n):
            if "name" in n.tags and any(k in n.tags for k in KINDS) and any(abs(n.location.lon - x) < .002 and abs(n.location.lat - y) < .002 for x, y in spots.values()):
                points.append({"osm": f"n{n.id}", "at": [round(n.location.lon, 7), round(n.location.lat, 7)], "tags": {k: n.tags[k] for k in ("name", *KINDS) if k in n.tags}})

    for f in sys.argv[1:]: Map().apply_file(f, locations=True, filters=[osmium.filter.KeyFilter(*KINDS)])
    prints = {k: {**tidy(s)[0], **s["tags"]} for k, s in shapes.items()}
    out = {}
    for id, at in spots.items():
        rows = [{"osm": k, "off": round(off(at, q["outline"])), **{n: q[n] for n in ("name", *KINDS) if n in q}} for k, q in prints.items()]
        # What is only a point on the map stands in a house: that one gives the outline.
        for q in points:
            house = next((k for k, h in prints.items() if "building" in h and inside(q["at"], h["outline"])), None)
            rows.append({"osm": q["osm"], "at": q["at"], "off": round(metres(at, q["at"])), **({"house": house} if house else {}), **q["tags"]})
        out[id] = sorted((r for r in rows if r["off"] <= REACH), key=lambda r: r["off"])
    used = {r.get("house") or r["osm"] for rows in out.values() for r in rows} | want
    os.makedirs(os.path.dirname(NEAR), exist_ok=True)
    with open(NEAR, "w", encoding="utf8") as f: json.dump({"places": out, "houses": {k: {n: q[n] for n in ("at", "outline", "courts")} for k, q in prints.items() if k in used}}, f, ensure_ascii=False, separators=(",", ":"))
    with open(FOOTPRINTS, "w", encoding="utf8") as f: json.dump({k: {n: prints[k][n] for n in ("at", "outline", "courts")} for k in sorted(want & prints.keys())}, f, separators=(",", ":"))
    print(len(out), "places,", len(used), "houses;", "not on these maps:", ", ".join(want - prints.keys()) or "none")


if __name__ == "__main__": main()
