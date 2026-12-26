"""A local look at the scans that are finished: on the map, at their place, as light as on the site. Publishes nothing.

    python pipeline/preview.py                  every place that has a version to show
    python pipeline/preview.py 0098 0001        only these
    python pipeline/preview.py --list           which version would be taken, and why
    python pipeline/preview.py --show 5291      afterwards: opens the last built site (site/dist) with these scans, at localhost:5291
    python pipeline/preview.py --show 5291 --home   the same, also for phones and other computers in the home network (reading only)

Which version: the one you kept in the studio ("Keep"), otherwise the one the night run finished. A place you left out is not
shown. picks.json is only a proposal, so where it differs it is mentioned, not followed.
Where it stands and how it is seen: night/ready, laid over the measured seat and under everything you chose yourself
(overrides.json, scenes.json). What night/ready and night/identify only suggest is written to waiting.json and not applied.

Everything goes to _work/preview (CAMINO_PREVIEW): originals/ (copies), splats/ (light files), data/ and waiting.json (a private
note: never put it on the site). Nothing outside that folder is changed. Running it again only does what is new.
"""
import argparse, glob, http.server, json, os, re, shutil, subprocess, sys, urllib.parse

import build_journey as B

FOOTAGE = os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino"))
WORK = os.path.join(FOOTAGE, "_work")
PREP, NIGHT = os.path.join(WORK, "prep"), os.path.join(WORK, "night")
PREVIEW = os.environ.get("CAMINO_PREVIEW") or os.path.join(WORK, "preview")
HERE, SITE = os.path.join(B.ROOT, "pipeline"), os.path.join(B.ROOT, "site")
PUBLIC = os.path.join(SITE, "public", "data")
CALM = 0x4000 if os.name == "nt" else 0  # lower priority: a training may be running


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w", encoding="utf8") as f: json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".part", path)


def load(path):
    with open(path, encoding="utf8") as f: return json.load(f)


def gentle(path):
    """A file that may be half written at this moment counts as empty, and is named."""
    try: d = B.read(path)
    except (OSError, ValueError): print(f"{os.path.relpath(path, WORK)} cannot be read just now, so it is not used"); return {}
    return d if isinstance(d, dict) else {}


def choose(notes, queue, picks):
    """{id: (version, why)}, and {id: why} for the places that have nothing to show. A place with a file that is missing or half
    written is one of those: the others go on."""
    take, none = {}, {}
    done = {q["id"] for q in queue.get("queue", []) if q.get("state") == "done" and q.get("id")}
    night = "night-" + queue.get("recipe", {}).get("name", "")
    there = lambda id, way: os.path.isfile(os.path.join(PREP, id, "runs", way + ".spz"))
    # Of a phone scan there is only the one on the site: there is nothing to choose, but it can be left out.
    phones = {id: n for id, n in notes.items() if id.startswith("luma-")}
    none.update({id: "left out by you" for id, n in phones.items() if isinstance(n, dict) and n.get("verdict") == "out"})
    kept = {id for id, n in notes.items() if isinstance(n, dict) and n.get("verdict") == "keep" and id not in phones}
    for id in sorted(done | kept):
        try: place = load(os.path.join(PREP, id, "result.json")); place["asset"]["url"], place["position"], place["transform"], place["view"]
        except (OSError, ValueError, KeyError, TypeError): none[id] = "its result.json is missing or not finished, so it is left out this time"; continue
        n = notes.get(id) if isinstance(notes.get(id), dict) else {}
        way = (n.get("judged") or {}).get("way")
        if n.get("verdict") == "out": none[id] = "left out by you"; continue
        if id in kept and way and there(id, way): take[id] = way, "kept by you"
        elif id in done:
            # The night run keeps the older version where that matches the photos better. result.json says which one it took.
            best, lost = place.get("run"), f"; the version you kept, {way}, is no longer there" if id in kept else ""
            if not (best and there(id, best)):
                # As progress.py recommends it: the newest one that did not come out worse.
                runs = sorted(glob.glob(os.path.join(PREP, id, "runs", "*.spz")), key=os.path.getmtime, reverse=True)
                ways = [os.path.basename(f)[:-4] for f in runs]; notes_ = {w: gentle(os.path.join(PREP, id, "runs", w + ".json")) for w in ways}
                best = next((w for w in ways if notes_[w] and not notes_[w].get("worse")), night)
            if not there(id, best): none[id] = "no file of the night's version"; continue
            take[id] = best, ("finished in the night" if best == night else f"the older version: the night run judged it better than its own ({night})") + lost
        else: none[id] = "no file of the version you kept"; continue
        pick = (picks.get(id) or {}).get("way")
        if pick and pick != take[id][0]: take[id] = take[id][0], f"{take[id][1]}. Proposed by picks.json, not taken: {pick}"
    return take, none


