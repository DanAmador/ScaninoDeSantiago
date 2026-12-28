"""The review of phone scans on the server: comments with reasons, decisions, and that "Leave out" keeps a scan out of what is built.
Copies the notes, starts the server on a port of its own and stops it. Writes only below tests/data-reasons.

    python -B tests/reasons.py [port, 5297]
"""
import copy, http.client, json, os, shutil, subprocess, sys, time
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; root = here.parent; work = root.parent; port = int(sys.argv[1]) if len(sys.argv) > 1 else 5297; data = here / "data-reasons"
notes, site, op = data / "comments.json", data / "site", data / "first-opinions.json"
shutil.rmtree(data, ignore_errors=True); (site / "data").mkdir(parents=True)
real = work / "prep/comments.json"; first = real.read_bytes(); notes.write_bytes(first); before = json.loads(first)
journey = json.loads((root / "site/public/data/journey.json").read_text(encoding="utf8")); put = lambda j: (site / "data/journey.json").write_text(json.dumps(j), encoding="utf8")
put(journey); (site / "index.html").write_text("x")
bad = 0


def ok(what, good, more=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, "" if good else more)


def ask(path, body=None):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=60); c.request("POST" if body is not None else "GET", path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"} if body is not None else {})
    r = c.getresponse(); b = r.read(); c.close(); return r.status, b


say = lambda **b: ask("/comment", {"way": "on-the-site", **b}); saved = lambda: json.loads(notes.read_text(encoding="utf8"))
row = lambda id: next(r for r in json.loads(ask("/phones")[1]) if r["id"] == id)
view = {"from": [1, 2, 3], "to": [0, 0, 0]}
(data / "overview.json").write_text(json.dumps({"places": {"luma-x": {"from": {"path": "sides", "other": "x", "me": 5}, "sure": {"path": .4, "me": True}, "doubts": ["a"], "ask": "x", "scene": {}}, "luma-y": 5}}), encoding="utf8")
env = {**os.environ, "CAMINO_SIMPLE_WORK": str(data), "PROGRESS_PORT": str(port), "PROGRESS_NOTES": str(notes), "CAMINO_SCENES": str(data / "scenes.json"), "CAMINO_SITE": str(site), "CAMINO_FITS": str(root / "pipeline"), "CAMINO_CACHE": str(data / "cache"), "CAMINO_OPINIONS": str(op), "CAMINO_GROUND": str(root / "site/scripts/ground.mjs")}
# Without its two helpers in the background: they would cut and measure all splats again for this empty cache.
code = "import runpy,threading; threading.Thread.start=(lambda go: lambda t: None if t.name.endswith(('(measure)','(trim)')) else go(t))(threading.Thread.start); runpy.run_path('pipeline/progress.py',run_name='__main__')"
server = subprocess.Popen([sys.executable, "-B", "-c", code], cwd=root, env=env, stdout=open(data / "server.log", "w"), stderr=subprocess.STDOUT)
try:
    for _ in range(60):
        try: ask("/phones"); break
        except OSError: time.sleep(.5)
    P = json.loads(ask("/phones")[1]); D = json.loads(ask("/splats")[1])
    ok("every phone scan of the site is there", {p["id"] for p in P} == {p["id"] for p in journey["places"] if p["id"].startswith("luma-") and p["assets"]}, len(P))
    ok("all wait for a decision", all(p["group"] == "look" and not p["comments"] and not p["off"] for p in P))
    ok("the list of drone splats has no phone scan in it, for pages opened before", all(r["id"].startswith("drone-") and r["ways"] for r in D))
    F = json.loads(ask("/found")[1])
    ok("what was worked out, with how sure", F["luma-x"] == {"from": {"path": "sides"}, "sure": {"path": 0.4}, "doubts": ["a"], "ask": []} and list(F) == ["luma-x"], F)
    ok("no paths and no addresses in the list", not any(x in json.dumps(P).lower() for x in ("users", "latitude", ":\\", "http")))
    A, B = "luma-vakner", "luma-horsey"
    # comments
    ok("a comment with a spot, reasons and words", say(id=A, text="a cloud", reasons=["holes", "floaters", "holes"], view=view, spot=[1, 2, 3], key="abcdefgh1")[0] == 200)
    c = row(A)["comments"][0]
    ok("is stored in order, each reason once", c["reasons"] == ["floaters", "holes"] and c["text"] == "a cloud" and c["way"] == "on-the-site" and c["spot"] == [1, 2, 3], c)
    ok("sent twice, stored once", say(id=A, text="a cloud", reasons=["floaters"], view=view, key="abcdefgh1")[0] == 200 and len(row(A)["comments"]) == 1)
    ok("reasons alone are enough", say(id=A, text="", reasons=["wrong-size"], view=view)[0] == 200 and say(id=A, reasons=["blurry"], view=view)[0] == 200 and [c["text"] for c in row(A)["comments"]] == ["a cloud", "", ""])
    ok("words alone too, without an empty list", say(id=A, text="words", view=view)[0] == 200 and "reasons" not in row(A)["comments"][-1])
    # about one part or the whole scan, from the board: no view, no spot
    ok("a comment about one part, without a view", say(id=B, text="goes round it now", part="path")[0] == 200 and {k: row(B)["comments"][0].get(k) for k in ("part", "text", "view", "spot")} == {"part": "path", "text": "goes round it now", "view": None, "spot": None}, row(B)["comments"])
    ok("one about the whole scan too", say(id=B, text="lovely")[0] == 200 and not {"part", "view"} & set(row(B)["comments"][1]))
    ok("one without a part stays as it always was", "part" not in row(A)["comments"][0])
    was = notes.read_bytes()
    for what, b in {"an unknown part": {"text": "x", "part": "colour"}, "a list as part": {"text": "x", "part": ["path"]}, "an unknown reason": {"reasons": ["ugly"]}, "a text as reasons": {"reasons": "floaters"}, "a number in the list": {"reasons": [1]}, "a list in the list": {"reasons": [["holes"]]}, "a group as reasons": {"reasons": {"holes": 1}},
                    "nothing": {"text": " "}, "an empty list": {"text": "", "reasons": []}, "a number as text": {"text": 5, "reasons": ["holes"]}, "no view": {"text": "x", "view": None}, "another version": {"text": "x", "way": "standard"},
                    "an unknown scan": {"text": "x", "id": "luma-nothing"}, "a path as id": {"text": "x", "id": "../x"}, "a wrong decision": {"verdict": "maybe"}, "an unknown way to redo": {"verdict": "redo", "how": "paint"}, "a decision for an unknown reason": {"verdict": "redo", "reasons": ["ugly"]}, "a decision from the future": {"verdict": "keep", "ago": -5}, "a decision about another version": {"verdict": "keep", "way": "standard"}}.items():
        s, m = say(**{"id": A, "view": view, **b}); ok(f"refused in words: {what}", s == 400 and b" " in m, (s, m))
    ok("nothing of that was stored", notes.read_bytes() == was)
    n = row(A)["comments"][0]["n"]
    ok("solved", say(id=A, solve=n, on=True)[0] == 200 and row(A)["comments"][0]["solved"])
    ok("and open again", say(id=A, solve=n, on=False)[0] == 200 and not row(A)["comments"][0]["solved"])
    # what "redo" means, why, and decisions that arrive late
    J = lambda: (row(A)["verdict"], row(A)["judged"])
    ok("to clean up, with reasons", say(id=A, verdict="redo", how="clean", reasons=["holes", "blurry"])[0] == 200 and J()[0] == "redo" and J()[1]["how"] == "clean" and J()[1]["reasons"] == ["blurry", "holes"], J())
    ok("a page from before says only redo", say(id=A, verdict="redo")[0] == 200 and "how" not in J()[1] and "reasons" not in J()[1])
    ok("kept has no way to redo", say(id=A, verdict="keep", how="clean")[0] == 200 and "how" not in J()[1])
    s, m = say(id=A, verdict="out", ago=3600); ok("one made before the stored one does not replace it", s == 400 and b"later decision stays" in m and J()[0] == "keep", (s, m))
    old = int(time.time()) - 90000; ok("undo puts one back with its own time", say(id=A, verdict="redo", how="train", ago=0, back=old)[0] == 200 and J()[1]["at"] == old and J()[1]["how"] == "train", J())
    ok("one made an hour ago is stored with that time", say(id=A, verdict="keep", ago=3600)[0] == 200 and abs(J()[1]["at"] - time.time() + 3600) < 5, J()); say(id=A, verdict="", ago=0)
    ok("what can be trained again is said", row("luma-vakner")["again"] is True and row("luma-horsey")["again"] is False)
    # Claude's first look, whatever form its file has
    look = lambda j: (op.write_text(j if isinstance(j, str) else json.dumps(j), encoding="utf8"), json.loads(ask("/opinions")[1]))[1]
    ok("no first look: nothing, and no error", ask("/opinions") == (200, b"{}"))
    for what, j in {"a list": [{"id": A, "name": "x", "grade": "weak", "reason": "blurry  walls"}], "groups by id": {A: {"grade": "weak", "why": "blurry walls"}}, "one level down": {"when": "now", "scans": [{"id": A, "grade": "weak", "reason": "blurry walls"}, 5, {}]}, "by name": [{"name": row(A)["name"], "verdict": "weak", "note": "blurry walls"}]}.items():
        r = look(j); ok(f"first look as {what}", r == {A: {"grade": "weak", "reason": "blurry walls"}}, r)
    ok("a broken file is as good as none", look("{[") == {} and look([1, None, {"id": ["x"]}]) == {})
    ok("deleted", say(id=A, remove=n)[0] == 200 and all(c["n"] != n for c in row(A)["comments"]))
    # decisions
    for v in ("keep", "redo", "out"): ok(f"decision: {v}", say(id=B, verdict=v)[0] == 200 and row(B)["group"] == v)
    ok("taken back", say(id=B, verdict="")[0] == 200 and row(B)["group"] == "look")
    d = saved(); d[B]["verdict"] = "keep"; d[B]["judged"]["at"] = 1; notes.write_text(json.dumps(d), encoding="utf8")
    ok("made again since: it wants another look", row(B)["group"] == "look" and row(B)["stale"])
    drone = next(r for r in D if r["comments"] or r["verdict"])
    ok("a drone splat takes reasons too", say(id=drone["id"], way=drone["way"], text="", reasons=["cut-off"], view=view)[0] == 200)
    ok("but no decision about the file online", say(id=drone["id"], verdict="keep")[0] == 400)
    now = saved(); ok("all earlier comments and decisions are unchanged", all({**now[k], "comments": now[k]["comments"][:len(v["comments"])]} == v for k, v in before.items()))
    # Leave out: what is built and previewed asks the same file
    say(id=B, verdict="out")
    sys.path.insert(0, str(root / "pipeline")); import build_journey, preview
    ok("the build is told to leave it out", B in build_journey.left_out(saved()) and A not in build_journey.left_out(saved()))
    say(id=A, verdict="keep"); take, none = preview.choose(saved(), {}, {})
    ok("the preview names it", none.get(B) == "left out by you" and A not in none and A not in take and B not in take, (none.get(B), none.get(A)))
    built = preview.journey({}, {}, saved(), {}); p = {p["id"]: p for p in built["places"]}
    ok("nothing of it is in what is built", not p[B]["assets"] and p[B]["display"] == "none" and B not in built["paths"][0]["stops"])
    ok("the others are", p[A]["assets"] and A in built["paths"][0]["stops"] and sum(bool(x["assets"]) for i, x in p.items() if i.startswith("luma-")) == len(P) - 1)
    # Also when there is no drone splat to show.
    os.environ["PROGRESS_NOTES"] = str(notes); preview.PREVIEW = str(data / "preview"); preview.choose = lambda *_: ({}, {}); sys.argv = ["preview.py"]; preview.main()
    p = {p["id"]: p for p in json.loads((data / "preview/data/journey.json").read_text(encoding="utf8"))["places"]}
    ok("the preview leaves it out without any drone splat too", not p[B]["assets"] and p[A]["assets"])
    j = json.loads(ask("/camino/data/journey.json")[1]); q = next(x for x in j["places"] if x["id"] == B)
    ok("before that it stays online, and can be opened", q["assets"] and not row(B)["off"])
    # The site was built without it: here it can still be opened and taken back.
    j2 = copy.deepcopy(journey); q = next(x for x in j2["places"] if x["id"] == B); old = q["assets"]; q.update(assets=[], display="none"); j2["paths"][0]["stops"] = [s for s in j2["paths"][0]["stops"] if s != B]; time.sleep(.1); put(j2)
    j = json.loads(ask("/camino/data/journey.json")[1]); q = next(x for x in j["places"] if x["id"] == B)
    ok("built without it, the studio still shows it", q["assets"] == old and q["display"] == "splat" and row(B)["off"] and B not in j["paths"][0]["stops"], q["assets"])
    ok("taken back, it is a stop again here", say(id=B, verdict="keep")[0] == 200 and B in json.loads(ask("/camino/data/journey.json")[1])["paths"][0]["stops"])
    notes.write_text("{", encoding="utf8"); ok("a damaged file is an error, not an empty start", ask("/phones")[0] == 500 and say(id=A, verdict="keep")[0] == 500 and notes.read_text() == "{")
finally: server.kill(); server.wait()
ok("the real comments were not touched by this", True if real.read_bytes() == first else False, "changed meanwhile, perhaps by its owner")
shutil.rmtree(data, ignore_errors=True)
print("\nall good" if not bad else f"\n{bad} wrong"); sys.exit(bool(bad))
