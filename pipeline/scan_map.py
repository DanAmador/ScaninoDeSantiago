"""The map around every drone scan, as exact shapes: buildings, roads, walls, water, coast, woods, fields.

  python pipeline/scan_map.py <file.osm.pbf> [...]      (Python from _work/tools/osmvenv; about 10 minutes)

Writes <footage>/_work/osm/scan-map.pickle: {place id: [(kind, detail, closed, [holes], [(lon, lat), ...])]}, everything
within REACH metres of the flight. anchor_scans.py reads it. Data (c) OpenStreetMap contributors, ODbL.
"""
import argparse, json, math, os, pickle, time
from collections import Counter
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
FOOTAGE = Path(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")))
WORK = FOOTAGE / "_work"
REACH = 450
AREAS = {"landuse", "natural", "leisure", "waterway", "man_made", "place", "amenity"}


def file(): return next((f for f in (WORK / "osm/scan-map.pickle", ROOT / "out/scan-map.pickle") if f.exists()), None)


def main():
    import osmium
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("pbf", nargs="+"); a.add_argument("--out", default=str(WORK / "osm/scan-map.pickle"))
    a = a.parse_args()
    J = json.loads((ROOT / "site/public/data/journey.json").read_text(encoding="utf8"))
    at = {p["id"]: p["position"][:2] for p in J["places"] if p["id"].startswith("drone-")}
    ids, c = list(at), np.array(list(at.values()))
    cos = math.cos(math.radians(42.1))

    def near(pts):
        """Places whose box this shape's box reaches."""
        lo, hi = pts.min(0), pts.max(0)
        r = np.array([REACH / 111000 / cos, REACH / 111000])
        return np.flatnonzero(((c + r > lo) & (c - r < hi)).all(1))
    out, seen = {i: [] for i in ids}, Counter()
    for f in a.pbf:
        t0 = time.time()
        keys = osmium.filter.KeyFilter("building", "building:part", "highway", "railway", "barrier", *AREAS)
        for o in osmium.FileProcessor(f).with_areas(keys).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA | osmium.osm.WAY)).with_filter(keys):
            t, area = o.tags, o.is_area()
            kind = next((k for k in ("building", "highway", "railway", "barrier", *sorted(AREAS)) if k in t), None)
            if not kind: continue
            line = kind in ("highway", "railway", "barrier") or t.get("natural") == "coastline" or t.get("waterway") in ("stream", "river", "canal", "ditch", "drain") or t.get("man_made") in ("pier", "breakwater", "groyne")
            if area == (line and t.get("area") != "yes"): continue  # every closed way comes twice: once as a line, once as an area
            for ring in ([(r, [list(h) for h in o.inner_rings(r)]) for r in o.outer_rings()] if area else [(o.nodes, [])]):
                pts = np.array([(n.lon, n.lat) for n in ring[0] if n.location.valid()] if not area else [(n.lon, n.lat) for n in ring[0]])
                if len(pts) < 2: continue
                hit = near(pts)
                if not len(hit): continue
                detail = {k: v for k, v in t if k in ("building", "highway", "railway", "barrier", "width", "lanes", "surface", "tunnel", "bridge", "layer", "building:levels", "height", *AREAS)}
                for i in hit:
                    out[ids[i]].append((kind, detail, area, [np.array([(n.lon, n.lat) for n in h]) for h in ring[1]], pts))
                seen[kind] += 1
        print(f"{os.path.basename(f)}: {dict(seen)} so far, {time.time() - t0:.0f} s", flush=True)
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    pickle.dump(out, open(a.out, "wb"))
    print({k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
