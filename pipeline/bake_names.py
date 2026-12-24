"""Name the walk: where each stage starts and ends, and the nearest town or village all along it.

  python pipeline/bake_names.py <file.osm.pbf> [...]      (Python from _work/tools/osmvenv)

Writes site/public/data/names.json: {"<stage>": {"from", "to", "along": [[index into the stage's
coordinates, name], ...]}}. Data (c) OpenStreetMap contributors, ODbL.
"""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np

DATA = Path(__file__).resolve().parents[1] / "site/public/data"
# How much further away a place may be and still win: people say the town, not the hamlet beside it.
WEIGHT = {"city": 4.0, "town": 2.6, "village": 1.5, "suburb": 0.8, "hamlet": 0.7}


def places(pbf):
    import osmium
    f = osmium.FileProcessor(pbf, osmium.osm.NODE).with_filter(osmium.filter.TagFilter(*[("place", k) for k in WEIGHT]))
    return [(o.location.lon, o.location.lat, o.tags["name"].replace("Centro Histórico do ", ""), WEIGHT[o.tags["place"]]) for o in f if "name" in o.tags and o.lat < 43.3 and o.lon < -8]


def main():
    J = json.loads((DATA / "journey.json").read_text(encoding="utf8"))
    with ProcessPoolExecutor(2) as pool:
        P = [p for l in pool.map(places, sys.argv[1:]) for p in l]
    xy, w = np.array([p[:2] for p in P]), np.array([p[3] for p in P])

    def name(c, reach):
        d = np.hypot((xy[:, 0] - c[0]) * 82500, (xy[:, 1] - c[1]) * 111100)
        score = np.where(d < reach * np.minimum(w, 2.6), d / w, np.inf)
        i = int(score.argmin())
        return P[i][2] if np.isfinite(score[i]) else None

    out = {}
    for s in J["stages"]:
        c, along = s["coordinates"], []
        for i in range(0, len(c), 6):
            n = name(c[i], 1300)
            if n and (not along or along[-1][1] != n): along.append([i, n])
        # A name that holds for less than about 600 m only flickers.
        along = [a for k, a in enumerate(along) if k in (0, len(along) - 1) or along[k + 1][0] - a[0] > 18]
        along = [a for k, a in enumerate(along) if not k or a[1] != along[k - 1][1]]
        out[s["id"]] = {"from": name(c[0], 2500), "to": name(c[-1], 2500), "along": along}
        print(s["id"], out[s["id"]]["from"], "->", out[s["id"]]["to"], "|", ", ".join(a[1] for a in along)[:150])
    (DATA / "names.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf8")


if __name__ == "__main__":
    main()
