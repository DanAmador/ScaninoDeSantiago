"""Do the photo cameras stand where the drone was, once the scan is seated as the server says? Reads only.
Three frames: splat (east, north, up of the line-up) -> place (east, up, south) -> map.
    python check/seat/seat.py [place ...]
"""
import json, math, os, sys
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; studio = here.parent.parent; work = studio.parent
real = Path.home() / "OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline"
os.environ.update(PROGRESS_NOTES=str(here / "none.json"), CAMINO_SCENES=str(here / "none2.json"), CAMINO_SITE=str(work / "polish/all/site/dist"), CAMINO_FITS=str(work / "polish/all/pipeline"))
sys.path[:0] = [str(studio / "pipeline"), str(real)]
import numpy as np
import build_journey
g = {"__name__": "server", "__file__": str(real / "progress.py")}
exec(compile((studio / "pipeline/progress.py").read_text(encoding="utf8"), "progress.py", "exec"), g)
terrain = json.loads((work / "polish/all/site/public/data/terrain.json").read_text("utf8"))
J = {p["id"]: p for p in g["journey"]("localhost:5251")["places"]}
raw = {r["id"]: r for r in g["splats"]()}
def place_frame(t, pts):  # splat -> metres east, up, south of the place, as three.js does it
    return np.array([build_journey.spin(t["rotation"], [float(v) * t.get("scale", 1) for v in p]) for p in pts]) + t["offset"]
for id in sys.argv[1:] or list(raw):
    p, r = J[id], raw[id]; C = json.loads(g["cameras"](id)); A = json.loads(g["about"](id))
    names = [s["name"] for s in C["shots"]]; at = [s["at"] for s in C["shots"]]
    out = {}
    for label, pos, t in (("gps", r["position"], r["transform"]), ("fitted", p["position"], p["transform"])):
        q = place_frame(t, at); d, h = [], []
        for n, v in zip(names, q):
            f = A["photos"].get(n)
            if not f or not f["at"]: continue
            e = (f["at"][1] - pos[0]) * terrain["mPerLon"]; s = -(f["at"][0] - pos[1]) * terrain["mPerLat"]
            d.append((v[0] - e, v[2] - s)); h.append(v[1] - f["high"])
        d = np.array(d); h = np.array(h)
        out[label] = f"cameras minus drone GPS: median {np.median(d, 0).round(1)} m (east, south), spread {np.hypot(*(d - np.median(d, 0)).T).mean().round(2)}; height minus take-off height {np.median(h).round(1)} +- {h.std().round(2)}"
    print(id, len(at), "photos;", "transform", p["transform"], "fitted", p.get("fitted")); [print("   ", k, v) for k, v in out.items()]
    y = place_frame(p["transform"], at)[:, 1]; print("    camera heights above the scan's ground", y.min().round(1), "to", y.max().round(1), "| published:", p["studio"]["published"] and (p["studio"]["published"]["position"], p["studio"]["published"]["transform"]), "| ways", [w["way"] for w in r["ways"]])
