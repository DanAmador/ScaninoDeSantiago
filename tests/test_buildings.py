"""Buildings in the pipeline: python -B tests/test_buildings.py"""
import copy, json, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "pipeline"))
os.environ["CAMINO_NEAR"] = os.environ["CAMINO_SUGGESTED"] = os.path.join(tempfile.gettempdir(), "camino-none.json")
import buildings as H
import build_journey as B

HAND = [{"id": "museum", "name": "The Big Museum", "the": True, "named": True, "rooms": ["a", "b", "c"], "arranged": {"from": [0, 0], "rooms": {i: {"lies": 0, "middle": [1, 2], "size": [4, 4], "turned": 90, "at": [10 * n, 5]} for n, i in enumerate("abc")}}},
        {"id": "bar", "name": "Secret Bar", "named": False, "rooms": ["d"]}]
T = {"mPerLon": 1000, "mPerLat": 1000}
def place(i, at, hour, **scene): return {"id": i, "stage": "s1", "date": f"2024-08-27T{hour:02}:00:00Z", "position": [at, 0], "display": "splat", "assets": [{}], "scene": {"setting": "indoor", **scene}}
def journey(): return {"stages": [{"id": "s1", "coordinates": [[0, 0, 0], [1, 0, 0], [2, 0, 0]]}], "places": [{**place("x", 0, 1), "scene": {}}, place("c", .1, 9), place("a", .2, 7, limits={"yaw": [3, .5]}), {**place("y", .25, 1), "scene": {}}, place("b", .3, 8), place("d", 1, 3), place("e", 2, 4)], "paths": [{"stops": ["x", "c", "a", "y", "b", "d", "e"]}]}
NAMES = {"s1": {"along": [[0, "One"], [1, "Two"]]}}
said = []
def lay(scenes=None, **k): j = journey(); H.begin(j["places"], scenes, T, HAND); return H.lay(j, scenes, NAMES, HAND, said.append, **k)


j = lay(); by = {b["id"]: b for b in j["buildings"]}
assert by["museum"]["stops"] == ["a", "b", "c"], "by the clock"
assert j["paths"][0]["stops"] == ["x", "a", "b", "c", "y", "d", "e"] == [p["id"] for p in j["places"]], "together where the first of them passes"
assert "Secret Bar" not in json.dumps(j) and any("bar" in t for t in said), "an unconfirmed name stays out, and that is said"
assert by["bar"]["town"] == "Two" and by["house-e"]["stops"] == ["e"], "an indoor scan nobody knows of gets a building of its own"
p = {p["id"]: p for p in j["places"]}; assert "inside" not in p["x"] and p["e"]["inside"] == "house-e"
assert p["a"]["scene"]["shift"] == {"east": -202.0, "south": 6.0, "turn": 1.5708}, p["a"]["scene"]["shift"]   # its middle [1, 2] comes to lie at [2, -1]
assert abs(p["a"]["scene"]["limits"]["yaw"][0] - H.small(3 + 1.5708)) < 1e-3, "the directions one may look from turn with it"
assert "shift" not in p["d"]["scene"], "one room alone is not moved"

