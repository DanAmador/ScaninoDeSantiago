"""Where the phone was while it filmed: Luma kept the position and direction of every picture (_work/luma-raw, sfm_poses.json).

    python pipeline/phone_eyes.py       writes `steep` of every phone scan into stands.json: the angle in radians from which it was filmed
                                        looking down the most. build_journey.py lets nobody look down much steeper than that.

compress.py asks here too: points that neither the phone nor the site ever sees need not be sent. Without the folder both do without.
"""
import json, math, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
POSES = os.path.join(WORK, "luma-raw", "all")
STANDS = os.path.join(ROOT, "pipeline", "stands.json")


def eyes(places):
    """For each phone scan six numbers per picture, in the axes of the scan: where the phone was and which way it looked."""
    listed = os.path.join(ROOT, "public", "rawRequest.json")
    if not os.path.isdir(POSES) or not os.path.exists(listed): return {}
    of = {}
    for r in json.load(open(listed, encoding="utf8"))["response"]: of.setdefault((r["title"].strip(), r["date"]), []).append(r["uuid"])
    out = {}
    for p in places:
        if p.get("transformCertain") is not False: continue
        files = [f for u in of.get((p["name"], p["date"]), []) if os.path.exists(f := os.path.join(POSES, u, "sfm_poses.json"))]
        if len(files) != 1: continue
        out[p["id"]] = [[round(m[r][c], 4) for c in (3, 2) for r in (0, 1, 2)] for m in json.load(open(files[0], encoding="utf8"))["c2w"]]
    return out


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
    seen, text = eyes(places), open(STANDS, encoding="utf8").read()
    for p in places:
        if p["id"] not in seen or not p.get("stand", {}).get("focus"): continue
        # Only this one line of the file changes, the rest is written by hand.
        block = re.search(r'"%s": \{.*?\n \}' % re.escape(p["id"]), text, re.S)
        if not block: print("not in stands.json:", p["id"]); continue
        own = re.sub(r',?\n  "steep": [-\d.]+', "", block[0])
        text = text.replace(block[0], own[:-3] + f',\n  "steep": {steep(p, seen[p["id"]])}\n }}')
    json.loads(text)
    with open(STANDS, "w", encoding="utf8", newline="\n") as f: f.write(text)
    print(len(seen), "phone scans with recorded positions")


if __name__ == "__main__":
    main()
