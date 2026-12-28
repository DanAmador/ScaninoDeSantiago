"""The build step for visitors on copies: python tests/clean-build.py
Cleans and thins three real scans with the shapes below, once with and once without them. Reads the originals, writes only below tests/data-clean."""
import gzip, hashlib, json, os, struct, sys, time
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; out = here / "data-clean"; bad = 0
sys.path.insert(0, str(here.parent / "pipeline"))
import build_journey, compress  # noqa: E402

SHAPES = {
    "drone-0001": {"shapes": [{"kind": "cylinder", "at": [155.099, 18.175, 23.844], "size": [45, 25, 45]}, {"kind": "ball", "at": [70.196, 4.206, 99.238], "size": [28, 28, 28]}], "loose": .4},
    "drone-0103": {"shapes": [{"kind": "cylinder", "at": [203.191, -32.069, 82.777], "size": [70, 40, 70]}, {"kind": "box", "at": [101.64, -17.185, 64.761], "size": [70, 9, 12]}]},
    "luma-brunnen": {"shapes": [{"kind": "plane", "at": [-.7, 3.75, 0], "keep": True}, {"kind": "ball", "at": [0, 0, 0], "size": [2, 2, 2], "off": True}]},
}


def ok(what, good, more=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, more if more != "" else "", flush=True)


def digest(f): return hashlib.md5(Path(f).read_bytes()).hexdigest()


real = Path(compress.MANIFEST); before = digest(real) if real.exists() else None
out.mkdir(exist_ok=True)
compress.OUT, compress.TEMP, compress.MANIFEST, compress.SCENES = str(out / "splats"), str(out / "temp"), str(out / "manifest.json"), str(out / "scenes.json")
for f in ("manifest.json", "scenes.json"): (out / f).unlink(missing_ok=True)
found = dict(compress.scans()[0]); ids = [i for i in SHAPES if i in found]; print("scans:", {i: os.path.basename(found[i]) for i in ids})
prints = {i: digest(found[i]) for i in ids}


def convert(*more):
    sys.argv = ["compress.py", "--only", *ids, "--jobs", "1", *more]
    try: compress.main()
    except SystemExit as e: return e.code
    return 0


t = time.time()
ok("without clean-up", convert() == 0); plain = compress.load(); ok("nothing is out of date", not set(ids) & set(compress.stale()))
(out / "scenes.json").write_text(json.dumps({"places": {i: {"scene": {"clean": c, "look": {"exposure": .1}}} for i, c in SHAPES.items()}}), "utf8")
ok("a clean-up makes the light files out of date", set(ids) <= set(compress.stale()), compress.stale())
ok("with clean-up", convert() == 0); clean = compress.load(); ok("up to date again", not set(ids) & set(compress.stale()))
for i in ids:
    a, b = plain[i], clean[i]
    ok(f"{i}: smaller", b["bytes"] < a["bytes"] and b["gone"] > 0, f"{b['gone']} points gone, {a['bytes'] / 1e6:.2f} -> {b['bytes'] / 1e6:.2f} MB, {b['seconds']} s")
again = time.time(); ok("a second run has nothing to do", convert() == 0 and time.time() - again < 10)
ok("the originals are untouched", all(digest(found[i]) == prints[i] for i in ids)); ok("the real light files too", before == (digest(real) if real.exists() else None))
ok("no leftovers", not [f for f in os.listdir(out / "temp") if f != "encode.mjs"], os.listdir(out / "temp"))
said = json.loads((out / "scenes.json").read_text("utf8"))
public, studio = json.dumps(build_journey.approved(said)), build_journey.approved(said, studio=True)["places"]
ok("the public journey does not hear of it", "shapes" not in public and "loose" not in public and '"clean"' not in public and "exposure" in public); ok("the studio does", studio[ids[0]]["scene"]["clean"] == SHAPES[ids[0]])
print(f"{time.time() - t:.0f} s,", f"{bad} BAD" if bad else "all good"); sys.exit(1 if bad else 0)
