"""When is a light file made again? Numbers only, nothing is converted: python tests/pack.py
CAMINO_SPLATS=<folder of originals> and CAMINO_DATA=<folder of journey.json> as for compress.py. Writes only below tests/data-pack."""
import copy, json, os, shutil, subprocess, sys
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; out = here / "data-pack"; out.mkdir(exist_ok=True); bad = 0
sys.path.insert(0, str(here.parent / "pipeline"))
import compress as C, phone_eyes as E  # noqa: E402


def ok(what, good, more=""):
    global bad; bad += not good; print("ok  " if good else "FAIL", what, more if more != "" else "", flush=True)


C.SCENES = str(out / "none.json")
found = dict(C.scans()[0]); jobs, seen, rules = C.work(True); ID = next(i for i in found if i.startswith("luma-") and seen[i].get("patch"))
name = lambda i, path=None, view=None, job=None, rules_=None, kept=None: C.signs(i, path or found[i], kept or C.usual(seen.get(i)), job, view or seen.get(i), rules_ or rules)
base = name(ID); differs = lambda now: [k for k in base if now[k] != base[k]]
print(ID, base)
twin = out / "other name.spz"; shutil.copyfile(found[ID], twin); os.utime(twin, (1e9, 1e9))
ok("another name, folder and time of the original: the same", not differs(name(ID, twin)))
b = bytearray(twin.read_bytes()); b[-9] ^= 1; twin.write_bytes(b); ok("another original", differs(name(ID, twin)) == ["original"]); twin.unlink()


def with_(change):
    v = copy.deepcopy(seen[ID]); change(v); return differs(name(ID, view=v))


