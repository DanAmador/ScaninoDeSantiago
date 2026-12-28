"""Checks the studio server on port 5251 with copies of the notes, then stops it. Reads the real data, writes only below tests/.

    python tests/check.py
"""
import hashlib, http.client, json, math, os, shutil, subprocess, sys, threading, time
from pathlib import Path
sys.dont_write_bytecode = True; sys.path.append(str(Path(__file__).resolve().parent.parent / "pipeline"))
here = Path(__file__).resolve().parent; work = Path(os.environ.get("CAMINO_WORK") or here.parent.parent); data = here / "data-check"; PORT = int(os.environ.get("CHECK_PORT", os.environ.get("PORT", 5294)))
dist = Path(os.environ.get("CAMINO_SITE", here.parent / "site/dist")); real = Path.home() / "OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline"
watched = [real / "scenes.json", real / "progress.py", dist / "data/journey.json"]
stamp = lambda: [hashlib.md5(f.read_bytes()).hexdigest() if f.exists() else None for f in watched]
bad = 0


def ok(what, good, more=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, "" if good else more)


def ask(path, method="GET", body=None, port=PORT, again=False, **head):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=90); head = {k.replace("_", "-"): v for k, v in head.items()}
    if body is not None and not isinstance(body, bytes): body = json.dumps(body).encode()
    if method == "POST": head.setdefault("Content-Type", "application/json")
    try: c.request(method, path, body, head); r = c.getresponse(); b = r.read()
    except ConnectionAbortedError:  # Windows, now and then, when a request is refused before all of it was read
        if again: raise
        return ask(path, method, body, port, again=True, **head)
    c.close(); return r.status, b, dict(r.getheaders())


def post(**b): s, x, _ = ask("/scenes", "POST", b); return s, json.loads(x)