def seat(id, anchors):
    """What night/ready worked out, in the form of overrides.json; and what only waits for a yes."""
    r = gentle(os.path.join(NIGHT, "ready", "places", id + ".json"))
    if not r or r.get("state") == "failed": return {}, {"seat": "not worked out yet by night/ready"}
    s = r.get("seat") or {}
    wait = {k: r[k] for k in ("details", "doubts", "questions") if r.get(k)}
    if s.get("proposal") and not s.get("accepted"): wait["seat"] = s["proposal"]
    # anchors.json moved this place to where the map says. night/ready is not sure enough to undo that, and its views count from its own seat.
    if s.get("proposal") and not s.get("accepted") and anchors.get("drones", {}).get(id, {}).get("by") == "map":
        return {}, {**wait, "held": "anchors.json decides where this stands, so the seat and the views of night/ready are not used"}
    if (r.get("splat") or {}).get("seatFits") is False: return {}, {**wait, "held": "night/ready looked at a splat from an earlier line-up"}
    return (r.get("put") or {}).get("over") or {}, wait


def journey(take, scenes, notes, waiting):
    anchors = B.read(os.path.join(HERE, "anchors.json"))
    public = {p["id"] for p in load(os.path.join(PUBLIC, "journey.json"))["places"] if p["assets"]}
    results, ready = [], {}
    for id in take:
        results.append({**load(os.path.join(PREP, id, "result.json")), "earlier": False})
        ready[id], waiting[id] = seat(id, anchors)
        found = gentle(os.path.join(NIGHT, "identify", "places", id + ".json"))
        if found.get("suggest"): waiting[id]["suggested"] = found["suggest"]
    # The other places stay as they are on the site.
    results += [r for r in B.trained(WORK) if r["id"] not in take and r["id"] in public]
    raw = os.path.join(B.ROOT, "public", "rawRequest.json")
    return B.build(load(os.path.join(WORK, "cache", "komoot_tracks.json")), load(raw)["response"] + load(B.OWN), glob.glob(os.path.join(FOOTAGE, "*.SRT")),
                   B.read(os.path.join(HERE, "overrides.json")), results, anchors, scenes, B.left_out(notes), {"places": ready})


def simple(take):
    """The five simple parts of places that are new or trained again (simple.py). Without them a scan is shown as before."""
    py = os.path.join(WORK, "tools", "osmvenv", "Scripts", "python.exe")
    if not os.path.exists(py): return print("no Python with map tools, so simple.json stays as it is")
    r = subprocess.run([py, "-B", os.path.join(HERE, "simple.py"), "--jobs", "2"], creationflags=CALM)
    if r.returncode: print("simple.py did not finish, so simple.json stays as it was")


def convert(take, data):
    """Copies the originals, measures their ground, and packs them."""
    originals, d = os.path.join(PREVIEW, "originals"), os.path.join(PREVIEW, "data")
    os.makedirs(originals, exist_ok=True)
    info = {**json.load(open(os.path.join(PUBLIC, "splat-info.json"), encoding="utf8"))}
    places = {p["id"]: p for p in data["places"]}
    for id, (way, _) in list(take.items()):
        if not places.get(id, {}).get("assets"):
            # Hidden by overrides.json, or without a position: that must not stop the others.
            print(f"{id}: trained, but the journey shows no scan there, so it is left out this time"); del take[id]; continue
        a, b = os.path.join(PREP, id, "runs", way + ".spz"), os.path.join(originals, id + ".spz")
        s = os.stat(a)
        if not os.path.exists(b) or (os.stat(b).st_size, int(os.stat(b).st_mtime)) != (s.st_size, int(s.st_mtime)):
            shutil.copy2(a, b + ".part"); os.replace(b + ".part", b)
        work = os.path.join(PREVIEW, "work", id)
        write(os.path.join(work, "place.json"), places[id])
        r = subprocess.run(["node", os.path.join(SITE, "scripts", "ground.mjs"), b, os.path.join(work, "place.json"), work], capture_output=True, text=True, encoding="utf8", errors="replace", creationflags=CALM)
        if r.returncode:
            # A splat that is still being written, or damaged.
            print(f"{id}: {way}.spz cannot be read, so it is left out this time ({next((x.strip() for x in r.stderr.splitlines() if 'Error' in x), 'no reason given')[:120]})")
            del take[id]; os.remove(b); places[id]["assets"] = []; data["paths"][0]["stops"] = [s for s in data["paths"][0]["stops"] if s != id]
            continue
        os.makedirs(os.path.join(d, "patches"), exist_ok=True)
        shutil.copyfile(os.path.join(work, "patch.bin"), os.path.join(d, "patches", id + ".bin"))
        info[places[id]["assets"][0]["url"]] = json.load(open(os.path.join(work, "info.json"), encoding="utf8"))
    write(os.path.join(d, "splat-info.json"), info)
    shutil.copyfile(os.path.join(PUBLIC, "water.json"), os.path.join(d, "water.json"))
    env = {**os.environ, "CAMINO_WEB": PREVIEW, "CAMINO_DATA": d, "CAMINO_SPLATS": originals}
    write(os.path.join(d, "journey.json"), data)
    if not take: return 1
    # Two at a time, so that a training beside it keeps its processor.
    return subprocess.run([sys.executable, os.path.join(HERE, "compress.py"), "--jobs", "2", "--only", *take], env=env, creationflags=CALM).returncode


