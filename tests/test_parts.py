"""The five simple parts under what the owner saved: python -B tests/test_parts.py"""
import copy, json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "pipeline"))
import parts
import build_journey as B

AUTO = {"sphere": {"c": [1, 3, 2], "r": 20}, "path": {"in": [30, 10, 0], "via": [[25, 9, 12]], "out": [0, 10, 30], "look": [1, 3, 2]}, "me": {"at": [5, 0, 5], "from": "recording", "sure": .95}, "fog": 0}
SEAT = {"rotation": [0, 0, 0, 1], "scale": 1, "offset": [0, 0, 0]}
parts.found = lambda: {"luma-a": {"scene": AUTO, "seat": SEAT}, "drone-1": {"scene": AUTO, "seat": SEAT}}
near = lambda a, b: all(abs(x - y) < .02 for x, y in zip(a, b))


def place(id="luma-a", **t): return {"id": id, "position": [0, 0, 0], "assets": {"desktop": {}}, "transform": {**SEAT, **t}}
def saved(scene, **more): return {"scene": scene, **more}


p = parts.lay(place()); assert p["scene"] == AUTO                                   # nothing saved: as worked out
p = parts.lay(place(offset=[10, 0, 0], scale=2)); assert near(p["scene"]["sphere"]["c"], [12, 6, 4]) and p["scene"]["sphere"]["r"] == 40   # moved and twice as large
h = math.sqrt(.5); p = parts.lay(place(rotation=[0, h, 0, h])); assert near(p["scene"]["me"]["at"], [5, 0, -5])   # a quarter turn
assert "scene" not in parts.lay(place("drone-1"))                                   # a splat of the first line-ups: its axes are others
assert parts.lay({**place("drone-1"), "fitted": {"lineup": 2}})["scene"] == AUTO
assert "scene" not in parts.lay(place("luma-unknown"))                              # without parts all stays as it was
for old, key, want in (
    ({"clean": {"reach": 7, "middle": [4, 5]}}, "sphere", {"c": [4, 3, 5], "r": 7}),
    ({"clean": {"reach": 7}}, "sphere", {"c": [1, 3, 2], "r": 7}),
    ({"dan": {"at": [1, 0, 1], "pose": "stand"}}, "me", {"at": [1, 0, 1], "from": "seen", "sure": 1}),
    ({"look": {"haze": .3}}, "fog", .3),
    ({"sphere": {"c": [0, 1, 0], "r": 5}}, "sphere", {"c": [0, 1, 0], "r": 5}),
    ({"fog": .6, "look": {"haze": .3}}, "fog", .6)):
    s = saved(old); keep = copy.deepcopy(s); p = B.chosen(parts.lay(place()), s, studio=True); assert p["scene"][key] == want, (old, p["scene"][key])
    assert s == keep, "the saved file must not change"
    for k, v in old.items(): assert all(p["scene"][k].get(a) == b for a, b in v.items()) if isinstance(v, dict) else p["scene"][k] == v, ("lost", k)
p = B.chosen(parts.lay(place()), saved({"sphere": {"c": [0, 1, 0], "r": 5}}), studio=True); assert p["scene"]["clean"] == {"reach": 5, "middle": [0, 0], "ball": True}
assert "clean" not in parts.lay(place())["scene"]                                   # a worked out sphere cuts nothing
key = lambda i: {"eye": [i, 5, 9], "look": [i, 1, 0]}
p = B.chosen(parts.lay(place()), saved({"path": {"seconds": 8, "keys": [key(i) for i in range(6)]}}), studio=True)["scene"]["path"]
assert p["in"] == [0, 5, 9] and p["out"] == [5, 5, 9] and len(p["via"]) == 3 and len(p["look"]) == 5 and p["seconds"] == 8 and len(p["keys"]) == 6
p = B.chosen(parts.lay(place()), saved({"walk": {"azimuth": .8, "pitch": .3, "distance": 10}}), studio=True)["scene"]
far = math.dist(p["path"]["via"][0], [1, 3, 2]); assert abs(far - 10) < .1 and p["walk"]["distance"] == 10
mine = {"in": [9, 9, 9], "via": [], "out": [8, 8, 8]}
p = B.chosen(parts.lay(place()), saved({"path": mine, "walk": {"azimuth": 0, "distance": 4}}), studio=True)["scene"]["path"]; assert p == mine
p = B.chosen(parts.lay(place(offset=[3, 0, 0])), saved({"sphere": {"c": [0, 1, 0], "r": 5}, "path": mine, "me": {"at": [1, 1, 1], "from": "seen", "sure": 1}}, seat={"position": [0, 0, 0], "offset": [0, 0, 0]}), studio=True)["scene"]
assert near(p["sphere"]["c"], [3, 1, 0]) and near(p["path"]["in"], [12, 9, 9]) and near(p["me"]["at"], [4, 1, 1])   # what was saved moves along with the scan
# Every value that was worked out has the shape the site expects.
with open(os.path.join(HERE, "..", "pipeline", "simple.json"), encoding="utf8") as f: real = json.load(f)["places"]
three = lambda q: len(q) == 3 and all(math.isfinite(v) for v in q)
for id, v in real.items():
    s = v["scene"]; w = s["path"]; look = w["look"]; n = 2 + len(w["via"])
    assert three(s["sphere"]["c"]) and s["sphere"]["r"] > 0 and three(w["in"]) and three(w["out"]) and all(map(three, w["via"])) and len(w["via"]) <= 3, id
    assert three(look) if not isinstance(look[0], list) else len(look) == n and all(map(three, look)), id
    assert three(s["me"]["at"]) and s["me"]["from"] in ("recording", "seen", "guess") and 0 <= s["me"]["sure"] <= 1 and 0 <= s["fog"] <= 1, id
print("ok,", len(real), "scans")