ok("another sphere", with_(lambda v: v["place"]["scene"].update(sphere={"c": [0, 1, 0], "r": 9}, clean={"ball": True})) == ["shown"])
ok("another circle around it", with_(lambda v: v["place"]["stand"].setdefault("wide", {}).update(r=9.5)) == ["shown"])
ok("another way", with_(lambda v: v["ways"][3].__setitem__(0, 7)) == ["way"]); ok("another place of the phone", with_(lambda v: v["eyes"].append([0] * 6)) == ["eyes"])
ok("42 and 42.0 are the same", not with_(lambda v: v["ways"].__setitem__(slice(None), [[float(x) for x in w] for w in v["ways"]])))
ok("colours and names are no reason", not with_(lambda v: (v["place"]["stand"]["wide"].update(even=.1), v["place"]["stand"].update(side=-1))))
ok("a clean-up", differs(name(ID, job={"shapes": [{"kind": "ball"}]})) == ["clean"])
ok("the rule of phone scans", differs(name(ID, rules_={**rules, "phone": "x"})) == ["rule"]); ok("that of drone scans is none for it", not differs(name(ID, rules_={**rules, "drone": "x"})))
ok("another number of points", differs(name(ID, kept=[[1, 2, 3, 4], 3])) == ["rule"])
# The way of a scan, changed in journey.json, changes that scan alone.
data = json.load(open(os.path.join(C.DATA, "journey.json"), encoding="utf8")); (out / "data").mkdir(exist_ok=True)
for n in ("splat-info.json", "water.json"): shutil.copyfile(os.path.join(C.DATA, n), out / "data" / n)
p = next(p for p in data["places"] if p["id"] == ID); p["scene"]["path"]["out"][0] += 1
(out / "data" / "journey.json").write_text(json.dumps(data), "utf8")
was, C.DATA = C.DATA, str(out / "data"); _, then, again = C.work(True); C.DATA = was
ok("a path moved by a metre: only this scan, and only its way", [i for i in seen if C.short(seen[i].get("ways"), seen[i]["place"]) != C.short(then[i].get("ways"), then[i]["place"])] == [ID] and differs(name(ID, view=then[ID])) == ["way"] and again == rules)
ok("every phone scan has its ways, but those kept up to the walls of their room", all(len(v["ways"]) > 20 if not C.room(v) else "ways" not in v for v in seen.values() if C.phone(v)))
ok("which are indoor scans only", 0 < sum(map(C.room, seen.values())) < 20 and all(v["place"]["id"] in __import__("rooms").kept() for v in seen.values() if C.room(v)))
# The eyes of the phone.
kept = E.kept(); phones = [i for i, v in seen.items() if C.phone(v)]
ok("phone_eyes.json knows every phone scan, and nothing but six numbers a picture", all(i in kept for i in phones) and all(len(e) == 6 and all(isinstance(x, (int, float)) for x in e) for v in kept.values() for e in v))
if E.raw(): ok("and says the same as the recordings", E.eyes(data["places"]) == E.eyes(data["places"], True))
E.KEPT = str(out / "none.json")
try: E.eyes(data["places"], True); ok("without it nothing is made", False)
except SystemExit as e: ok("without it nothing is made", ID in str(e))
# What the rules are made of: only the files that decide, none that merely come along.
rule = (here.parent / "site/scripts/rule.mjs").as_uri()
told = json.loads(C.run("node", "--input-type=module", "-e", f"const r = await import('{rule}'); console.log(JSON.stringify([await r.deciding('shown-phone.mjs', r.PHONE), await r.deciding('shown.mjs', r.DRONE), await r.deciding('clean.mjs')]))"))
files = set().union(*(d["files"] for d in told)); packs = {p.split()[0] for d in told for p in d["packages"]}
ok("the rules know the files that decide", {"wide.ts", "shapes.ts", "shift.ts", "shown.ts", "field.ts", "settings.ts", "rebase.ts", "seats.ts", "setup.ts", "ground.mjs", "cut.js"} <= files, sorted(files))
ok("and nothing of the rest of the page", not files & {"store.ts", "recover.ts", "config.ts", "quality.ts"} and packs == {"three"}, sorted(packs))
# The name under which GitHub keeps the light files.
web = out / "site/.cache/scans/_work/web"; web.mkdir(parents=True, exist_ok=True); (out / "site/scripts").mkdir(exist_ok=True)
shutil.copyfile(here.parent / "site/scripts/pages.mjs", out / "site/scripts/pages.mjs")


def key(had):
    (web / "manifest.json").write_text(json.dumps(had), "utf8"); return C.run("node", str(out / "site/scripts/pages.mjs"), "--key").strip()


had = {"a": {"sum": "1", "sign": {"rule": "1", "way": "2"}}, "b": {"sum": "2", "sign": {"rule": "1"}}}; first = key(had)
ok("the same light files made by another rule are kept under another name", len(first) == 24 and key({**had, "a": {"sum": "1", "sign": {"rule": "9", "way": "2"}}}) != first, first)
ok("the order says nothing", key({"b": had["b"], "a": {"sum": "1", "sign": {"way": "2", "rule": "1"}}}) == first)
# An original that is missing, though a light file of it is there from before.
data["places"].append({"id": "nowhere", "assets": [{"type": "splat", "url": "splats/nowhere at all.spz"}]}); (out / "data" / "journey.json").write_text(json.dumps(data), "utf8")
old = json.dumps({"nowhere": {"sum": "1", "sign": {}, "bytes": 1}}); (web / "manifest.json").write_text(old, "utf8")
r = subprocess.run([sys.executable, "-B", str(here.parent / "pipeline/compress.py"), "--prune"], capture_output=True, text=True, env={**os.environ, "CAMINO_WEB": str(web), "CAMINO_DATA": str(out / "data")})
ok("a missing original stops GitHub before anything is made", r.returncode == 1 and "no original for nowhere" in r.stderr and (web / "manifest.json").read_text("utf8") == old, r.stderr.strip())
print("all good" if not bad else f"{bad} BAD"); sys.exit(1 if bad else 0)
