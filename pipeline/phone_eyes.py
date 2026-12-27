"""Where the phone was while it filmed: Luma kept the position and direction of every picture (_work/luma-raw, sfm_poses.json).

    python pipeline/phone_eyes.py       writes `steep` of every phone scan into stands.json: the angle in radians from which it was filmed
                                        looking down the most. build_journey.py lets nobody look down much steeper than that.
                                        And phone_eyes.json, see below. Run it after a phone scan is new or trained again.

compress.py asks here too: points that neither the phone nor the site ever sees need not be sent. GitHub has no such folder, so what
that needs is kept in phone_eyes.json: for each phone scan the few pictures that differ most in place and direction, six numbers
each in the axes of the scan. Nothing says where or when that was. An empty list: no positions are known for this scan.
"""
import json, math, os, re

from build_journey import called

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
POSES = os.path.join(WORK, "luma-raw", "all")
STANDS = os.path.join(ROOT, "pipeline", "stands.json")
KEPT = os.path.join(ROOT, "pipeline", "phone_eyes.json")
FEW = 16  # pictures of each scan that shown-phone.mjs draws


def recorded(places):
    """For each phone scan six numbers per picture, in the axes of the scan: where the phone was and which way it looked."""
    listed = os.path.join(ROOT, "public", "rawRequest.json")
    if not os.path.isdir(POSES) or not os.path.exists(listed): return {}
    of = {}
    for r in json.load(open(listed, encoding="utf8"))["response"]: of.setdefault((called(r["title"]), r["date"]), []).append(r["uuid"])
    out = {}
    for p in places:
        if p.get("transformCertain") is not False: continue
        files = [f for u in of.get((p["id"], p["date"]), []) if os.path.exists(f := os.path.join(POSES, u, "sfm_poses.json"))]
        if len(files) != 1: continue
        out[p["id"]] = [[round(m[r][c], 4) for c in (3, 2) for r in (0, 1, 2)] for m in json.load(open(files[0], encoding="utf8"))["c2w"]]
    return out


def few(all_, n=FEW):
    """Those that differ most, one after the other. Measured by how far the phone went, so that it is the same however large the scan stands."""
    if len(all_) <= n: return [[round(v, 3) + 0 for v in e] for e in all_]
    mid = [sum(e[k] for e in all_) / len(all_) for k in range(3)]
    wide = max(1e-6, math.sqrt(sum(sum((e[k] - mid[k]) ** 2 for k in range(3)) for e in all_) / len(all_)))
    apart = lambda a, b: math.sqrt(sum(((a[k] - b[k]) / (.5 * wide)) ** 2 for k in range(3)) + sum((a[k] - b[k]) ** 2 for k in (3, 4, 5)))
    off, i, out = [math.inf] * len(all_), 0, []
    for _ in range(n):
        out.append([round(v, 3) + 0 for v in all_[i]])
        off = [min(o, apart(e, all_[i])) for o, e in zip(off, all_)]
        i = off.index(max(off))
    return out


def raw():
    """Is this the computer with the recordings?"""
    return os.path.isdir(POSES) and os.path.exists(os.path.join(ROOT, "public", "rawRequest.json"))


def kept():
    try: return json.load(open(KEPT, encoding="utf8"))
    except FileNotFoundError: return {}


def eyes(places, file=False):
    """What compress.py needs of every phone scan: from the recordings, or, where they are missing (file: in any case), from phone_eyes.json."""
    ids = [p["id"] for p in places if p.get("transformCertain") is False and p.get("assets")]
    if file or not raw():
        had = kept()
        if none := [i for i in ids if i not in had]:
            raise SystemExit(f"phone_eyes.json does not know {', '.join(none)}, and too many points would go. At home, in _work/studio: python pipeline/phone_eyes.py")
        return {i: had[i] for i in ids}
    all_ = recorded(places)
    return {i: few(all_.get(i, [])) for i in ids}


def turned(q, v):
    x, y, z, w = (a / math.hypot(*q) for a in q)
    t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])]
    return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]]


def steep(p, seen):
    """The angle above the subject below which 95 of 100 pictures were taken."""
    t, f = p["transform"], p["stand"]["focus"]
    up = []
    for e in seen:
        d = [a * t["scale"] + o - c for a, o, c in zip(turned(t["rotation"], e[:3]), t["offset"], f)]
        up.append(math.atan2(d[1], math.hypot(d[0], d[2])))
    up.sort()
    return round(up[min(len(up) - 1, int(len(up) * .95))], 3)


def main():
    places = json.load(open(os.path.join(ROOT, "site", "public", "data", "journey.json"), encoding="utf8"))["places"]
    if not raw(): raise SystemExit("the recordings are not here, so nothing is written")
    seen, text = recorded(places), open(STANDS, encoding="utf8").read()
    for p in places:
        if p["id"] not in seen or not p.get("stand", {}).get("focus"): continue
        # Only this one line of the file changes, the rest is written by hand.
        block = re.search(r'"%s": \{.*?\n \}' % re.escape(p["id"]), text, re.S)
        if not block: print("not in stands.json:", p["id"]); continue
        own = re.sub(r',?\n  "steep": [-\d.]+', "", block[0])
        text = text.replace(block[0], own[:-3] + f',\n  "steep": {steep(p, seen[p["id"]])}\n }}')
    json.loads(text)
    with open(STANDS, "w", encoding="utf8", newline="\n") as f: f.write(text)
    # Those of other places stay, one line for each.
    now = {**kept(), **eyes(places)}
    with open(KEPT, "w", encoding="utf8", newline="\n") as f:
        f.write("{\n" + ",\n".join(f" {json.dumps(i)}: {json.dumps(now[i], separators=(',', ':'))}" for i in sorted(now)) + "\n}\n")
    print(len(seen), "phone scans with recorded positions")


if __name__ == "__main__":
    main()