before = stamp(); data.mkdir(exist_ok=True)
for f in ("scenes.json", "scenes.json.bak", "comments.json"): (data / f).unlink(missing_ok=True)
shutil.copyfile(work / "prep/comments.json", data / "comments.json")
secret = dist.parent / "package.json"; assert secret.exists()
shutil.rmtree(data / "cache", ignore_errors=True)
os.environ.update(CAMINO_SITE=str(dist), CAMINO_CACHE=str(data / "cache"))
server = subprocess.Popen([sys.executable, str(here / "serve.py"), str(PORT), str(data)], stdout=open(data / "server.log", "w"), stderr=subprocess.STDOUT)
try:
    for _ in range(100):
        try: ask("/scenes"); break
        except OSError: time.sleep(.1)
    assert server.poll() is None, "server did not start"
    # ---- what was there before
    for p in ("/", "/state", "/view", "/splats", "/about?id=drone-0084", "/cameras?id=drone-0084", "/pic?id=drone-0084", "/lib/three.module.min.js", "/lib/spark.module.min.js"):
        s, b, _ = ask(p); ok("still works: " + p, s == 200 and len(b) > 50, (s, b[:80]))
    shot = json.loads(ask("/cameras?id=drone-0084")[1])["shots"][0]["name"]
    s, b, _ = ask(f"/photo?id=drone-0084&w=256&name={shot}"); ok("still works: /photo", s == 200 and b[:2] == b"\xff\xd8", s)
    v = {"from": [1, 2, 3], "to": [0, 0, 0]}
    ok("comment saved", ask("/comment", "POST", {"id": "drone-0084", "way": "full-width", "text": "test", "view": v})[0] == 200)
    ok("comment refused", ask("/comment", "POST", {"id": "nope", "way": "x"})[0] == 400)
    said = lambda: json.loads((data / "comments.json").read_text("utf8")).get("drone-0084", {}).get("comments", [])
    one = {"id": "drone-0084", "way": "full-width", "text": "only once", "view": v, "key": "abcdefgh-1"}
    ok("the same comment twice is stored once", [ask("/comment", "POST", one)[0] for _ in range(3)] == [200] * 3 and sum(c["text"] == "only once" for c in said()) == 1)
    keep = (data / "comments.json").read_bytes()
    for more in ({"spot": [float("nan"), 0, 0]}, {"spot": [1]}, {"spot": [1, 2, 3, 4]}, {"spot": 5}, {"spot": {"a": 1}}, {"spot": ["1", 2, 3]}, {"view": {"from": [float("inf"), 0, 0], "to": [0, 0, 0]}}, {"view": {"from": [10 ** 400, 0, 0], "to": [0, 0, 0]}}, {"view": None}, {"view": {"from": [0, 0]}},
                 {"photo": 5}, {"photo": {"name": 5}}, {"photo": {"name": "0084/00001.jpg", "x": float("nan"), "y": 0}}, {"photo": {"name": "../x", "x": 0, "y": 0}}, {"key": 5}, {"key": "a b"}, {"text": "  "}, {"way": "../x"}, {"id": ["drone-0084"]}):
        s, r, _ = ask("/comment", "POST", {**one, "key": "abcdefgh-2", **more}); ok("comment refused: " + json.dumps(more)[:80], s == 400 and b" " in r, (s, r))
    s, r, _ = ask("/comment", "POST", b'{"id":"drone-0084","way":"full-width","text":"x","view":{"from":[1e999,0,0],"to":[0,0,0]}}'); ok("comment refused: 1e999", s == 400, (s, r))
    for b in (b"[]", b"5", b"{", b"[" * 9000): ok("comment refused: " + b[:9].decode(), ask("/comment", "POST", b)[0] == 400)
    ok("no comment came from those", (data / "comments.json").read_bytes() == keep)
    x = json.loads(keep); x.setdefault("drone-0097", {"verdict": "", "comments": []})["comments"] = [{"n": i, "way": "full-width", "text": "x", "view": v, "when": "x", "solved": i < 60} for i in range(160)]; (data / "comments.json").write_text(json.dumps(x), "utf8")
    full = {**one, "id": "drone-0097", "key": "abcdefgh-3"}; s, r, _ = ask("/comment", "POST", full); ok("too many open comments: says so", s == 400 and b"solved" in r, (s, r))
    ok("solved ones do not count", ask("/comment", "POST", {"id": "drone-0097", "way": "full-width", "solve": 99, "on": True})[0] == 200 and ask("/comment", "POST", full)[0] == 200)
    (data / "comments.json").write_text("{damaged", "utf8"); s, r, _ = ask("/comment", "POST", {**one, "key": "abcdefgh-4"}); ok("damaged comments: said, not overwritten", s == 500 and (data / "comments.json").read_text("utf8") == "{damaged", (s, r))
    (data / "comments.json").write_bytes(keep)
    s, b, _ = ask("/"); ok("finished splats on the progress page open in the site", s == 200 and b"camino/?id=" in b and b"view?id=" not in b)
    # ---- the site
    s, b, h = ask("/camino/"); ok("index", s == 200 and b"<html" in b and h["Cache-Control"] == "no-cache" and "text/html" in h["Content-Type"], h)
    s, _, h = ask("/camino?a=1"); ok("/camino goes to /camino/", s == 302 and h["Location"] == "/camino/?a=1")
    js = next(f.name for f in (dist / "assets").glob("index-*.js")); s, b, h = ask("/camino/assets/" + js)
    ok("script", s == 200 and h["Content-Type"] == "text/javascript" and "immutable" in h["Cache-Control"] and b == (dist / "assets" / js).read_bytes(), h)
    s, _, h = ask("/camino/data/terrain.json"); ok("data", s == 200 and h["Content-Type"] == "application/json" and h["Cache-Control"] == "no-cache", h)
    ok("unchanged data costs nothing", ask("/camino/data/terrain.json", If_None_Match=h["ETag"])[:2] == (304, b""))
    raw = json.loads((dist / "data/journey.json").read_text("utf8"))
    urls = [a["url"].split("/", 1)[1] for p in raw["places"] for a in p["assets"]]
    from urllib.parse import quote
    lost = [u for u in urls if ask("/camino/splats/" + quote(u, safe="!'()*"), Range="bytes=0-9")[0] != 206]
    ok(f"all {len(urls)} scans named by the site are found", not lost, lost)
    # ---- Range
    f = work / "web/splats/drone-0062.rad"; whole = f.read_bytes(); n = len(whole); at = "/camino/splats/drone-0062.rad"
    s, b, h = ask(at); ok("whole .rad", s == 200 and b == whole and h["Accept-Ranges"] == "bytes")
    for r, a, z in (("0-65535", 0, 65536), (f"{n - 5}-", n - 5, n), ("-7", n - 7, n), (f"100-{n * 9}", 100, n), ("5-5", 5, 6), (f"-{n * 2}", 0, n)):
        s, b, h = ask(at, Range="bytes=" + r); ok("Range " + r, s == 206 and b == whole[a:z] and h["Content-Range"] == f"bytes {a}-{z - 1}/{n}" and int(h["Content-Length"]) == z - a, (s, h))
    for r in (f"{n}-", "-0"): s, b, h = ask(at, Range="bytes=" + r); ok("Range " + r + " is refused", s == 416 and h["Content-Range"] == f"bytes */{n}", (s, h))
    for r in ("bytes=9-2", "bytes=0-1,4-5", "bytes=-", "bytes=a-b", "lines=1-2"): ok("odd Range gives the whole file: " + r, ask(at, Range=r)[0] == 200)
    ok("changed file: If-Range gives the whole file", ask(at, Range="bytes=0-9", If_Range='"old"')[0] == 200)
    s, b, _ = ask("/splat?id=drone-0084&way=full-width", Range="bytes=0-1"); ok("Range on /splat", s == 206 and b == (work / "prep/drone-0084/runs/full-width.spz").read_bytes()[:2], (s, b))
    # ---- path tricks
    for p in ("../package.json", "..%2fpackage.json", "%2e%2e/package.json", "..%5cpackage.json", "..\\package.json", "assets/../../package.json", "assets/..%2f..%2fpackage.json", "C:/Windows/win.ini", "C:%5cWindows%5cwin.ini",
              "/Windows/win.ini", "//127.0.0.1/c$/Windows/win.ini", "index.html::$DATA", "index.html.", "index.html%20", "index.html%00.js", "NUL", "CON", "assets", "assets/", "data", ".env", "%252e%252e/package.json", "?", "splats/../index.html",
              "splats/..%2fmanifest.json", "splats/..%5cmanifest.json", "splats/", "splats/x/drone-0062.rad", "splats/C:drone-0062.rad", "splats/nothing.rad"):
        s, b, _ = ask("/camino/" + p); ok("path trick " + p, s == 404 or p == "?" and s == 200, (s, b[:60]))
    # ---- who may ask
    for host in ("evil.example", f"evil.example:{PORT}", "localhost.evil.example", "127.0.0.1.nip.io", ""):
        ok(f"Host '{host}' refused", all(ask(p, Host=host)[0] == 403 for p in ("/camino/", "/camino/data/journey.json", "/scenes")) and ask("/scenes", "POST", {"id": "drone-0084", "scene": {"setting": "indoor"}}, Host=host)[0] == 403)
    ok("nothing saved by them", json.loads(ask("/scenes")[1]) == {"places": {}})
    # ---- journey
    t = time.time(); s, b, _ = ask("/camino/data/journey.json"); first = time.time() - t; J = json.loads(b); by = {p["id"]: p for p in J["places"]}; was = {p["id"]: p for p in raw["places"]}
    t = time.time(); ask("/camino/data/journey.json"); print(f"     journey.json: {first:.2f} s, then {time.time() - t:.2f} s")
    rows = {r["id"]: r for r in json.loads(ask("/splats")[1])}
    ok(f"{len(rows)} finished places in the journey", all(by[i]["studio"]["state"] == r["group"] and len(by[i]["assets"]) == len(r["ways"]) and by[i]["assets"][0]["way"] == r["way"] and by[i]["display"] != "none" for i, r in rows.items()))
    ok("their splats load from the addresses given", all(ask(a["url"].split(str(PORT), 1)[1], Range="bytes=0-9")[0] == 206 for i in rows for a in by[i]["assets"]))
    ok("other places are as on the site", all({k: v for k, v in by[i].items() if k != "studio"} == p for i, p in was.items() if i not in rows))
    ok("base is the place without saved settings", all(p["studio"]["base"].get("view") == p.get("view") and p["studio"]["base"].get("scene") == p.get("scene") for p in J["places"]))
    ok("same places in the same order", [p["id"] for p in J["places"]] == [p["id"] for p in raw["places"]])
    stops = J["paths"][0]["stops"]; ok("new places are stops, those left out are not added", all((i in stops) == (r["verdict"] != "out" or i in raw["paths"][0]["stops"]) for i, r in rows.items()) and set(raw["paths"][0]["stops"]) <= set(stops))
    fits = json.loads((here.parent / "pipeline/anchors.json").read_text("utf8"))["drones"]
    for i, r in rows.items():
        a, b = r["position"], by[i]["position"]; x = (b[0] - a[0]) * 111320 * math.cos(math.radians(a[1])); y = (b[1] - a[1]) * 111132
        if i in fits: print(f"     {i} {r['group']}: moved {x:.1f} m east, {-y:.1f} m south; the fit says {fits[i]['shift']}, turn {fits[i]['turn']}; {by[i].get('fitted')}")
        ok(f"{i} is fitted", i not in fits or "fitted" in by[i])
    # ---- the measured ground
    t = time.time(); s, b, _ = ask("/ground?id=drone-0084&way=full-width"); g = json.loads(b); print(f"     ground of drone-0084: {time.time() - t:.1f} s")
    ok("ground measured", s == 200 and g["metric"] and g["patch"]["n"] == 128 and g["radius"] > 10 and "covers" not in g, g)
    t = time.time(); again = ask("/ground?id=drone-0084&way=full-width"); ok("the second time from the cache", again[1] == b and time.time() - t < 2, time.time() - t)
    s, patch, h = ask("/" + g["patch"]["url"]); ok("its patch", s == 200 and len(patch) > 1000 and "immutable" in h["Cache-Control"], (s, h))
    ok("/splats knows", next(w["ground"] for w in next(r for r in json.loads(ask("/splats")[1]) if r["id"] == "drone-0084")["ways"] if w["way"] == "full-width"))
    # The same file and place through the script that makes the site's own data.
    mini = data / "mini"; shutil.rmtree(mini, ignore_errors=True)
    for d in ("scripts", "public/data", "scans"): (mini / d).mkdir(parents=True)
    for f in ("bake-splat-info.mjs", "ground.mjs"): shutil.copyfile(here.parent / "site/scripts" / f, mini / "scripts" / f)
    shutil.copyfile(work / "prep/drone-0084/runs/full-width.spz", mini / "scans/x.spz"); (mini / ".env.local").write_text(f"SPLAT_DIRS={(mini / 'scans').as_posix()}\n")
    (mini / "public/data/journey.json").write_text(json.dumps({"places": [{**by["drone-0084"], "assets": [{"type": "splat", "url": "splats/x.spz"}]}]}), "utf8")
    subprocess.run(["node", str(mini / "scripts/bake-splat-info.mjs")], check=True, capture_output=True)
    baked = json.loads((mini / "public/data/splat-info.json").read_text("utf8"))["splats/x.spz"]; g["patch"].pop("url")
    ok("the same as bake-splat-info.mjs", baked == g and (mini / "public/data/patches/drone-0084.bin").read_bytes() == patch, (baked, g))
    shutil.rmtree(mini)
    for q, want in {"ground?id=drone-0084&way=nothing": 404, "ground?id=nope&way=long": 404, "ground?id=drone-0084&way=../x": 404, "ground?id=drone-0084": 404, "ground.bin?id=drone-0084&way=full-width&v=..": 404,
                    "ground.bin?id=drone-0084&way=full-width&v=1-00000000": 404, "ground.bin?id=drone-0084&way=full-width": 404}.items(): ok("refused: /" + q, ask("/" + q)[0] == want, ask("/" + q))
    ok("Host 'evil.example' gets no ground", ask("/ground?id=drone-0084&way=full-width", Host="evil.example")[0] == 403)
    # ---- saving
    key = lambda t, x: {"t": t, "eye": [x, 30, 50], "look": [0, 5, 0]}
    path = {"seconds": 20, "loop": "pingpong", "keys": [key(0, 0), key(.5, 20), {**key(1, 40), "fov": 50}]}
    full = {"setting": "outdoor", "move": "path", "limits": {"yaw": [1, .5], "pitch": [-.1, 1.2], "distance": [20, 200]}, "path": path,
            "look": {"exposure": .5, "warmth": -.2, "saturation": 1.1, "contrast": 1, "haze": .3, "vignette": .2, "sight": 400, "hour": 19.5}, "clean": {"reach": 120, "haze": .4, "largest": 2, "middle": [4, -3.5], "soft": .3, "loose": .4, "shapes": [{"kind": "box", "at": [1, 2, 3], "size": [1, 2, 3], "turn": [.1, .2, 0], "keep": True}, {"kind": "plane", "at": [0, 5, 0], "off": True}]},
            "shift": {"east": 2, "south": -1, "up": .5, "turn": .1}, "come": {"from": 300, "whole": 40, "gone": 200, "style": "fade", "seconds": 2, "stop": -60}, "walk": {"azimuth": 1, "distance": 140, "portrait": {"distance": 180}},
            "dan": {"at": [1, 0, 2], "yaw": .5}, "find": False, "about": {"name": "Séñor", "text": "x"}, "notes": [{"at": [1, 2, 3], "title": "Séñor <b>", "text": "The \u5927 door", "view": {"azimuth": 1}}]}
    view = {"azimuth": 1.5, "pitch": .4, "distance": 80, "focus": [1, 2, 3], "turn": .1, "fixed": True, "portrait": {"distance": 100, "fixed": True}}
    s, r = post(id="drone-0084", scene=full, view=view); ok("everything saved", s == 200 and r["scene"] == full and r["view"] == view, (s, r))
    p = next(p for p in json.loads(ask("/camino/data/journey.json")[1])["places"] if p["id"] == "drone-0084")
    ok("and in the journey", p["scene"] == full and p["view"] == view and "moved" not in p["studio"], p)
    ok("base stays what it was", p["studio"]["base"] == by["drone-0084"]["studio"]["base"] and p["studio"]["base"]["view"] != view, p["studio"]["base"])
    s, r = post(id="drone-0084", scene={"checked": ["circle", "sun"]}); ok("what was looked at is kept, and is not for visitors", s == 200 and r["scene"]["checked"] == ["circle", "sun"] and "checked" not in __import__("build_journey").approved({"places": {"x": r}})["places"]["x"]["scene"], r)
    post(id="drone-0084", scene={"checked": None})
    s, r, _ = ask("/ready?id=drone-0084"); r = json.loads(r); ok("suggestions, or none", s == 200 and set(r) == {"view", "align", "details", "identify"}, (s, list(r))); ok("not for unknown names", ask("/ready?id=../x")[0] == 404)
    s, r = post(id="drone-0084", scene={"look": {"haze": None, "warmth": .1}, "limits": None}, view={"portrait": None})
    ok("null takes a field away, the rest stays", s == 200 and r["scene"]["look"] == {"exposure": .5, "warmth": .1, "saturation": 1.1, "contrast": 1, "vignette": .2, "sight": 400, "hour": 19.5} and "limits" not in r["scene"] and "portrait" not in r["view"] and r["scene"]["path"] == path, r)
    ok("backup is the save before", json.loads((data / "scenes.json.bak").read_text("utf8"))["places"]["drone-0084"]["scene"] == full)
    ok("a phone scan too", post(id="luma-brunnen", scene={"setting": "indoor"})[0] == 200)
    ok("place emptied again", post(id="luma-brunnen", scene=None) == (200, {"id": "luma-brunnen"}) and "luma-brunnen" not in json.loads(ask("/scenes")[1])["places"])
    x = json.loads((data / "scenes.json").read_text("utf8")); x["places"]["drone-0084"]["seat"]["offset"][0] += 3; (data / "scenes.json").write_text(json.dumps(x), "utf8")
    p = next(p for p in json.loads(ask("/camino/data/journey.json")[1])["places"] if p["id"] == "drone-0084"); ok("a scan placed again is noticed", p["studio"].get("moved") is True)
        # Its water, views and points move along with it: for visitors, and when something is saved.
    d = lambda a, b: [round(x - y, 3) for x, y in zip(a, b)]
    ok("its points move along for visitors", d(p["scene"]["dan"]["at"], full["dan"]["at"]) == [-3, 0, 0] and d(p["scene"]["path"]["keys"][1]["eye"], path["keys"][1]["eye"]) == [-3, 0, 0] and d(p["view"]["focus"], view["focus"]) == [-3, 0, 0]
       and d(p["scene"]["clean"]["shapes"][0]["at"], [1, 2, 3]) == [-3, 0, 0] and p["scene"]["clean"]["middle"] == [1, -3.5] and d(p["scene"]["notes"][0]["at"], [1, 2, 3]) == [-3, 0, 0], p["scene"])
    post(id="drone-0084", scene={"look": {"haze": .1}}); p = next(p for p in json.loads(ask("/camino/data/journey.json")[1])["places"] if p["id"] == "drone-0084"); ok("changing colours does not hide that", p["studio"].get("moved") is True)
    st = json.loads(ask("/scenes")[1])["places"]["drone-0084"]; ok("what is stored counts from the new place, once", d(st["scene"]["dan"]["at"], full["dan"]["at"]) == [-3, 0, 0] and p["scene"]["dan"] == st["scene"]["dan"] and st["seat"].get("look") is True, st)
    s, r = post(id="drone-0084", scene={"limits": {"distance": [20, 200]}}); ok("nor does a limit", s == 200 and r["seat"].get("look") is True)
    here_ = r["seat"]["offset"]; s, r = post(id="drone-0084", scene={"dan": {"at": [5, 0, 5]}}, offset=[here_[0] - 2, here_[1], here_[2] + 1])
    ok("a page opened before the training: its points move along too", s == 200 and r["scene"]["dan"]["at"] == [7, 0, 4], r["scene"]["dan"])
    ok("a point chosen anew takes the note away", "look" not in r["seat"] and "moved" not in next(p for p in json.loads(ask("/camino/data/journey.json")[1])["places"] if p["id"] == "drone-0084")["studio"])
    s, a = post(id="drone-0084", scene={"look": {"haze": .2}}, rev=r["rev"]); s2, b = post(id="drone-0084", scene={"look": {"haze": .3}}, rev=r["rev"])
    ok("somebody else was faster: said, nothing overwritten", s == 200 and s2 == 409 and json.loads(ask("/scenes")[1])["places"]["drone-0084"]["scene"]["look"]["haze"] == .2, (s, s2, b))
    ok("a place nobody has saved is rev 0", post(id="luma-brunnen", scene={"setting": "outdoor"}, rev=5)[0] == 409 and post(id="luma-brunnen", scene={"setting": "outdoor"}, rev=0)[0] == 200 and post(id="luma-brunnen", scene=None)[0] == 200)
    # ---- bad input
    keep = (data / "scenes.json").read_bytes(); D = "drone-0084"
    for b in ({}, [], "x", 5, None, {"id": D}, {"id": 5, "scene": {}}, {"id": "nope", "scene": {"setting": "indoor"}}, {"id": "../x", "view": {"pitch": 0}}, {"id": D, "extra": 1}, {"id": D, "scene": 5}, {"id": D, "scene": {"color": 1}},
              {"id": D, "scene": {"setting": "cave"}}, {"id": D, "scene": {"setting": ["indoor"]}}, {"id": D, "scene": {"look": {"haze": 2}}}, {"id": D, "scene": {"look": {"haze": "0.5"}}}, {"id": D, "scene": {"look": {"haze": True}}},
              {"id": D, "scene": {"look": {"haze": float("nan")}}}, {"id": D, "scene": {"look": {"exposure": float("inf")}}}, {"id": D, "scene": {"look": {"exposure": 10 ** 400}}}, {"id": D, "scene": {"limits": {"pitch": [1, 0]}}},
              {"id": D, "scene": {"limits": {"pitch": [1]}}}, {"id": D, "scene": {"limits": {"distance": [5, 5]}}}, {"id": D, "scene": {"limits": {"yaw": [0, None]}}}, {"id": D, "scene": {"path": {"keys": []}}}, {"id": D, "scene": {"path": {"keys": [key(0, 0), key(0, 1)]}}},
              {"id": D, "scene": {"path": {"keys": [key(0, 0), {"t": 1, "eye": [0, 0, 0]}]}}}, {"id": D, "scene": {"path": {"keys": [key(0, 0), {"t": 1, "eye": [1, 1, 1], "look": [1, 1, 1]}]}}}, {"id": D, "scene": {"path": {"seconds": None}}},
              {"id": D, "scene": {"path": None}}, {"id": "drone-0092", "scene": {"move": "path"}}, {"id": "drone-0092", "scene": {"path": {"seconds": 5}}}, {"id": D, "scene": {"notes": [{"at": [0, 0, 0], "title": " "}]}}, {"id": D, "scene": {"notes": [{"at": [0, 0], "title": "a"}]}},
              {"id": D, "scene": {"notes": [{"at": [0, 0, 0], "title": "x" * 61}]}}, {"id": D, "scene": {"notes": [{"at": [0, 0, 0], "title": "x"}] * 51}}, {"id": D, "view": {"focus": [0, 0]}}, {"id": D, "view": {"fixed": 1}}, {"id": D, "view": {"portrait": {"fixed": 1}}}, {"id": D, "scene": {"clean": {"reach": 1}}}, {"id": D, "scene": {"clean": {"largest": 4}}}, {"id": D, "scene": {"clean": {"dust": 1}}}, {"id": D, "scene": {"clean": {"loose": 2}}}, {"id": D, "scene": {"clean": {"shapes": [{"kind": "ball", "at": [0, 0, 0]}]}}}, {"id": D, "scene": {"clean": {"shapes": [{"kind": "cone", "at": [0, 0, 0], "size": [1, 1, 1]}]}}}, {"id": D, "scene": {"clean": {"shapes": [{"kind": "ball", "at": [0, 0, 0], "size": [0, 1, 1]}]}}}, {"id": D, "scene": {"clean": {"shapes": [{"kind": "plane", "at": [0, 0, 0]}] * 41}}}, {"id": D, "scene": {"shift": {"turn": 9}}}, {"id": D, "scene": {"come": {"style": "bang"}}}, {"id": D, "scene": {"look": {"hour": 25}}}, {"id": D, "scene": {"find": "yes"}}, {"id": D, "scene": {"dan": {"yaw": 1}}}, {"id": D, "scene": {"about": {"name": ""}}}, {"id": D, "view": {"portrait": {"portrait": {}}}}, {"id": D, "view": {"__proto__": 1}}):
        s, r, _ = ask("/scenes", "POST", b); ok("refused: " + json.dumps(b)[:90], s == 400 and json.loads(r).get("error"), (s, r))
    for name, args in {"not JSON": dict(body=b"{"), "deep": dict(body=b"[" * 9000), "bad bytes": dict(body=b'{"id":"\xff"}'), "form": dict(body=b"{}", Content_Type="text/plain"), "empty": dict(body=b""), "huge": dict(body=b" " * 200000)}.items():
        s, r, _ = ask("/scenes", "POST", **args); ok("refused: " + name, s == 400, (s, r))
    s, _, _ = ask("/scenes", "POST", b"", Content_Length="-5"); ok("refused: negative length", s == 400, s)
    ok("the file is untouched", (data / "scenes.json").read_bytes() == keep)
    ok("a lone surrogate does no harm", ask("/scenes", "POST", b'{"id":"luma-brunnen","scene":{"notes":[{"at":[0,0,0],"title":"a\\ud800b"}]}}')[0] == 200 and post(id="luma-brunnen", scene=None)[0] == 200)
    (data / "scenes.json").write_text("{damaged", "utf8")
    ok("damaged file: said, not overwritten", ask("/scenes")[0] == 500 and post(id=D, scene={"setting": "indoor"})[0] == 500 and ask("/camino/data/journey.json")[0] == 500 and (data / "scenes.json").read_text("utf8") == "{damaged")
    (data / "scenes.json").write_bytes(keep)
    # ---- many at once, while others read
    ids = [i for i in was][:20]; out, stop = [], []
    def saver(i, k): out.append(post(id=i, scene={"look": {k: .5}})[0])
    def reader():
        while not stop: out.append(ask("/scenes")[0]); out.append(ask("/camino/data/journey.json")[0]); out.append(ask("/splats")[0]); json.loads((data / "scenes.json").read_text("utf8")); json.loads((data / "comments.json").read_text("utf8"))
    readers = [threading.Thread(target=reader) for _ in range(3)]; ts = [threading.Thread(target=saver, args=(i, k)) for i in ids for k in ("haze", "warmth", "vignette")]
    ts += [threading.Thread(target=lambda n=n: out.append(ask("/comment", "POST", {"id": "drone-0092", "way": "full-width", "text": f"c{n}", "view": v})[0])) for n in range(15)]
    for x in readers + ts: x.start()
    for x in ts: x.join()
    stop.append(1); [x.join() for x in readers]
    now = json.loads(ask("/scenes")[1])["places"]
    ok(f"{len(ts)} saves at once, none lost", set(out) == {200} and all(now[i]["scene"]["look"].items() >= {"haze": .5, "warmth": .5, "vignette": .5}.items() for i in ids), {c: out.count(c) for c in set(out)})
    said = json.loads((data / "comments.json").read_text("utf8"))["drone-0092"]["comments"]; ok("nor any comment", sum(c["text"][0] == "c" and c["text"][1:].isdigit() for c in said) == 15, len(said))
    ok("no half file left", not (data / "scenes.json.new").exists())
