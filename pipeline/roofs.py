"""The roof of a building that one looks into from above: where its planes meet, over the real outline and round its courts, as bake_towns.py makes the roofs of the towns.

    python -X utf8 pipeline/roofs.py     (Python from _work/tools/osmvenv)

Reads pipeline/footprints.json and writes pipeline/roofs.json: for every outline `rings` (outline and courts, without its smallest jogs, inside on the right as seen on a map
with north up), `tops` (points where planes meet, and metres above the eaves) and `planes` (for each side of the rings in their order, the tops of its plane). Nothing in it is measured:
OpenStreetMap knows the outline only.
"""
import json, math, os

from bake_towns import corners, skeleton
from buildings import FITS, FOOTPRINTS, read

PITCH, JOGS = .42, .9


def roof(house):
    from shapely.geometry import Polygon
    lon, lat = house["at"]; k = 111320 * math.cos(math.radians(lat)); m = 111132
    flat = lambda r: [((x - lon) * k, (y - lat) * m) for x, y in r]; back = lambda x, y: [round(lon + x / k, 7), round(lat + y / m, 7)]
    rings = corners(Polygon(flat(house["outline"]), [flat(c) for c in house.get("courts") or []]), JOGS); made = skeleton(rings)
    if not made: return None
    return {"rings": [[back(*p) for p in r] for r in rings], "tops": [[*back(x, y), round(t * PITCH, 2)] for x, y, t in made[0]], "planes": made[1]}


def main():
    out = {}
    for i, h in read(FOOTPRINTS).items():
        if q := roof(h): out[i] = q
        print(i, f"{len(q['tops'])} points, {max(t[2] for t in q['tops'])} m above the eaves" if q else "no roof could be made")
    with open(os.path.join(FITS, "roofs.json"), "w", encoding="utf8", newline="\n") as f: json.dump(out, f, separators=(",", ":")); f.write("\n")


if __name__ == "__main__": main()
