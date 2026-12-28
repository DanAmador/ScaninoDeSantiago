"""Rooms in the pipeline: python -B tests/test_rooms.py"""
import json, math, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "pipeline"))
import numpy as np
import rooms as R
import compress as C

ROOM = {"outline": [[0, 0], [4, 0], [4, 3], [0, 3]], "turn": .5, "floor": 0, "top": 3, "blur": 1}
assert not R.faults(ROOM)
for wrong in ({"outline": [[0, 0], [1, 0]]}, {"outline": [[0, 0], [1, 0], [2, 0]]}, {"top": .5}, {"blur": 0}, {"wall": 9}, {"name": "Bar"}): assert R.faults({**ROOM, **wrong}), wrong
assert R.kept() and all(len(r["outline"]) <= 8 for r in R.kept().values())

# Into the journey: only indoor scans, with the way to their colours, and an old room goes.
with tempfile.TemporaryDirectory() as d:
    json.dump({"rooms": {"a": ROOM, "b": ROOM}}, open(os.path.join(d, "rooms.json"), "w")); open(os.path.join(d, "a.webp"), "w").close()
    place = lambda i, setting, **k: {"id": i, "transform": {"scale": 1}, "scene": {"setting": setting}, **k}
    data = {"places": [place("a", "indoor"), place("b", "outdoor", room=ROOM), place("c", "indoor", room=ROOM)]}
    a, b, c = R.lay(data, os.path.join(d, "rooms.json"), d)["places"]
    assert a["room"] == {**ROOM, "colours": "shells/a.webp"} and "room" not in b and "room" not in c
    data["places"][1]["scene"]["setting"] = "indoor"
    try: R.lay(data, os.path.join(d, "rooms.json"), d); raise AssertionError("a room without colours")
    except SystemExit as e: assert "b has a room" in str(e)

# Colours: a red wall, a blue one, and two that nobody filmed get the plain colour between them.
rng = np.random.default_rng(1); n = 40000; s = rng.random((n, 2)); half = n // 2
u = np.where(np.arange(n)[:, None] < half, np.stack([s[:, 0] * 4, s[:, 1] * 3, 0 * s[:, 0]], 1), np.stack([s[:, 0] * 4, s[:, 1] * 3, 0 * s[:, 0] + 3], 1)); col = np.where(np.arange(n)[:, None] < half, [[.8, .1, .1]], [[.1, .1, .8]])
v = np.stack([u[:, 0] * math.cos(.5) - u[:, 2] * math.sin(.5), u[:, 1], u[:, 0] * math.sin(.5) + u[:, 2] * math.cos(.5)], 1)
assert np.allclose(R.along(v, .5), u)
im, seen = R.bake(ROOM, v, np.ones(n), col, np.full((n, 3), .03)); mean = [im[:, 32 * i:32 * i + 32].reshape(-1, 3).mean(0) for i in range(6)]
assert im.shape == (32, 6 * 32, 3) and seen[0] > .9 and seen[2] > .9 and seen[1] < .3 and seen[3] < .3
assert mean[0][0] > 150 > mean[0][2] and mean[2][2] > 150 > mean[2][0], mean

# What makes a light file out of date: the walls of the room, and nothing that only the page asks for.
rules = {k: k for k in ("phone", "room", "drone", "clean")}; me = os.path.abspath(__file__)
def sign(rules=rules, **k): view = {"phone": True, "place": {"id": "a", "transform": {"scale": 1}, "stand": {"focus": [0, 1, 0], "edge": 3}}, "room": {q: x for q, x in {**ROOM, **k}.items() if q in ("outline", "turn", "floor", "top", "blur", "wall")}}; return C.signs("a", me, C.usual(view), None, view, rules)
assert sign() == sign(over=False, colours="x", low=[1], cut=2, clear=3, away=2)
assert all(sign(**k) != sign() for k in ({"top": 4}, {"floor": 1}, {"turn": 0}, {"blur": 2}, {"wall": 1}, {"outline": [[0, 0], [5, 0], [5, 3]]}))
assert sign({**rules, "room": "new"}) != sign() == sign({**rules, "phone": "new"})
print("all right")
