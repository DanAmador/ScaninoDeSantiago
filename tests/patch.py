"""One-off: turns the two copies into the studio versions. Every anchor must occur exactly once."""
import sys
P = sys.argv[1]
def change(name, pairs):
    f = P + "/" + name; s = open(f, encoding="utf8", newline="").read(); crlf = "\r\n" in s; s = s.replace("\r\n", "\n")
    for a, b in pairs:
        assert s.count(a) == 1, (s.count(a), a)
        s = s.replace(a, b)
    open(f, "w", encoding="utf8", newline="").write(s.replace("\n", "\r\n") if crlf else s)

change("build_journey.py", [
('Format: docs/journey-format.md. Hand edits belong in pipeline/overrides.json.\n',
 'Format: docs/journey-format.md. Hand edits belong in pipeline/overrides.json. What was approved in the studio is in\npipeline/scenes.json (docs/scene-settings.md) and comes last.\n'),
('def trained(work):', '''def settle(p, r, anchors):
    """Give a drone place its trained splat (r is its result.json) and move it to where the map says it belongs."""
    p.update(position=r["position"], transform=r["transform"], view=r["view"], assets=[r["asset"]])
    fix = (anchors or {}).get("drones", {}).get(p["id"])
    before = (anchors or {}).get("earlier", {}).get(p["id"])
    if r.get("earlier") and before and before["by"] == "map": fix = before
    if fix: on_map(p, fix)


def approved(scenes):
    """The part of scenes.json that belongs in journey.json."""
    return {"places": {id: {k: s[k] for k in ("scene", "view") if s.get(k)} for id, s in (scenes or {}).get("places", {}).items()}}


def moved(p, saved):
    """Was the scan trained or placed again since these settings were saved? Then points given in metres from the place may be off."""
    seat, scene = saved.get("seat"), saved.get("scene", {})
    if not seat or not (saved.get("view") or any(k in scene for k in ("limits", "path", "notes"))): return False
    was, now = seat.get("offset") or [0, 0, 0], p.get("transform", {}).get("offset") or [0, 0, 0]
    return metres(seat["position"], p["position"]) > .5 or max(abs(a - b) for a, b in zip(was, now)) > .5


def trained(work):'''),
('def build(tracks, luma, srts, overrides, results=(), anchors=None):', 'def build(tracks, luma, srts, overrides, results=(), anchors=None, scenes=None):'),
('''            r = done[p["id"]]
            p.update(position=r["position"], transform=r["transform"], view=r["view"], assets=[r["asset"]])
            fix = (anchors or {}).get("drones", {}).get(p["id"])
            before = (anchors or {}).get("earlier", {}).get(p["id"])
            if r.get("earlier") and before and before["by"] == "map": fix = before
            if fix: on_map(p, fix)
    for extra in (anchors or {}, overrides):
''', '''            settle(p, done[p["id"]], anchors)
    for extra in (anchors or {}, overrides, approved(scenes)):
'''),
('''    assert len({p["id"] for p in places})''', '''    for p in places:
        if moved(p, (scenes or {}).get("places", {}).get(p["id"], {})):
            print(f"{p['id']}: the scan was placed again after its view was approved, look at it once more in the studio")
    assert len({p["id"] for p in places})'''),
('''    anchors = os.path.join(ROOT, "pipeline", "anchors.json")''', '''    scenes = os.environ.get("CAMINO_SCENES") or os.path.join(ROOT, "pipeline", "scenes.json")  # saved by the studio
    anchors = os.path.join(ROOT, "pipeline", "anchors.json")'''),
('''load(anchors) if os.path.exists(anchors) else {})''', '''load(anchors) if os.path.exists(anchors) else {},
                 load(scenes) if os.path.exists(scenes) else {})'''),
])

