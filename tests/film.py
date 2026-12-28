"""The film version of a way (pipeline/filmed.py), and that nothing the owner chose is filmed.   python -B tests/film.py"""
import copy, json, math, os, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(here, "..", "pipeline")); tmp = tempfile.mkdtemp(); sys.dont_write_bytecode = True
os.environ.update(CAMINO_FILM=tmp + "/film.json", CAMINO_SIMPLE=tmp + "/simple.json")
import filmed as F
import parts
bad = 0
def ok(what, good, x=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, "" if good else x)
eye = lambda az, r, y: [r * math.sin(az), y, r * math.cos(az)]
mid = [0, 2.4, 0]; step = math.radians(15); all_round = [[i * step - math.pi, .5, 4.2, 72] for i in range(24)]
way = {"in": eye(-1.2, 14, 6), "via": [eye(-.5, 10, 4), eye(.2, 9.5, 4), eye(.9, 10, 4)], "out": eye(1.6, 14, 6), "look": mid, "seconds": 8}
film = {"style": "statue low and wide", "lens": 72, "step": step, "blur": .5, "fog": .3, "low": all_round, "sure": .9, "seat": {"rotation": [0, 0, 0, 1], "scale": 1, "offset": [0, 0, 0]}}
size = lambda e, w: 1 / (math.dist(e, mid) * F.half(w))
new = F.filmed(way, film, mid); at = [new["in"], *new["via"], new["out"]]; was = [way["in"], *way["via"], way["out"]]
ok("in and out stay as they were, with the usual lens", new["in"] == [round(v, 3) for v in way["in"]] and new["lens"][0] == new["lens"][-1] == 42 and new["blur"][0] == 0, new)
ok("the fog comes and goes with the low view", new["fog"][0] == new["fog"][-1] == 0 and max(new["fog"]) == new["fog"][2] == .3 and all(f <= .3 * (w > 42) for f, w in zip(new["fog"], new["lens"])), new)
ok("low and wide in the middle", new["via"][1][1] < .7 and new["lens"][2] > 64, new)
ok("each point is seen from the same side", all(abs(F.turn(math.atan2(a[0], a[2]), math.atan2(b[0], b[2]))) < .01 for a, b in zip(at, was)))
grow = [size(a, w) / size(b, 42) for a, b, w in zip(at, was, new["lens"])]
ok("the statue is never smaller than today and little larger", all(.95 < g < 1.45 for g in grow), grow)
ok("everything else of the way stays", new["seconds"] == 8 and new["look"] == mid)
ok("no way, no film: nothing breaks", F.filmed(None, film, mid) is None and F.filmed({"keys": []}, film, mid) == {"keys": []} and F.filmed(way, {}, mid) == way)
gap = {**film, "low": [q for q in all_round if abs(F.turn(q[0], .55)) > .3]}; new = F.filmed(way, gap, mid)
ok("across a side that is not clean it goes high", not ("lens" in new and new["lens"][2] > 50 and new["lens"][3] > 50), new)
ok("spots on the other side leave the way alone", F.filmed(way, {**film, "low": [[math.pi, .5, 5, 72]]}, mid) == way)
side = {**film, "low": [q for q in all_round if abs(F.turn(q[0], -.5)) < .2]}; ok("one low dot beside the middle is not enough", F.filmed(way, side, mid) == way)
ok("a way that was chosen with a lens of its own stays", F.filmed({**way, "lens": 52}, film, mid) == {**way, "lens": 52})
ok("a room gets its lens and nothing else", F.filmed(way, {"style": "room", "lens": 58}, mid) == {**way, "lens": 58})
close = {**way, "via": [eye(-.5, 3.5, 2), eye(.2, 3, 2), eye(.9, 3.5, 2)]}; ok("a way that is closer already stays", F.filmed(close, film, mid) == close)
two = {**way, "via": []}; ok("a way without dots between stays", "lens" not in F.filmed(two, film, mid))
# Under what was saved.
seat = film["seat"]; scene = {"sphere": {"c": mid, "r": 9}, "path": way, "fog": 0}
for f, places in (("simple.json", {"luma-x": {"scene": scene, "seat": seat}}), ("film.json", {"luma-x": film})):
    with open(os.path.join(tmp, f), "w") as h: json.dump({"places": places}, h)
lay = lambda own=None, t=seat: parts.lay({"id": "luma-x", "transform": t, **({"scene": copy.deepcopy(own)} if own else {})}, {"scene": own} if own else None)["scene"]
ok("the worked-out way is filmed", lay()["path"]["lens"][2] > 64 and max(lay()["path"]["fog"]) == .3 and "fog" not in lay())
ok("a way of the owner is not", lay({"path": {**way, "via": way["via"][:1]}})["path"] == {**way, "via": way["via"][:1]})
ok("nor one they found right", "lens" not in lay({"checked": ["path"]})["path"])
ok("nor their old views", "lens" not in lay({"walk": {"azimuth": 0, "pitch": .2, "distance": 9}})["path"])
ok("their fog stays theirs, also none, also in the old words", lay({"fog": 0})["fog"] == 0 and lay({"look": {"haze": .4}})["fog"] == .4)
ok("a film path they moved a dot of keeps its fog", "fog" not in lay({"path": lay()["path"]}) and max(lay({"path": lay()["path"]})["path"]["fog"]) == .3)
ok("where nothing is filmed the fog is as worked out", lay({"checked": ["path"]})["fog"] == 0)
moved = lay(None, {**seat, "offset": [5, 1, 0]})["path"]; ok("a scan that was moved takes it along", abs(moved["via"][1][0] - lay()["path"]["via"][1][0] - 5) < .01 and moved["lens"] == lay()["path"]["lens"], moved)
film["sure"] = .4
with open(os.path.join(tmp, "film.json"), "w") as h: json.dump({"places": {"luma-x": film}}, h)
os.utime(os.path.join(tmp, "film.json"), (1, 1)); ok("what is only a proposal changes nothing", "lens" not in lay()["path"])
print(f"{bad} BAD" if bad else "all good"); sys.exit(1 if bad else 0)
