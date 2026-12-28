"""As clean-build.py for a version that is not on the site yet: python tests/clean-0103.py <studio address>"""
import gzip, json, os, sys, urllib.request
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; out = here / "data-clean"; sys.path.insert(0, str(here.parent / "pipeline"))
import compress  # noqa: E402
compress.OUT, compress.TEMP = str(out / "splats"), str(out / "temp-0103"); os.makedirs(compress.OUT, exist_ok=True); os.makedirs(compress.TEMP, exist_ok=True)
Path(compress.TEMP, "encode.mjs").write_text(compress.ENCODER, "utf8")
get = lambda u: urllib.request.urlopen(u).read()
p = next(p for p in json.loads(get(sys.argv[1] + "/camino/data/journey.json"))["places"] if p["id"] == "drone-0103")
f = out / "drone-0103-studio.spz"; f.write_bytes(get(p["assets"][0]["url"]))
job = {"transform": p["transform"], "loose": 0, "shapes": [{"kind": "cylinder", "at": [203.191, -32.069, 82.777], "size": [70, 40, 70]}, {"kind": "box", "at": [101.64, -17.185, 64.761], "size": [70, 9, 12]}]}
a, b = compress.convert("drone-0103", str(f), 600_000, 3), compress.convert("drone-0103", str(f), 600_000, 3, job)
print("ok  " if b["bytes"] < a["bytes"] and b["gone"] == 7287 else "FAIL", p["assets"][0]["way"], f"{b['gone']} points gone (the studio said 7287), {a['bytes'] / 1e6:.2f} -> {b['bytes'] / 1e6:.2f} MB")