finally:
    server.terminate(); server.wait(10)
ok("real files untouched", stamp() == before)
# ---- build_journey.py: nothing changes without settings, only the settings change with them
sys.path[:0] = [str(here.parent / "pipeline"), str(real)]
import glob, importlib.util, copy
import build_journey as new
def other(f): s = importlib.util.spec_from_file_location("old_build", f); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
old, load, fit = other(work / "polish/all/pipeline/build_journey.py"), lambda p: json.load(open(p, encoding="utf8")), here.parent / "pipeline"
args = lambda: (load(work / "cache/komoot_tracks.json"), load(real.parent / "public/rawRequest.json")["response"], glob.glob(str(work.parent / "*.SRT")), load(fit / "overrides.json"), new.trained(str(work)), load(fit / "anchors.json"))
a, b = old.build(*args()), new.build(*args(), {})
for p in a["places"]: new.sized(p, new.read(new.SIZES), new.read(new.STANDS))
marks = {p["id"] for p in b["places"] if (p.get("fitted") or {}).pop("lineup", None)}; print(f"     {len(marks)} places say in which axes Dan's spot is written (fitted.lineup), which the old build did not know")
ok("build without settings: the same as before, with the real sizes", a == b)
saved = {"places": {"drone-0084": {"scene": full, "view": view, "seat": {"position": [0, 0], "offset": next(p for p in b["places"] if p["id"] == "drone-0084")["transform"]["offset"]}, "saved": "x"}, "gone": {"scene": full}}}
c = new.build(*args(), copy.deepcopy(saved)); [p["fitted"].pop("lineup", None) for p in c["places"] if p.get("fitted")]; p = next(p for p in c["places"] if p["id"] == "drone-0084"); bare = {**full, "clean": {k: v for k, v in full["clean"].items() if k not in ("shapes", "loose")}}; ok("build with settings, without the clean-up", p["scene"] == bare and "shapes" not in json.dumps(c) and p["view"] == view and "seat" not in p and "saved" not in p and [q for q in c["places"] if q["id"] != "drone-0084"] == [q for q in a["places"] if q["id"] != "drone-0084"])
# Places the owner left out are not shown to visitors, and nothing else changes. Of the comments only that is read.
gone = new.left_out({"drone-0091": {"verdict": "out", "comments": [{"text": "SECRET"}]}, "drone-0084": {"verdict": "keep"}, "drone-0092": {"verdict": "redo"}, "drone-0062": {"verdict": "out"}, "drone-0052": {}}); ok("who is left out", gone == {"drone-0091", "drone-0062"}, gone)
d = new.build(*args(), copy.deepcopy(saved), gone); [p["fitted"].pop("lineup", None) for p in d["places"] if p.get("fitted")]; left = {p["id"]: p for p in d["places"]}
ok("left out: no scan, no stop, not shown", all(left[i]["assets"] == [] and left[i]["display"] == "none" and i not in d["paths"][0]["stops"] and i in c["paths"][0]["stops"] for i in gone))
ok("the others stay", [p for p in d["places"] if p["id"] not in gone] == [p for p in c["places"] if p["id"] not in gone] and [i for i in c["paths"][0]["stops"] if i not in gone] == d["paths"][0]["stops"])
(data / "left.json").write_text(json.dumps({"drone-0091": {"verdict": "out", "judged": {"way": "x"}, "comments": [{"text": "SECRET"}]}}), "utf8")
r = subprocess.run([sys.executable, "-B", str(fit / "build_journey.py"), "--out", str(data / "left-journey.json")], capture_output=True, text=True, encoding="utf8", env={**os.environ, "PYTHONIOENCODING": "utf8", "PROGRESS_NOTES": str(data / "left.json"), "CAMINO_SCENES": str(data / "none.json")})
j = (data / "left-journey.json").read_text("utf8") if r.returncode == 0 else ""; ok("build_journey.py reads the decisions and says so", "left out" in r.stdout and "drone-0091" in r.stdout and "splats/drone-0091" not in j and j and "SECRET" not in j and "verdict" not in j, r.stdout + r.stderr[-500:])
# The studio must show a place exactly where the build will put it.
q = {p["id"]: p for p in a["places"]}; same = [i for i in rows if q[i]["assets"] and os.path.exists(work / "prep" / i / "result.json")]
ok(f"studio and build agree on {len(same)} places", all({x: y for x, y in by[i][k].items() if x != "lineup"} == q[i][k] if k == "fitted" else by[i][k] == q[i][k] for i in same for k in ("position", "transform", "view", "fitted")), [(i, by[i]["position"], q[i]["position"]) for i in same if by[i]["position"] != q[i]["position"]])
print("\nall good" if not bad else f"\n{bad} FAILED"); sys.exit(bool(bad))