change("progress.py", [
('splats can be looked at and commented on at /view; the comments are all it writes (<footage>/_work/prep/comments.json).\n',
 '''splats can be looked at and commented on at /view, or in the real site at /camino/ when CAMINO_SITE names a built site
folder. All it writes: the comments (<footage>/_work/prep/comments.json) and how each place is shown (scenes.json here,
see docs/scene-settings.md).
'''),
('from urllib.parse import parse_qs, urlparse', 'from urllib.parse import parse_qs, unquote, urlparse'),
('rows.append({"id": id, "name": NAMES[id], "ways": ways, "way": way["way"], "transform"', 'rows.append({"id": id, "name": NAMES[id], "ways": ways, "way": way["way"], "position": where["position"], "transform"'),
('HOME = ipaddress.ip_network(', '''WORK = os.path.dirname(PREP)
SITE = os.environ.get("CAMINO_SITE")  # a built site folder (dist), shown at /camino/
FITS = os.environ.get("CAMINO_FITS") or HERE  # the folder with anchors.json (fitted to the map) and overrides.json
SCENES = os.environ.get("CAMINO_SCENES") or os.path.join(HERE, "scenes.json")
# The built site has no scans in it. The same folders, in the same order, as SPLAT_DIRS of the site's own preview.
SCANS = [d for d in os.environ.get("CAMINO_SPLATS", "").split(";") if d] or [os.path.join(HERE, "..", "public", "splats"), os.path.join(PREP, "splats"), os.path.join(WORK, "splats"), os.path.join(WORK, "web", "splats")]
KINDS = {"html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp",
         "ico": "image/x-icon", "woff": "font/woff", "woff2": "font/woff2", "wasm": "application/wasm", "txt": "text/plain; charset=utf-8"}  # not mimetypes: Windows may call .js plain text


def inside(root, path):
    """The file at this address below root, or None. Nothing outside root, and no hidden files."""
    parts = path.split("/")
    if any(not x or x[0] == "." or x[-1] in ". " or re.search(r'[\\\\:*?"<>|\\x00-\\x1f]', x) for x in parts): return None
    root = os.path.realpath(root); f = os.path.realpath(os.path.join(root, *parts))
    return f if f.startswith(root + os.sep) and os.path.isfile(f) else None


def read(path): return json.load(open(path, encoding="utf8")) if os.path.exists(path) else {}


def scenes():
    """How each place is shown. A damaged file is an error here, never an empty start."""
    with writing: return {"places": {}, **read(SCENES)}


def journey(host):
    """The site's journey.json with every finished drone splat in it, published or not, and the settings saved so far."""
    from build_journey import approved, merge, moved, settle
    data = json.load(open(os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "journey.json"), encoding="utf8"))
    anchors, hand, said, rows = read(os.path.join(FITS, "anchors.json")), read(os.path.join(FITS, "overrides.json")).get("places", {}), scenes(), {r["id"]: r for r in splats()}
    for p in data["places"]:
        r, mine, by_hand = rows.get(p["id"]), said["places"].get(p["id"], {}), dict(hand.get(p["id"], {}))
        p.pop("scene", None)  # the build may hold older settings
        extra = {"scene": by_hand["scene"]} if "scene" in by_hand else {}
        if r:
            shown = p["display"] != "none" and p["assets"]
            p["studio"] = {"state": r["group"], "stale": r["stale"], "way": r["way"], "published": {k: p[k] for k in ("position", "transform", "view", "assets", "fitted") if k in p} if shown else None}
            p.pop("fitted", None); settle(p, {**r, "asset": {}}, anchors)
            # Left out on the site or not, here it can be looked at. The recommended version comes first.
            if p["display"] == "none": p["display"] = "splat" if p.get("coverage", 0) >= 300 and p.get("seconds", 0) >= 20 else "window"
            p["assets"] = [{"type": "splat", "source": "drone", "way": w["way"], "at": w["at"], "url": f"http://{host}/splat?id={p['id']}&way={w['way']}&at={w['at']}"}
                           for w in sorted(r["ways"], key=lambda w: (w["way"] != r["way"], -w["at"]))]
            extra = {k: v for k, v in by_hand.items() if k not in ("assets", "display")}
        for more in (extra, approved(said)["places"].get(p["id"], {})): merge(p, more)
        if moved(p, mine): p.setdefault("studio", {})["moved"] = True
    for path in data["paths"]:
        stops = set(path["stops"]) | {i for i, r in rows.items() if r["verdict"] != "out"}
        path["stops"] = [p["id"] for p in data["places"] if p["id"] in stops and p["stage"] in path["stages"]]
    return data


# What may be saved for a place. Each rule takes a value and its name, and returns the clean value or says what is wrong.
def number(low, high):
    def rule(v, at):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high: raise ValueError(f"{at} must be a number from {low} to {high}")
        return round(v, 4)
    return rule


def choice(*words):
    def rule(v, at):
        if not isinstance(v, str) or v not in words: raise ValueError(f"{at} must be one of: {', '.join(words)}")
        return v
    return rule


def words(most):
    def rule(v, at):
        v = re.sub(r"[\\x00-\\x08\\x0b-\\x1f\\x7f]", "", v).encode("utf8", "replace").decode().strip() if isinstance(v, str) else ""
        if not 0 < len(v) <= most: raise ValueError(f"{at} must be a text of 1 to {most} letters")
        return v
    return rule


def row(*rules, rising=False):
    def rule(v, at):
        if not isinstance(v, list) or len(v) != len(rules): raise ValueError(f"{at} must be a list of {len(rules)} numbers")
        v = [r(x, f"{at}[{i}]") for i, (r, x) in enumerate(zip(rules, v))]
        if rising and not v[0] < v[1]: raise ValueError(f"{at}: the first number must be smaller than the second")
        return v
    return rule


def many(item, low, high):
    def rule(v, at):
        if not isinstance(v, list) or not low <= len(v) <= high: raise ValueError(f"{at} must be a list of {low} to {high} things")
        return [item(x, f"{at}[{i}]") for i, x in enumerate(v)]
    return rule


def group(fields, need=None):
    """need: the fields a complete thing must have. Without it, any may be missing, and null takes one away."""
    def rule(v, at):
        if not isinstance(v, dict): raise ValueError(f"{at} must be a group of settings")
        for k in v:
            if k not in fields: raise ValueError(f"{at} has no setting called {k[:40]}")
        for k in need or ():
            if k not in v: raise ValueError(f"{at}.{k} is missing")
        return {k: None if x is None and need is None else fields[k](x, f"{at}.{k}") for k, x in v.items()}
    return rule


def keys(v, at):
    v = many(group({"t": number(0, 1), "eye": SPOT, "look": SPOT, "fov": number(10, 120)}, ("t", "eye", "look")), 2, 200)(v, at)
    for i, k in enumerate(v):
        if i and k["t"] <= v[i - 1]["t"]: raise ValueError(f"{at}[{i}].t must be later than the one before")
        if max(abs(a - b) for a, b in zip(k["eye"], k["look"])) < .01: raise ValueError(f"{at}[{i}] looks at the spot it stands on")
    return v


SPOT, TURN = row(*[number(-5000, 5000)] * 3), 6.2832  # metres east, up and south of the place; a full turn
LOOK_FROM = {"azimuth": number(-TURN, TURN), "pitch": number(-1.5, 1.5), "distance": number(.1, 5000), "focus": SPOT, "turn": number(-3.1416, 3.1416)}
RULES = {
    "scene": group({
        "setting": choice("outdoor", "indoor", "covered"), "move": choice("orbit", "path"),
        "limits": group({"yaw": row(number(-TURN, TURN), number(0, 3.1416)), "pitch": row(number(-1.5, 1.5), number(-1.5, 1.5), rising=True), "distance": row(number(.1, 5000), number(.1, 5000), rising=True)}),
        "path": group({"seconds": number(1, 600), "loop": choice("none", "repeat", "pingpong"), "keys": keys}),
        "look": group({"exposure": number(-3, 3), "warmth": number(-1, 1), "saturation": number(0, 2), "contrast": number(.5, 2), "haze": number(0, 1), "vignette": number(0, 1)}),
        "notes": many(group({"at": SPOT, "title": words(60), "text": words(1000), "view": group(LOOK_FROM, ())}, ("at", "title")), 0, 50)}),
    "view": group({**LOOK_FROM, "portrait": group(LOOK_FROM)})}


def lay(old, new):
    """new on top of old: groups field by field, null takes a field away, empty groups disappear."""
    out = dict(old) if isinstance(old, dict) else {}
    for k, v in new.items():
        if isinstance(v, dict): v = lay(out.get(k), v)
        if v is None or v == {} or v == []: out.pop(k, None)
        else: out[k] = v
    return out


def settings(b, host):
    """Save how one place is shown: only the fields that were sent change. ValueError says what was wrong."""
    if not isinstance(b, dict) or not isinstance(b.get("id"), str): raise ValueError("id is missing")
    for k in b:
        if k not in ("id", *RULES): raise ValueError(f"there is no setting called {k[:40]}")
    new = {k: None if b[k] is None else RULES[k](b[k], k) for k in RULES if k in b}
    if not new: raise ValueError("nothing to save")
    p = next((p for p in journey(host)["places"] if p["id"] == b["id"]), None)
    if not p: raise ValueError("no such place")
    with writing:
        all_ = {"places": {}, **read(SCENES)}; old = all_["places"].get(b["id"], {}); mine = lay(old, new); scene = mine.get("scene", {})
        if "path" in scene and not {"seconds", "keys"} <= scene["path"].keys(): raise ValueError("scene.path needs both seconds and keys")
        if scene.get("move") == "path" and "path" not in scene: raise ValueError("scene.move is path, but there is no path yet")
        if mine.keys() & RULES.keys():
            # Where the scan stood when these spots were chosen, to notice when it is placed again.
            if "seat" not in old or new.get("view") or {"limits", "path", "notes"} & (new.get("scene") or {}).keys(): mine["seat"] = {"position": p["position"][:2], "offset": p.get("transform", {}).get("offset")}
            all_["places"][b["id"]] = {**mine, "saved": time.strftime("%Y-%m-%d %H:%M")}
        else: all_["places"].pop(b["id"], None)
        with open(SCENES + ".new", "w", encoding="utf8") as f: json.dump(all_, f, indent=1, ensure_ascii=False); f.flush(); os.fsync(f.fileno())
        if os.path.exists(SCENES): shutil.copyfile(SCENES, SCENES + ".bak")
        for go in range(40):  # OneDrive or a build may be reading the file at this moment
            try: os.replace(SCENES + ".new", SCENES); break
            except PermissionError:
                if go == 39: raise
                time.sleep(.05)
    return all_["places"].get(b["id"], {})


HOME = ipaddress.ip_network('''),
('''    def file(self, path, kind):
        try: f = open(path, "rb")
        except OSError: return self.reply(None)
        with f:
            self.send_response(200); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(os.fstat(f.fileno()).st_size))
            self.send_header("Cache-Control", "max-age=86400"); self.end_headers()
            try: shutil.copyfileobj(f, self.wfile, 1 << 18)
            except OSError: pass
''', '''    def file(self, path, kind, keep="max-age=86400"):
        try: f = open(path, "rb")
        except OSError: return self.reply(None)
        with f:
            s = os.fstat(f.fileno()); size, tag = s.st_size, f'"{s.st_size:x}-{s.st_mtime_ns:x}"'; start, end, code = 0, size - 1, 200
            m = re.fullmatch(r"bytes=([0-9]{0,15})-([0-9]{0,15})", self.headers.get("Range", ""))
            if self.headers.get("If-None-Match") == tag: code = 304
            elif m and (m[1] or m[2]) and self.headers.get("If-Range", tag) == tag and not (m[1] and m[2] and int(m[2]) < int(m[1])):  # one piece; anything odder gets the whole file
                start = int(m[1]) if m[1] else max(0, size - int(m[2])) if int(m[2]) else size
                if m[1] and m[2]: end = min(int(m[2]), end)
                code = 206 if start < size else 416
            left = end - start + 1 if code in (200, 206) else 0
            self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Accept-Ranges", "bytes"); self.send_header("ETag", tag); self.send_header("Cache-Control", keep)
            if code != 304: self.send_header("Content-Length", str(left))
            if code in (206, 416): self.send_header("Content-Range", f"bytes {start}-{end}/{size}" if left else f"bytes */{size}")
            self.end_headers()
            try:
                f.seek(start)
                while left > 0 and (piece := f.read(min(left, 1 << 18))): self.wfile.write(piece); left -= len(piece)
            except OSError: pass

    def told(self, make):
        """Answer with what make() returns, as JSON. What was wrong is said in plain words, for the page to show."""
        try: body, code = make(), 200
        except (ValueError, KeyError, TypeError, AttributeError, OSError, RecursionError) as e:
            print(self.path, type(e).__name__, e, flush=True)
            body, code = {"error": "A file with the saved notes, settings or places could not be read. Nothing was changed."}, 500
        self.reply(json.dumps(body, ensure_ascii=False).encode("utf8", "replace"), "application/json", code)

    def camino(self, path):
        """The built site. Everything in it is asked for relative to /camino/."""
        if path == "data/journey.json": return self.told(lambda: journey(self.headers["Host"]))
        if path.startswith("splats/"): f = next((f for d in SCANS if "/" not in path[7:] and (f := inside(d, path[7:]))), None)
        else: f = SITE and inside(SITE, path or "index.html")
        if not f: return self.reply(None)
        # Only names with a fingerprint in them can be kept for good; the rest is asked about each time and mostly answered with "unchanged".
        self.file(f, KINDS.get(f.rsplit(".", 1)[-1].lower(), "application/octet-stream"), "max-age=31536000, immutable" if re.fullmatch(r"assets/.+-[\\w-]{8}\\.\\w+", path) else "no-cache")
'''),
('''        else: self.reply(None)

    def do_POST(self):''', '''        elif u.path == "/scenes": self.told(scenes)
        elif u.path == "/camino":  # the site's own addresses only work below a folder
            self.send_response(302); self.send_header("Location", "/camino/" + ("?" + u.query if u.query else "")); self.send_header("Content-Length", "0"); self.end_headers()
        elif u.path[:8] == "/camino/": self.camino(unquote(u.path[8:]))
        else: self.reply(None)

    def do_POST(self):'''),
('''        size = int(self.headers.get("Content-Length") or 0)
''', '''        size = self.headers.get("Content-Length") or ""; size = int(size) if re.fullmatch(r"[0-9]{1,9}", size) else 0
        if self.path == "/scenes": return self.save(size)
'''),
('''    def log_message(self, *_): pass
''', '''    def save(self, size):
        said = lambda code, **x: self.reply(json.dumps(x).encode(), "application/json", code)
        if self.headers.get("Content-Type") != "application/json" or not 0 < size < 200000: return said(400, error="Send the settings of one place as JSON, less than 200 kB.")
        try: body = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError): return said(400, error="That is not JSON.")
        except OSError: return
        try: scenes(), notes()  # a damaged file is not the sender's mistake
        except (ValueError, OSError): return said(500, error="The saved settings or comments could not be read. Nothing was changed.")
        try: now = settings(body, self.headers["Host"])
        except ValueError as e: return said(400, error=str(e))
        except (OSError, KeyError, TypeError, AttributeError) as e: print("settings not saved", type(e).__name__, e, flush=True); return said(500, error="The settings could not be saved. Nothing was changed.")
        said(200, id=body["id"], **now)

    def log_message(self, *_): pass
'''),
])
