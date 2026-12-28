"""Towns where paths meet, in the pipeline: python -B tests/test_hubs.py"""
import copy, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "pipeline"))
import build_journey as B
import hubs as H

TOWN = {"id": "town", "name": "The Town", "position": [2, 0]}
def scan(i, stage, date="2024-08-01", inside=None): return {"id": i, "stage": stage, "date": date, "assets": [{}], **({"inside": inside} if inside else {})}
def journey():
    return {"stages": [{"id": f"s{n}", "end": f"2024-08-0{n}T10:00:00Z"} for n in (1, 2, 3)], "buildings": [{"id": "museum", "stops": ["b", "a"], "when": "passing"}],
            "places": [scan("x", "s1"), scan("stairs", "s2"), scan("a", "s2", "2024-08-09", "museum"), scan("b", "s2", "2024-08-09", "museum"), scan("y", "s2"), {**scan("off", "s2"), "assets": []}, scan("z", "s3")],
            "paths": [{"id": "one", "stages": ["s1", "s2", "s3"], "stops": ["x", "stairs", "a", "b", "y", "z"]}]}
def hand(*visits, **more): return {"hubs": [TOWN], "visits": {"one": list(visits)}, **more}
FIRST, BACK = {"hub": "town", "after": "s1", "stops": ["stairs"]}, {"hub": "town", "after": "s3", "id": "back", "name": "Back", "stops": ["museum", "off", "nowhere"]}
said = []
def lay(h, j=None): said.clear(); return H.lay(j or journey(), h, said.append)
def refused(h, word):
    try: lay(h)
    except ValueError as e: assert word in str(e), e; return True

j = lay(hand(FIRST, BACK)); p = j["paths"][0]
assert p["stops"] == ["x", "stairs", "y", "z", "b", "a"], p["stops"]   # the rooms in the order of the building, which is the one Dan gave
assert p["visits"][1] == {"hub": "town", "after": "s3", "id": "back", "name": "Back", "stops": ["b", "a"]} and j["hubs"] == [TOWN]
assert any("off" in t for t in said) and any("nowhere" in t for t in said), "a scan that is not shown is left out, and that is said"
assert j["buildings"][0]["when"] == "later" and [q["stage"] for q in j["places"]] == [q["stage"] for q in journey()["places"]], "the nearest recorded day stays"
assert lay(hand(FIRST, BACK), copy.deepcopy(j)) == j, "twice is the same"
assert lay(hand(FIRST))["buildings"][0]["when"] == "passing" and any(t.startswith("a: made after") for t in said)
assert "visits" not in lay(hand({**BACK, "stops": ["off"]}))["paths"][0], "a chapter without anything to see goes"
assert lay(hand({"hub": "town", "after": "s3"}))["paths"][0]["visits"] == [{"hub": "town", "after": "s3"}], "a path may only end there"
assert lay(hand({"hub": "town", "before": "s1"}))["paths"][0]["visits"] == [{"hub": "town", "before": "s1"}], "or start"
assert lay({}) == journey(), "without towns nothing changes"
assert lay(hand(FIRST, {**BACK, "stops": ["stairs", "a"]}))["paths"][0]["visits"][1]["stops"] == ["a"] and len(said) >= 2, "what an answer in the studio can lead to is only said"
# A second path meets the first one there; both may stop at the same scan. Nothing of the first one changes.
two = journey(); two["stages"].append({"id": "n1", "end": "2025-05-01T10:00:00Z"}); two["places"].append(scan("n", "n1", "2025-05-01")); two["paths"].append({"id": "two", "stages": ["n1"], "stops": ["n", "stairs"]})
h = hand(FIRST, BACK); h["visits"]["two"] = [{"hub": "town", "after": "n1", "stops": ["stairs"]}]; k = lay(h, two)
assert k["paths"][0] == j["paths"][0] and k["paths"][1]["stops"] == ["n", "stairs"] and k["buildings"] == j["buildings"]
# Mistakes in the file.
assert refused(hand({**FIRST, "after": "s9"}), "s9") and refused(hand({**FIRST, "hub": "city"}), "city") and refused(hand({**BACK, "id": "x"}), "x") and refused(hand({**BACK, "id": "museum"}), "museum")
assert refused(hand({"hub": "town", "before": "s2"}), "before") and refused(hand({"hub": "town", "before": "s1", "stops": ["x"]}), "before")

# The real ones: what was saved in the studio arrives as it is, and an order that was dragged there wins.
real = json.load(open(os.path.join(HERE, "..", "site", "public", "data", "journey.json"), encoding="utf8"))
rooms = next(b["stops"] for b in real["buildings"] if b["id"] == "museo-do-pobo-galego"); turned = rooms[::-1]
mine = {"buildings": {"museo-do-pobo-galego": {"order": turned}}, "places": {"luma-baskets": {"scene": {"shift": {"east": 1.5}, "come": {"stop": 40}}}}}
was = copy.deepcopy(mine); q = B.rooms(copy.deepcopy(real), mine); back = q["paths"][0]["visits"][-1]
assert mine == was and back["id"] == "back-in-santiago" and back["stops"][:5] == turned and [s for s in q["paths"][0]["stops"] if s in rooms] == turned
assert next(p for p in q["places"] if p["id"] == "luma-baskets")["scene"]["shift"]["east"] == 1.5
assert B.rooms(copy.deepcopy(real), {}) == real, "--rooms once more changes nothing"
print("all right")