def show(port, home=False):
    """The built site with the scans of the preview laid over it. Only this computer can reach it, unless home is set."""
    dist = os.path.join(SITE, "dist")
    if port == 5230: sys.exit("5230 belongs to the studio, please choose another port")
    if not os.path.exists(os.path.join(dist, "index.html")): sys.exit("First build the site: cd site && npm run build")
    allowed = {"splats": os.path.join(PREVIEW, "splats"), "data": os.path.join(PREVIEW, "data")}

    class Page(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *_): pass

        def do_GET(self):
            parts = [p for p in re.split(r"[/\\]", urllib.parse.unquote(self.path.split("?")[0])) if p] or ["index.html"]
            if any(p == ".." or ":" in p for p in parts): return self.send_error(404)
            files = [os.path.join(allowed[parts[0]], *parts[1:])] if parts[0] in allowed else []
            files += [os.path.join(dist, *parts)] + ([os.path.join(WORK, "web", *parts)] if parts[0] == "splats" else [])
            f = next((f for f in files if os.path.isfile(f)), None)
            if not f: return self.send_error(404)
            size, m = os.path.getsize(f), re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range") or "")
            a, b = (int(m[1]), min(int(m[2] or size - 1), size - 1)) if m else (0, size - 1)
            if m and a > b: return self.send_error(416)
            self.send_response(206 if m else 200)
            self.send_header("Content-Type", self.guess_type(f)); self.send_header("Content-Length", str(b - a + 1))
            self.send_header("Accept-Ranges", "bytes"); self.send_header("Cache-Control", "no-store")
            if m: self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
            self.end_headers()
            with open(f, "rb") as h:
                h.seek(a)
                try: self.wfile.write(h.read(b - a + 1))
                except OSError: pass  # the page changed its mind

    print(f"http://localhost:{port}/   (Ctrl+C ends it)", flush=True)
    http.server.ThreadingHTTPServer(("0.0.0.0" if home else "127.0.0.1", port), Page).serve_forever()


def main():
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding="utf8", errors="replace")
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("places", nargs="*"); a.add_argument("--list", action="store_true"); a.add_argument("--show", type=int, metavar="PORT"); a.add_argument("--home", action="store_true")
    a = a.parse_args()
    if a.show: return show(a.show, a.home)
    # This and compress.py need the site beside them, so they run from the folder with the studio, not from the project's pipeline.
    missing = [f for f in ("scripts/ground.mjs", "scripts/shown.mjs", "scripts/clean.mjs", "src/world/shown.ts", "src/studio/clean/cut.js", "node_modules") if not os.path.exists(os.path.join(SITE, f))]
    if missing: sys.exit(f"This does not work from here: {', '.join(missing)} is not in {SITE}. Run it from _work/studio: python pipeline/preview.py")
    notes = B.read(os.environ.get("PROGRESS_NOTES") or os.path.join(PREP, "comments.json"))
    take, none = choose(notes, gentle(os.path.join(NIGHT, "state.json")), B.read(os.path.join(HERE, "picks.json")))
    if a.places:
        want = {p if p.startswith("drone-") else "drone-" + p.zfill(4) for p in a.places}
        for id in sorted(want - set(take)): print(f"{id}: {none.get(id, 'not finished, and no version kept')}")
        take = {i: v for i, v in take.items() if i in want}
    for id, (way, why) in take.items(): print(f"{id}  {way:20} {why}")
    if not a.places: [print(f"{id}  -                    {why}") for id, why in none.items()]
    # Without a drone splat to show, a phone scan may still have been left out, or taken back.
    if a.list or not take and (a.places or not any(id.startswith("luma-") for id in notes)): return 0 if take else 1
    waiting = {}
    simple(take)
    data = journey(take, B.read(B.SAVED), notes, waiting)
    write(os.path.join(PREVIEW, "waiting.json"), waiting)
    failed = convert(take, data)
    done = B.read(os.path.join(PREVIEW, "manifest.json")); places = {p["id"]: p for p in data["places"]}
    print(f"\n{'':12} {'version':20} {'as trained':>10} {'light':>8} {'first':>8}   points shown / trained")
    for id, (way, _) in take.items():
        if d := done.get(id): print(f"{id:12} {way:20} {d['was'] / 1e6:7.1f} MB {d['bytes'] / 1e6:5.1f} MB {d['first'] / 1e6:5.2f} MB   {d['points']:,} / {d['points'] + d.get('unseen', 0):,}   {places[id]['name']}")
    for id, w in waiting.items():
        if id not in take: continue
        # Where Dan stood is written in the axes of the scan (site/src/world/seats.ts), so it follows by itself.
        for x in filter(None, [w.get("held"), *(d for d in w.get("doubts") or [] if not d.startswith("seats.ts"))]): print(f"{id}: {x}")
    print(f"\nNothing was published. To look: python pipeline/preview.py --show 5291")
    return failed


if __name__ == "__main__": sys.exit(main())
