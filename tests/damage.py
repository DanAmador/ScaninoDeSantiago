"""Damaged picks.json and damaged answers must not hide anything else: python tests/damage.py   (port 5283, everything on copies)"""
import json, os, shutil, subprocess, sys, time, urllib.error, urllib.request
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; data = here / "data-damage"; PORT = "5283"; bad = 0
shutil.rmtree(data, ignore_errors=True); data.mkdir(); fits = data / "pipeline"; shutil.copytree(here.parent / "pipeline", fits)
notes = json.loads((here.parent.parent / "prep/comments.json").read_text("utf8"))
ID, A, B, LONG = "drone-0103", "test-3-20k-steps", "test-1-current-recipe", "test-11-750k-floater-control-off-as-on-site"
good = {"key": "good-answer-1", "a": A, "b": B, "win": "a"}
notes.setdefault(ID, {"verdict": "", "comments": []})["trial"] = {"log": [None, 7, {"key": "x"}, {"key": "bad-order-1", "order": "abc"}, good], "words": {A: "sharp", B: 5}}
notes.setdefault("drone-0084", {"verdict": "", "comments": []})["trial"] = [1]
(data / "comments.json").write_text(json.dumps(notes), "utf8")
def ok(what, fine, more=""):
    global bad; bad += not fine; print("ok  " if fine else "FAIL", what, "" if fine else more)
def ask(path, body=None):
    r = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r, timeout=60) as a: return a.status, a.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
row = lambda id=ID: next(r for r in json.loads(ask("/splats")[1]) if r["id"] == id)
server = subprocess.Popen([sys.executable, str(here / "serve.py"), PORT, str(data)], env={**os.environ, "CAMINO_FITS": str(fits)}, stdout=open(data / "server.log", "w"), stderr=subprocess.STDOUT)
try:
    for _ in range(150):
        try: ask("/state"); break
        except OSError: time.sleep(.2)
    r = row(); ok("only the sound answers are sent", r["trial"] == {"log": [good], "words": {A: "sharp"}}, r["trial"]); ok("the pick is there", r["pick"]["way"] == A)
    ok("another place with a damaged entry", row("drone-0084")["trial"] == {"log": [], "words": {}})
    for wrong in ("{bad", "[]", '{"drone-0103": 5}'):
        (fits / "picks.json").write_text(wrong); r = row(); ok("picks.json is " + wrong, r["pick"] is None and r["trial"]["log"] == [good], r["trial"])
    ok("an answer can still be added", ask("/rank", {"id": ID, "key": "another-one-1", "a": B, "b": A, "win": "a"})[0] == 200 and len(row()["trial"]["log"]) == 2)
    ok("and taken back", ask("/rank", {"id": ID, "undo": "another-one-1"})[0] == 200 and len(row()["trial"]["log"]) == 1)
    ok("long names: splat", ask(f"/splat?id={ID}&way={LONG}")[0] == 200); ok("long names: ground", ask(f"/ground?id={ID}&way={LONG}")[0] == 200)
    ok("long names: a decision, and taken back", ask("/comment", {"id": ID, "way": LONG, "verdict": "keep"})[0] == 200 and ask("/comment", {"id": ID, "way": LONG, "verdict": ""})[0] == 200 and row()["verdict"] == "")
    ok("a decision about a version that is gone is refused, taking one back is not", ask("/comment", {"id": ID, "way": "gone", "verdict": "keep"})[0] == 400 and ask("/comment", {"id": ID, "way": "gone", "verdict": ""})[0] == 200)
finally: server.terminate()
print(f"{bad} WRONG" if bad else "all fine"); sys.exit(bool(bad))
