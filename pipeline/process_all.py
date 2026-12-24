"""Work through every drone place, one at a time, giving weak ones several more chances.

    python pipeline/process_all.py status                     what is done, waiting or left out (changes nothing)
    python pipeline/process_all.py lineup [places] [--hours 3] quick pass: frames and camera line-up only
    python pipeline/process_all.py train  [places] [--hours 8] slow pass: only places that passed the line-up

A place with fewer than 80% of its frames lined up is tried again: first with more and sharper frames if
the video was fast or blurry, then with stronger settings, for at most --minutes per place (rescue.py; what
happened is in places/<id>/rescue.json). A place that stays weak is left out of the site.

Safe to stop and start again: finished steps are kept, and a stopped one is redone. Stopping it also stops
the Spirula it started. It waits for the graphics card to cool between places, keeps 40 GB of disk free,
and one failure does not end the run.
"""
import argparse, json, os, subprocess, sys, time, shutil
import lab, rescue
from lab import WORK, HERE
from run_place import finished, more_frames

GOOD, SOME = 0.80, 0.55   # share of frames that must line up: train / look at by hand
DISK = 40e9


def lined_up(d):
    """Share of the frames in the line-up, or None if that has not run to its end."""
    ds = os.path.join(d, "ds")
    if not finished(os.path.join(ds, "sparse"), os.path.join(d, "sfm.log")): return None
    n = sum(len(f) for _, _, f in os.walk(os.path.join(ds, "images")))
    return rescue.frames(os.path.join(ds, "sparse", "0")) / max(n, 1)


def state(p, notes):
    """(state, share of frames lined up). display "none" in journey.json marks a place found weak by hand."""
    d = os.path.join(WORK, "places", p["id"])
    r, tried = lined_up(d), rescue.load(d).get("state")
    good = r is not None and r >= GOOD and rescue.placed(os.path.join(d, "ds", "sparse", "0"))
    trained = os.path.exists(os.path.join(WORK, "splats", p["id"] + ".spz")) and os.path.exists(os.path.join(d, "result.json"))
    if trained and (good or p.get("display") != "none"): return "done", r
    if p["id"] in notes: return "failed", r
    if good: return "ready to train", r
    if tried == "done": return ("look by hand" if (r or 0) >= SOME else "left out"), r
    return ("waiting" if r is None and not tried else "to rescue"), r


def story(d):
    """One line about the second tries."""
    n = rescue.load(d)
    if not n: return ""
    best = next((t for t in n["tries"] if t["try"] == n.get("best")), {})
    joined = [x for x in best.get("pieces", []) if x["verdict"] == "joined"]
    unsure = sum("GPS only" in x["why"] for x in joined)
    return ", ".join(x for x in [
        f"{len(n['tries'])} tries in {n['spent'] / 60:.0f} min" if n["tries"] else "",
        f"best: {n['best']}" if "best" in n else "",
        f"{len(joined) + 1} pieces joined" + (f", {unsure} by GPS alone" if unsure else "") if joined else "",
        f"{sum('error' in t for t in n['tries'])} went wrong" if any("error" in t for t in n["tries"]) else "",
        n.get("stopped", "")] if x)


def second_chance(p, minutes, retry):
    """The rescue.py ladder for one place."""
    d, m = os.path.join(WORK, "places", p["id"]), lab.measure(p)
    reason = " and ".join(w for w in m["risk"] if w in ("motion blur", "little overlap"))
    rescue.rescue(p["id"], WORK, lambda name, flags, images, left: lab.line_up(p["id"], name, flags, images, left), GOOD, minutes,
                  reason, lambda left: more_frames(p["id"], left), retry)


def leash():
    """Windows: put this process in a job that ends with it, so stopping it cannot leave Spirula running."""
    if os.name != "nt": return
    import ctypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = k.GetCurrentProcess.restype = ctypes.c_void_p
    k.SetInformationJobObject.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
    k.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    job, info = k.CreateJobObjectW(None, None), (ctypes.c_uint32 * 36)()  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, 144 bytes
    info[4] = 0x2000  # LimitFlags = KILL_ON_JOB_CLOSE
    if not (k.SetInformationJobObject(job, 9, info, 144) and k.AssignProcessToJobObject(job, k.GetCurrentProcess())):
        print("note: stopping this may leave Spirula running", flush=True)


