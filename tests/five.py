"""The rules of the server for the five simple parts, and how they move with a scan.   python tests/five.py"""
import copy, importlib.util, os, sys, tempfile
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; pipe = here.parent / "pipeline"; sys.path[:0] = [str(pipe)]
tmp = tempfile.mkdtemp(); os.environ.update(CAMINO_SCENES=tmp + "/scenes.json", PROGRESS_NOTES=tmp + "/comments.json", PROGRESS_PORT="5392")
def load(n):
    s = importlib.util.spec_from_file_location(n, pipe / (n + ".py")); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
b, p = load("build_journey"), load("progress"); bad = 0
def ok(what, good, x=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, "" if good else x)
rule = p.RULES["scene"]
def refused(v):
    try: rule(v, "scene"); return False
    except ValueError: return True
S, T, M = {"c": [1, 2, 3], "r": 9}, {"in": [0, 5, 30], "via": [[20, 6, 10]], "out": [30, 5, -20], "look": [0, 0, 0]}, {"at": [1, 0, 2], "from": "guess", "sure": .3}
ok("the parts are taken", not refused({"sphere": S, "path": T, "me": M, "fog": .3}))
ok("a lens for all of it, or for each point", not refused({"path": {**T, "lens": 60, "blur": .4}}) and not refused({"path": {**T, "lens": [42, 72, 42], "blur": [0, .5, 0]}}))
ok("each dot may look at a spot of its own", not refused({"path": {**T, "look": [[0, 0, 0]] * 3}}))
ok("up to eight dots between, each with its own spot, lens, blur and fog", not refused({"path": {**T, "via": [[1, 1, 1]] * 8, "look": [[0, 0, 0]] * 10, "lens": [42] * 10, "blur": [0] * 10, "fog": [0] * 10}}))
for what, v in {"half a sphere": {"sphere": {"r": 3}}, "a lens like a fish eye": {"path": {**T, "lens": 140}}, "a blur of two": {"path": {**T, "blur": [0, 2, 0]}}, "nine dots": {"path": {**T, "via": [[0, 0, 0]] * 9}}, "too much fog": {"fog": 2}, "an unknown origin": {"me": {**M, "from": "x"}}, "a sphere of nothing": {"sphere": {**S, "r": 0}}, "words as a spot": {"me": {**M, "at": "here"}}}.items(): ok(f"refused: {what}", refused(v))
x = p.lay({"path": copy.deepcopy(T), "sphere": S}, {"path": {**T, "via": []}})
ok("a path without dots replaces one with dots", not x["path"].get("via") and x["sphere"] == S, x)
ok("taking a part away", "sphere" not in p.lay({"sphere": S, "fog": .2}, {"sphere": None}))
g = b.merge({"scene": {"path": copy.deepcopy(T), "sphere": S}}, {"scene": {"path": {**T, "via": []}, "sphere": {"c": [0, 0, 0], "r": 4}}})
ok("the journey takes a part whole", g["scene"]["path"]["via"] == [] and g["scene"]["sphere"]["r"] == 4, g)
print(f"{bad} BAD" if bad else "all good"); sys.exit(1 if bad else 0)