# The answers of the studio win.
s = {"buildings": {"museum": {"order": ["c", "a"]}, "bar": {"name": "Real Bar", "named": True}, "new": {"name": "New House", "named": True, "the": True}}, "places": {"e": {"scene": {"inside": "new"}}, "b": {"scene": {"inside": "house-b"}}, "x": {"scene": {"setting": "outdoor"}}}}
j = lay(s); by = {b["id"]: b for b in j["buildings"]}
assert by["museum"]["stops"] == ["c", "a"] and by["house-b"]["stops"] == ["b"] and by["bar"]["name"] == "Real Bar" and by["new"]["stops"] == ["e"]
j = lay({"buildings": {"museum": {"order": ["c", "a"]}}}); assert j["buildings"][0]["stops"] == ["c", "a", "b"] or j["buildings"][0]["stops"] == ["b", "c", "a"], j["buildings"][0]["stops"]
j = lay({"places": {"a": {"scene": {"setting": "outdoor"}}}, "buildings": {"museum": {"named": False}}}); assert "a" not in j["buildings"][0]["stops"] and "Big Museum" not in json.dumps(j)
j = lay({"places": {i: {"scene": {"inside": "bar"}} for i in "abc"}}); assert [b["id"] for b in j["buildings"]] == ["bar", "house-e"] and len(j["buildings"][0]["stops"]) == 4, "a building without rooms is not there"
assert H.lay(H.lay(journey(), None, NAMES, HAND, said.append), None, NAMES, HAND, said.append) == H.lay(journey(), None, NAMES, HAND, said.append), "twice is the same"
none = journey(); none["places"] = [q for q in none["places"] if not q["scene"]]; none["paths"][0]["stops"] = ["x", "y"]; was = copy.deepcopy(none); H.lay(none, None, NAMES, HAND, said.append); assert none.pop("buildings") == [] and none == was, "without rooms nothing changes"
# A name that was taken back does not stay in the id, and an unconfirmed building does not lie at the house it might be. The review page keeps its id.
back = {"buildings": {"cafe-secreto": {"named": False, "at": [5, 5]}, "real-bar": {"name": "Real Bar", "named": True, "at": [6, 6]}}, "places": {"a": {"scene": {"inside": "cafe-secreto"}}, "e": {"scene": {"inside": "real-bar"}}}}
j = lay(back); by = {b["id"]: b for b in j["buildings"]}; assert "cafe" not in json.dumps(j) and by["house-a"]["stops"] == ["a"] and by["house-a"]["position"] == [.2, 0] and by["real-bar"]["position"] == [6, 6]
assert next(p for p in j["places"] if p["id"] == "a")["inside"] == "house-a" and "cafe-secreto" in [b["id"] for b in lay(back, studio=True)["buildings"]]
assert "inside" not in json.dumps(B.approved({"places": {"a": {"scene": {"inside": "bar", "fog": 1}}}})), "the building stands beside the scene"

# On the real scans: what was saved for a room arrives unchanged, on top of where it was put.
f = os.path.join(HERE, "..", "site", "public", "data", "journey.json"); real = json.load(open(f, encoding="utf8"))
# (the way itself is laid by parts.py, see test_parts.py)
mine = {"places": {"luma-baskets": {"scene": {"shift": {"east": 1.5, "turn": .25}, "limits": {"yaw": [1, 2]}}}}}
j = B.rooms(copy.deepcopy(real), mine); q = next(p for p in j["places"] if p["id"] == "luma-baskets"); o = next(p for p in real["places"] if p["id"] == "luma-baskets")
assert q["scene"]["shift"]["east"] == 1.5 and q["scene"]["shift"]["turn"] == .25 and q["scene"]["limits"]["yaw"] == [1, 2] and q["scene"]["path"] == o["scene"]["path"]
assert B.rooms(copy.deepcopy(real), {}) == real, "--rooms once more changes nothing"
# Said to be outside, or inside: that goes along too, and back again.
turned = B.rooms(copy.deepcopy(real), {"places": {"luma-baskets": {"scene": {"setting": "outdoor"}}, "drone-0062": {"scene": {"setting": "indoor"}}, "luma-a-vaca": {"scene": {"setting": "indoor"}}}}); q = {p["id"]: p for p in turned["places"]}
assert q["luma-baskets"]["scene"]["setting"] == "outdoor" and not {"inside", "room"} & q["luma-baskets"].keys() and "luma-baskets" not in json.dumps([b["stops"] for b in turned["buildings"]])
assert q["luma-baskets"]["scene"].get("shift") != o["scene"].get("shift"), "it goes back to where it was scanned"
assert all(sum(p["id"] in b["stops"] for b in turned["buildings"]) == 1 for p in turned["places"] if (p.get("scene") or {}).get("setting") == "indoor" and p["assets"] and p["display"] != "none")
assert (again := B.rooms(turned, {})) == real or [p["id"] for p in again["places"] if p not in real["places"]] == ["drone-0062"] and next(p for p in again["places"] if p["id"] == "drone-0062")["scene"]["setting"] == "outdoor", "taken back"
# Without one of the lists it stops.
kept, H.HAND = H.HAND, "nowhere.json"
try: B.rooms(copy.deepcopy(real), {}); raise AssertionError("it went on without buildings.json")
except SystemExit as e: assert "nowhere.json" in str(e)
H.HAND = kept
print("all right")