def busy():
    """True if Spirula is already working on something else on this computer."""
    if os.name != "nt": return False
    return "spirula.exe" in subprocess.run(["tasklist", "/fi", "imagename eq spirula.exe"], capture_output=True, text=True).stdout.lower()


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["status", "lineup", "train"])
    a.add_argument("places", nargs="*", help="only these places")
    a.add_argument("--hours", type=float, default=24, help="start no new place after this long")
    a.add_argument("--minutes", type=float, default=90, help="longest time to spend lining up one place")
    a.add_argument("--retry", action="store_true", help="try failed places again, and what went wrong or ran out of time in weak ones")
    a = a.parse_args()
    book = os.path.join(WORK, "lab", "failed.json")
    notes = json.load(open(book)) if os.path.exists(book) else {}
    todo = lab.places()
    unknown = set(a.places) - {p["id"] for p in todo}
    if unknown: sys.exit(f"no such drone place: {', '.join(sorted(unknown))}")
    if a.places: todo = [p for p in todo if p["id"] in a.places]
    if a.retry: notes = {k: v for k, v in notes.items() if k not in {p["id"] for p in todo}}
    if a.what == "status":
        rows = [(p, *state(p, notes)) for p in todo]
        for p, s, r in sorted(rows, key=lambda x: x[1]):
            print(f"{p['id']}  {s:15} {'' if r is None else f'{r:4.0%} lined up'}  {story(os.path.join(WORK, 'places', p['id']))} {notes.get(p['id'], '')}".rstrip())
        print({s: sum(x[1] == s for x in rows) for s in sorted({x[1] for x in rows})})
        return
    if busy(): sys.exit("Spirula is already running; wait for it to finish, then start this again")
    leash()
    end = time.time() + a.hours * 3600
    want = {"waiting", "to rescue"} if a.what == "lineup" else {"ready to train"}
    if a.what == "lineup" and a.retry: want |= {"left out", "look by hand"}
    for p in todo:
        d = os.path.join(WORK, "places", p["id"])
        if a.what == "lineup": rescue.settle(d)
        s = state(p, notes)[0]
        if s not in want: continue
        if time.time() > end: print("time is up; run again to go on"); break
        if shutil.disk_usage(WORK).free < DISK: print("less than 40 GB of disk left; stopping"); break
        lab.cool(); t, bad = time.time(), ""
        if s in ("waiting", "ready to train"):
            extra = ["--lineup-only", "--minutes", str(a.minutes)] if a.what == "lineup" else []
            r = subprocess.run([sys.executable, os.path.join(HERE, "run_place.py"), p["id"], *extra], capture_output=True, text=True, encoding="utf8", errors="replace")
            if r.returncode: bad = (r.stderr.strip().splitlines() or ["stopped without a message"])
            # The first line of our own messages says it all; a Python error says it in the last.
            if bad: bad = bad[-1 if any(l.startswith("Traceback") for l in bad) else 0][:200]
        # A first line-up that failed outright deserves the same second chances, as long as there are frames.
        if a.what == "lineup" and os.path.exists(os.path.join(d, "ds", "images")) and (bad or state(p, {})[0] != "ready to train"):
            left = a.minutes - (time.time() - t) / 60
            try: second_chance(p, left, a.retry); bad = ""
            except (SystemExit, Exception) as e: bad = f"second chances: {str(e).splitlines()[0] if str(e) else type(e).__name__}"[:200]
        if bad: notes[p["id"]] = bad
        os.makedirs(os.path.dirname(book), exist_ok=True)
        with open(book, "w") as f: json.dump(notes, f, indent=1)
        s, share = state(p, notes)
        print(f"{p['id']}: {s}{'' if share is None else f', {share:.0%} lined up'}, {(time.time() - t) / 60:.1f} min {notes.get(p['id'], story(d))}", flush=True)


if __name__ == "__main__":
    main()
